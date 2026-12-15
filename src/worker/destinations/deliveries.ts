// The deliveries of the complete days, and the revisions. Every minute the
// planner sends a job for each destination switched on that has something to
// send, and the job delivers its next day and those after it, one at a time
// and oldest first, while they are complete, so that a destination with an
// earlier first day catches up on its history. Then it sends the revisions
// due, oldest first, where the destination gets them. Each destination's jobs
// run one at a time, in a queue of their own, so that none waits for
// another, and none holds up the collection. A delivery that fails is tried
// again, with the same id, after a pause that grows with its attempts, and
// the destination sends nothing else meanwhile, so that no day is skipped.
import { randomUUID } from 'node:crypto';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { dayAfter } from '#lib/days.ts';
import { dayIn } from '#lib/server/clock.ts';
import { reasonOf, type Database, type Executor } from '#lib/server/db/index.ts';
import { answer, call, destination, organisation, run } from '#lib/server/db/schema.ts';
import { awaitingAnalysis } from '#lib/server/hits.ts';
import { deliveryQueue, type DeliveryJob } from '../queue.ts';
import type { Services } from '../services.ts';
import { dayDelivery, type DayDelivery } from './format.ts';
import {
	dueRevision,
	keepDelivered,
	madeAfter,
	revisionOfDay,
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
 * and has something to send, as the planner does every minute: a complete
 * next day, a revision being made, or a day delivered that has been noted
 * since, where it gets revisions. A destination whose delivery failed gets
 * none until the pause before its next attempt has passed. A destination
 * whose job is waiting or being worked gets no other. A failure is logged,
 * so that the planner's other work is done all the same.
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
				found.revisionDay !== null ||
				(await isComplete(db, found.organisationId, found.nextDay, today)) ||
				(found.getsRevisions && (await revisionsNoted(db, found)));
			if (due) {
				const job: DeliveryJob = { destinationId: found.id };
				await boss.send(deliveryQueue, job, { singletonKey: found.id });
			}
		}
	} catch (error) {
		log(`The deliveries could not be planned: ${reasonOf(error)}`);
	}
}

/**
 * Delivers to the destination, as the job of the delivery queue: its next
 * day and the days after it, one at a time, while they are complete, and
 * then the revisions due, oldest first, where it gets them, while it is
 * switched on. It stops at a delivery that fails, and records the failure:
 * the delivery is tried again, with the same id, before anything else, once
 * the pause after its attempts has passed and the planner sends a job. It
 * stops between deliveries when the signal is aborted.
 */
