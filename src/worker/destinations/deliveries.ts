// The deliveries of the complete days, and the revisions. Every minute the
// planner sends a job for each destination switched on that has something to
// send, and the job delivers its next day and those after it, one at a time
// and oldest first, while they are complete, so that a destination with an
// earlier first day catches up on its history. Then it sends the revisions
// due, oldest first, where the destination gets them. Each destination's jobs
// run one at a time, in a queue of their own, so that none waits for
// another, and none holds up the collection. A delivery that fails is tried
// again, as it was first made and with the same id, after a pause that grows
// with its attempts, and the destination sends nothing else meanwhile, so
// that no day is skipped.
import { randomUUID } from 'node:crypto';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { dayAfter } from '#lib/days.ts';
import { dayIn } from '#lib/server/clock.ts';
import { reasonOf, type Database, type Executor } from '#lib/server/db/index.ts';
import {
	answer,
	call,
	destination,
	noDeliveryBeingMade,
	organisation,
	run
} from '#lib/server/db/schema.ts';
import { awaitingAnalysis } from '#lib/server/hits.ts';
import { deliveryQueue, type DeliveryJob } from '../queue.ts';
import type { Services } from '../services.ts';
import { dayDelivery, type DayDelivery } from './format.ts';
import {
	dueRevision,
	keepDelivered,
	madeAfter,
	revisionsNoted,
	sentBefore,
	type MadeAfter
} from './revisions.ts';
import { pauseAfter } from './retries.ts';
import { openSecret } from './secret.ts';
import { send, type DeliveryFailure } from './send.ts';

/**
 * Whether a day of the organisation is complete, and can be delivered: it is
 * before today, in the organisation's time zone, none of its runs is still
 * going, and none of its answers awaits analysis. A day with no answers is
 * complete once it has passed.
 */
export async function isComplete(
	db: Executor,
	organisationId: string,
	day: string,
	today: string
): Promise<boolean> {
	if (day >= today) return false;
	const ofTheDay = and(eq(run.organisationId, organisationId), eq(run.day, day));
	const [going] = await db
		.select({ id: run.id })
		.from(run)
		.where(and(ofTheDay, eq(run.status, 'running')))
		.limit(1);
	if (going) return false;
	const [awaiting] = await db
		.select({ id: answer.id })
		.from(answer)
		.innerJoin(call, eq(call.id, answer.callId))
		.innerJoin(run, eq(run.id, call.runId))
		.where(and(ofTheDay, awaitingAnalysis()))
		.limit(1);
	return awaiting === undefined;
}

/**
 * Sends a job of the delivery queue for each destination that is switched on
 * and has something to send, as the planner does every minute: a delivery
 * being made, a complete next day, or a day delivered that has been noted
 * since, where it gets revisions. A destination whose delivery failed gets
 * none until the pause before its next attempt has passed. A destination
 * whose job is waiting gets no other. A failure is logged, so that the
 * planner's other work is done all the same.
 */
export async function planDeliveries({
	db,
	boss,
	clock,
	log
}: Pick<Services, 'db' | 'boss' | 'clock' | 'log'>): Promise<void> {
	try {
		const now = new Date(clock.now());
		const destinations = await db
			.select(destinationColumns)
			.from(destination)
			.innerJoin(organisation, eq(organisation.id, destination.organisationId))
			.where(eq(destination.switchedOn, true));
		for (const found of destinations) {
			if (pausing(found, now)) continue;
			const today = dayIn(found.timeZone, now);
			const due =
				found.deliveryId !== null ||
				(await isComplete(db, found.organisationId, found.nextDay, today)) ||
				(found.getsRevisions && (await revisionsNoted(db, found)));
			if (due) await sendDeliveryJob(boss, found.id);
		}
	} catch (error) {
		log.error('planner', `The deliveries could not be planned: ${reasonOf(error)}`);
	}
}

/** How a destination's job delivers: until the signal is aborted, and for how long, in milliseconds, before it gives way. */
export interface Delivering {
	signal: AbortSignal;
	turn: number;
}

/**
 * Delivers to the destination, as the job of the delivery queue: its next
 * day and the days after it, one at a time, while they are complete, and
 * then the revisions due, oldest first, where it gets them, while it is
 * switched on. It stops at a delivery that fails, and records the failure:
 * the delivery is tried again, as it was first made and with the same id,
 * before anything else, once the pause after its attempts has passed and the
 * planner sends a job. It stops between deliveries when the signal is
 * aborted, and once a delivery taken ends its turn, when it sends the
 * destination's next job, behind those of the other destinations waiting.
 * Each failure is logged, with the destination, the day, the kind and why,
 * never with the destination's address or secret.
 */
