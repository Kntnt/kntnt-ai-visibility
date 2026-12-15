// The deliveries of the complete days, and the revisions. Every minute the
// planner sends a job for each destination switched on that has something to
// send, and the job delivers its next day and those after it, one at a time
// and oldest first, while they are complete, so that a destination with an
// earlier first day catches up on its history. Then it sends the revisions
// due, oldest first, where the destination gets them. Each destination's jobs
// run one at a time, in a queue of their own, so that none waits for
// another, and none holds up the collection.
import { randomUUID } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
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
	type MadeAfter
} from './revisions.ts';
import { openSecret } from './secret.ts';
import { send } from './send.ts';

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
 * since, where it gets revisions. A destination whose job is waiting or
 * being worked gets no other. A failure is logged, so that the planner's
 * other work is done all the same.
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
 * switched on. It stops at a delivery that fails, which is tried again, with
 * the same id, before anything else, when the planner next sends a job, and
 * between deliveries when the signal is aborted.
 */
export async function deliverDays(
	{ db, clock, keys, allowPrivateDestinations }: Services,
	{ destinationId }: DeliveryJob,
	signal: AbortSignal
): Promise<void> {
	while (!signal.aborted) {
		const found = await destinationOf(db, destinationId);
		if (!found?.switchedOn) return;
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
			{ allowPrivate: allowPrivateDestinations }
		);
		if (!sent.delivered) return;
		const now = new Date(clock.now());
		await db.transaction(async (tx) => {
			const [still] = await tx
				.select({ id: destination.id })
				.from(destination)
				.where(eq(destination.id, destinationId))
				.for('no key update');
			if (!still) return;
			await keepDelivered(tx, destinationId, due.delivery, due.madeAfter, due.at);
			// Only where it is still making this delivery, so that a change made
			// meanwhile, as when everything is sent again, is kept.
			const making = and(eq(destination.id, destinationId), eq(destination.deliveryId, id));
			await tx
				.update(destination)
				.set({
					...(due.delivery.kind === 'revision'
						? { revisionDay: null }
						: { nextDay: dayAfter(due.delivery.day) }),
					deliveryId: null,
					lastDeliveredAt: now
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

/** A day's delivery due to a destination, as it is to be sent now, with what it is made after, and when. */
interface Due {
	delivery: DayDelivery;
	madeAfter: MadeAfter;
	at: Date;
}

/**
 * The delivery due to the destination now, if any: the revision being made,
 * which is tried again before anything else, once its day is complete; else
 * its next day, if complete; else, unless a delivery of its next day is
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
		const delivery = await dayDelivery(db, { ...day, answers: found.getsAnswers, kind: 'day' });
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