export async function deliverDays(
	{ db, clock, keys, allowPrivateDestinations, deliveryTimeout }: Services,
	{ destinationId }: DeliveryJob,
	signal: AbortSignal
): Promise<void> {
	while (!signal.aborted) {
		const found = await destinationOf(db, destinationId);
		if (!found?.switchedOn || pausing(found, new Date(clock.now()))) return;
		if (await dropsRevision(db, found)) continue;
		const due = await nextDelivery(db, found, new Date(clock.now()), signal);
		if (!due) return;
		const id = await deliveryIdOf(db, found, due);
		const target = {
			address: found.address,
			secret: openSecret(keys.secret, destinationId, found.sealedSecret)
		};
		const sent = await send(
			target,
			{ id, body: due.delivery },
			{ allowPrivate: allowPrivateDestinations, timeout: deliveryTimeout }
		);
		const now = new Date(clock.now());
		if (!sent.delivered) {
			await recordFailure(db, found, id, sent.failure, now);
			return;
		}
		await db.transaction(async (tx) => {
			const [still] = await tx
				.select({ id: destination.id })
				.from(destination)
				.where(eq(destination.id, destinationId))
				.for('no key update');
			if (!still) return;
			await keepDelivered(tx, destinationId, due.delivery, due.madeAfter, due.at);
			// The receiver took it, so the destination is failing no more.
			await tx
				.update(destination)
				.set({
					attempts: 0,
					retryAt: null,
					failingSince: null,
					latestError: null,
					lastDeliveredAt: now
				})
				.where(eq(destination.id, destinationId));
			// Only where it is still making this delivery, so that a change made
			// meanwhile, as when everything is sent again, is kept.
			const making = and(eq(destination.id, destinationId), eq(destination.deliveryId, id));
			await tx
				.update(destination)
				.set({
					...(due.delivery.kind === 'revision'
						? { revisionDay: null }
						: { nextDay: dayAfter(due.delivery.day) }),
					deliveryId: null
				})
				.where(
					due.delivery.kind === 'revision'
						? and(making, eq(destination.revisionDay, due.delivery.day))
						: and(
								making,
								eq(destination.nextDay, due.delivery.day),
								isNull(destination.revisionDay)
							)
				);
		});
	}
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

/** A day's delivery due to a destination, as it is to be sent now, with what it is made after, and when. */
interface Due {
	delivery: DayDelivery;
	madeAfter: MadeAfter;
	at: Date;
}

/**
 * The delivery due to the destination now, if any: the revision being made,
 * which is tried again before anything else, once its day is complete; else
 * its next day, if complete, as `again` where it was sent before; else, unless a delivery of its next day is
 * being made, which waits for the day to be complete again, the oldest
 * revision due, where it gets them.
 */
async function nextDelivery(
	db: Database,
	found: FoundDestination,
	now: Date,
	signal: AbortSignal
): Promise<Due | undefined> {
	const today = dayIn(found.timeZone, now);
	const complete = (day: string) => isComplete(db, found.organisationId, day, today);
	if (found.revisionDay !== null) {
		if (!(await complete(found.revisionDay))) return undefined;
		const revision = await revisionOfDay(db, found, found.revisionDay);
		return revision && { ...revision, at: now };
	}
	if (await complete(found.nextDay)) {
		const day = { organisationId: found.organisationId, day: found.nextDay };
		const made = await madeAfter(db, day.organisationId, day.day);
		// A day sent before goes again, as when everything is sent again from a day.
		const kind = (await sentBefore(db, found.id, day.day)) ? 'again' : 'day';
		const delivery = await dayDelivery(db, { ...day, answers: found.getsAnswers, kind });
		return { delivery, madeAfter: made, at: now };
	}
	if (found.deliveryId !== null || !found.getsRevisions) return undefined;
	const revision = await dueRevision(db, found, complete, signal);
	return revision && { ...revision, at: now };
}

/**
 * Drops the revision that the destination is making, where it no longer gets
 * revisions, or its next day has been set back to the revision's day or
 * before, which sends the day again all the same, and says whether it did.
 */
async function dropsRevision(db: Executor, found: FoundDestination): Promise<boolean> {
	const { revisionDay } = found;
	if (revisionDay === null || (found.getsRevisions && revisionDay < found.nextDay)) return false;
	await db
		.update(destination)
		.set({ deliveryId: null, revisionDay: null })
		.where(and(eq(destination.id, found.id), eq(destination.revisionDay, revisionDay)));
	return true;
}

/**
 * The id of the destination's delivery being made: the one it was given when
 * it was first tried, or else a new one, which it keeps, with the day of a
 * revision, until it is taken.
 */
async function deliveryIdOf(
	db: Executor,
	found: FoundDestination,
	{ delivery }: Due
): Promise<string> {
	if (found.deliveryId !== null) return found.deliveryId;
	const id = randomUUID();
	await db
		.update(destination)
		.set({ deliveryId: id, revisionDay: delivery.kind === 'revision' ? delivery.day : null })
		.where(eq(destination.id, found.id));
	return id;
}

/** The columns of a destination that the deliveries read, with its organisation's time zone. */
const destinationColumns = {
	id: destination.id,
	organisationId: destination.organisationId,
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