export async function deliverDays(
	{ db, boss, clock, keys, allowPrivateDestinations, deliveryTimeout, log }: Services,
	{ destinationId }: DeliveryJob,
	{ signal, turn }: Delivering
): Promise<void> {
	const started = performance.now();
	while (!signal.aborted) {
		const found = await destinationOf(db, destinationId);
		if (!found?.switchedOn || pausing(found, new Date(clock.now()))) return;
		if (await dropsRevision(db, found)) continue;
		const making =
			found.deliveryId === null
				? await makeDelivery(db, found, new Date(clock.now()), signal)
				: await deliveryBeingMade(db, found, found.deliveryId);
		if (making === 'none') return;
		// The destination changed meanwhile, as when everything is sent again, and is read anew.
		if (making === 'changed') continue;
		const sent = await send(
			{
				address: found.address,
				secret: openSecret(keys.secret, destinationId, found.sealedSecret)
			},
			{ id: making.id, body: making.body },
			{ allowPrivate: allowPrivateDestinations, timeout: deliveryTimeout }
		);
		const now = new Date(clock.now());
		if (!sent.delivered) {
			await recordFailure(db, found, making.id, sent.failure, now);
			const { day, kind } = making.delivery;
			log.warn(
				'deliveries',
				`The delivery of ${day} (${kind}) to ${found.name} for ${found.organisation} failed at attempt ${found.attempts + 1}: ${failureText(sent.failure)}.`
			);
			return;
		}
		await recordTaken(db, destinationId, making, now);
		if (performance.now() - started >= turn) {
			await sendDeliveryJob(boss, destinationId);
			return;
		}
	}
}

/** Why a delivery failed, for the log: never what the receiver answered, beyond its status. */
function failureText(failure: DeliveryFailure): string {
	switch (failure.failure) {
		case 'status':
			return `the receiver answered with the status ${failure.status}`;
		case 'timeout':
			return 'the receiver did not answer in time';
		case 'network':
			return `the network failed with ${failure.error}`;
		case 'secret':
			return 'the secret of the destination cannot be read';
		case 'address':
			return `the address no longer passes the check: ${failure.problem}`;
	}
}

/** Sends the destination's job, unless one is waiting already. */
async function sendDeliveryJob(boss: Services['boss'], destinationId: string): Promise<void> {
	const job: DeliveryJob = { destinationId };
	await boss.send(deliveryQueue, job, { singletonKey: destinationId });
}

/** Whether the destination's delivery failed, and the pause before it is tried again has not passed by the time given. */
function pausing({ retryAt }: Pick<FoundDestination, 'retryAt'>, now: Date): boolean {
	return retryAt !== null && retryAt > now;
}

/**
 * Records that the delivery being made failed at the time given, and why,
 * and when it is tried again: after the pause that its attempts, this one
 * included, call for. The destination has been failing since its first
 * failure after a delivery that succeeded. Only where it is still making
 * this delivery, so that a delivery set aside meanwhile, as when everything
 * is sent again, leaves the next one to be tried at once.
 */
async function recordFailure(
	db: Executor,
	found: FoundDestination,
	id: string,
	failure: DeliveryFailure,
	now: Date
): Promise<void> {
	const attempts = found.attempts + 1;
	await db
		.update(destination)
		.set({
			attempts,
			retryAt: new Date(now.getTime() + pauseAfter(attempts)),
			failingSince: sql`coalesce(${destination.failingSince}, ${now.toISOString()}::timestamptz)`,
			latestError: failure
		})
		.where(and(eq(destination.id, found.id), eq(destination.deliveryId, id)));
}

/**
 * Records that the receiver took the delivery being made, at the time given:
 * the day delivered is kept with the digests of what was sent, the
 * destination is failing no more, and its progress moves on past the day,
 * or past the revision, with no delivery being made.
 */
async function recordTaken(
	db: Database,
	destinationId: string,
	{ id, delivery, madeAfter }: Making,
	now: Date
): Promise<void> {
	await db.transaction(async (tx) => {
		const [still] = await tx
			.select({ id: destination.id })
			.from(destination)
			.where(eq(destination.id, destinationId))
			.for('no key update');
		if (!still) return;
		await keepDelivered(tx, destinationId, delivery, madeAfter, now);
		await tx
			.update(destination)
			.set({ failingSince: null, latestError: null, lastDeliveredAt: now })
			.where(eq(destination.id, destinationId));
		// Only where it is still making this delivery, so that a change made
		// meanwhile, as when everything is sent again, is kept.
		const stillMaking = and(eq(destination.id, destinationId), eq(destination.deliveryId, id));
		await tx
			.update(destination)
			.set({
				...noDeliveryBeingMade,
				...(delivery.kind !== 'revision' && { nextDay: dayAfter(delivery.day) })
			})
			.where(
				delivery.kind === 'revision'
					? stillMaking
					: and(stillMaking, eq(destination.nextDay, delivery.day))
			);
	});
}

