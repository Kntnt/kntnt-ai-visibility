// The deliveries of the complete days. Every minute the planner sends a job
// for each destination switched on whose next day is complete, and the job
// delivers that day and those after it, one at a time and oldest first,
// while they are complete, so that a destination with an earlier first day
// catches up on its history. Each destination's jobs run one at a time, in a
// queue of their own, so that none waits for another, and none holds up the
// collection.
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { dayAfter } from '#lib/days.ts';
import { dayIn } from '#lib/server/clock.ts';
import { reasonOf, type Executor } from '#lib/server/db/index.ts';
import { answer, call, destination, organisation, run } from '#lib/server/db/schema.ts';
import { awaitingAnalysis } from '#lib/server/hits.ts';
import { deliveryQueue, type DeliveryJob } from '../queue.ts';
import type { Services } from '../services.ts';
import { dayDelivery } from './format.ts';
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
 * and whose next day is complete, as the planner does every minute. A
 * destination whose job is waiting or being worked gets no other. A failure
 * is logged, so that the planner's other work is done all the same.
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
			.select({
				id: destination.id,
				organisationId: destination.organisationId,
				nextDay: destination.nextDay,
				timeZone: organisation.timeZone
			})
			.from(destination)
			.innerJoin(organisation, eq(organisation.id, destination.organisationId))
			.where(eq(destination.switchedOn, true));
		for (const { id, organisationId, nextDay, timeZone } of destinations) {
			if (await isComplete(db, organisationId, nextDay, dayIn(timeZone, now))) {
				const job: DeliveryJob = { destinationId: id };
				await boss.send(deliveryQueue, job, { singletonKey: id });
			}
		}
	} catch (error) {
		log(`The deliveries could not be planned: ${reasonOf(error)}`);
	}
}

/**
 * Delivers the destination's next day, as the job of the delivery queue,
 * and the days after it, one at a time, while they are complete and the
 * destination is switched on. It stops at a delivery that fails, which is
 * tried again, with the same id, when the planner next sends a job, and
 * between deliveries when the signal is aborted.
 */
export async function deliverDays(
	{ db, clock, keys, allowPrivateDestinations }: Services,
	{ destinationId }: DeliveryJob,
	signal: AbortSignal
): Promise<void> {
	while (!signal.aborted) {
		const due = await dueDay(db, destinationId, new Date(clock.now()));
		if (!due) return;
		const delivery = {
			id: await deliveryIdOf(db, destinationId, due.deliveryId),
			body: await dayDelivery(db, {
				organisationId: due.organisationId,
				day: due.nextDay,
				answers: due.getsAnswers
			})
		};
		const target = {
			address: due.address,
			secret: openSecret(keys.secret, destinationId, due.sealedSecret)
		};
		const sent = await send(target, delivery, { allowPrivate: allowPrivateDestinations });
		if (!sent.delivered) return;
		// Only where it is still making this delivery, so that a change made
		// meanwhile, as when everything is sent again, is kept.
		await db
			.update(destination)
			.set({
				nextDay: dayAfter(due.nextDay),
				deliveryId: null,
				lastDeliveredAt: new Date(clock.now())
			})
			.where(
				and(
					eq(destination.id, destinationId),
					eq(destination.nextDay, due.nextDay),
					eq(destination.deliveryId, delivery.id)
				)
			);
	}
}

/**
 * The id of the destination's delivery being made: the one it was given when
 * it was first tried, or else a new one, which it keeps until it is taken.
 */
async function deliveryIdOf(
	db: Executor,
	destinationId: string,
	given: string | null
): Promise<string> {
	if (given !== null) return given;
	const id = randomUUID();
	await db.update(destination).set({ deliveryId: id }).where(eq(destination.id, destinationId));
	return id;
}

/** The destination, where it is switched on and its next day is complete. */
async function dueDay(db: Executor, destinationId: string, now: Date) {
	const [found] = await db
		.select({
			organisationId: destination.organisationId,
			address: destination.address,
			sealedSecret: destination.sealedSecret,
			switchedOn: destination.switchedOn,
			getsAnswers: destination.getsAnswers,
			nextDay: destination.nextDay,
			deliveryId: destination.deliveryId,
			timeZone: organisation.timeZone
		})
		.from(destination)
		.innerJoin(organisation, eq(organisation.id, destination.organisationId))
		.where(eq(destination.id, destinationId));
	if (!found?.switchedOn) return undefined;
	const complete = await isComplete(
		db,
		found.organisationId,
		found.nextDay,
		dayIn(found.timeZone, now)
	);
	return complete ? found : undefined;
}