/** The delivery being made, as it is sent: its id, its body as the JSON text sent, and what it holds and was made after. */
interface Making {
	id: string;
	body: string;
	delivery: DayDelivery;
	madeAfter: MadeAfter;
}

/**
 * The delivery that the destination is making, as it was first made, which
 * goes again unchanged, or `changed` where it is no longer making it.
 */
async function deliveryBeingMade(
	db: Executor,
	found: FoundDestination,
	id: string
): Promise<Making | 'changed'> {
	const [kept] = await db
		.select({ body: destination.deliveryBody, madeAfter: destination.deliveryMadeAfter })
		.from(destination)
		.where(and(eq(destination.id, found.id), eq(destination.deliveryId, id)));
	// The database holds a delivery being made with its body and what it was made after.
	if (!kept?.body || !kept.madeAfter) return 'changed';
	return {
		id,
		body: kept.body,
		delivery: JSON.parse(kept.body) as DayDelivery,
		madeAfter: kept.madeAfter
	};
}

/**
 * Makes the delivery due to the destination now, if any, and keeps it as the
 * delivery being made, with a new id, so that it goes unchanged each time it
 * is tried again; or `changed` where the destination's progress changed
 * while it was made, which it is then read again for.
 */
async function makeDelivery(
	db: Database,
	found: FoundDestination,
	now: Date,
	signal: AbortSignal
): Promise<Making | 'none' | 'changed'> {
	const due = await nextDelivery(db, found, now, signal);
	if (!due) return 'none';
	const id = randomUUID();
	const body = JSON.stringify(due.delivery);
	const kept = await db
		.update(destination)
		.set({
			deliveryId: id,
			deliveryBody: body,
			deliveryMadeAfter: due.madeAfter,
			revisionDay: due.delivery.kind === 'revision' ? due.delivery.day : null
		})
		.where(
			and(
				eq(destination.id, found.id),
				isNull(destination.deliveryId),
				eq(destination.nextDay, found.nextDay)
			)
		)
		.returning({ id: destination.id });
	return kept.length === 0 ? 'changed' : { id, body, ...due };
}

/** A day's delivery due to a destination, as it is to be sent now, with what it is made after. */
interface Due {
	delivery: DayDelivery;
	madeAfter: MadeAfter;
}

/**
 * The delivery due to the destination now, where it is making none: its
 * next day, if complete, as `again` where it was sent before; else the
 * oldest revision due, where it gets them.
 */
async function nextDelivery(
	db: Database,
	found: FoundDestination,
	now: Date,
	signal: AbortSignal
): Promise<Due | undefined> {
	const today = dayIn(found.timeZone, now);
	const complete = (day: string) => isComplete(db, found.organisationId, day, today);
	if (await complete(found.nextDay)) {
		const day = { organisationId: found.organisationId, day: found.nextDay };
		const made = await madeAfter(db, day.organisationId, day.day);
		// A day sent before goes again, as when everything is sent again from a day.
		const kind = (await sentBefore(db, found.id, day.day)) ? 'again' : 'day';
		const delivery = await dayDelivery(db, { ...day, answers: found.getsAnswers, kind });
		return { delivery, madeAfter: made };
	}
	if (!found.getsRevisions) return undefined;
	return dueRevision(db, found, complete, signal);
}

/**
 * Sets aside the revision that the destination is making, where it no longer
 * gets revisions, or its next day has been set back to the revision's day or
 * before, which sends the day again all the same, and says whether it did.
 */
async function dropsRevision(db: Executor, found: FoundDestination): Promise<boolean> {
	const { revisionDay } = found;
	if (revisionDay === null || (found.getsRevisions && revisionDay < found.nextDay)) return false;
	await db
		.update(destination)
		.set(noDeliveryBeingMade)
		.where(and(eq(destination.id, found.id), eq(destination.revisionDay, revisionDay)));
	return true;
}

/** The columns of a destination that the deliveries read, with its organisation's slug and time zone. */
const destinationColumns = {
	id: destination.id,
	name: destination.name,
	organisationId: destination.organisationId,
	organisation: organisation.slug,
	address: destination.address,
	sealedSecret: destination.sealedSecret,
	switchedOn: destination.switchedOn,
	getsAnswers: destination.getsAnswers,
	getsRevisions: destination.getsRevisions,
	nextDay: destination.nextDay,
	deliveryId: destination.deliveryId,
	revisionDay: destination.revisionDay,
	attempts: destination.attempts,
	retryAt: destination.retryAt,
	timeZone: organisation.timeZone
};

type FoundDestination = NonNullable<Awaited<ReturnType<typeof destinationOf>>>;

/** The destination, as the deliveries read it, if it is there. */
async function destinationOf(db: Executor, destinationId: string) {
	const [found] = await db
		.select(destinationColumns)
		.from(destination)
		.innerJoin(organisation, eq(organisation.id, destination.organisationId))
		.where(eq(destination.id, destinationId));
	return found;
}
