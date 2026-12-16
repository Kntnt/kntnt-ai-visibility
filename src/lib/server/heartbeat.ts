// The worker's heartbeat: the time the planner last began to plan, which it
// notes each minute before it plans anything. `/health` and the worker's
// health check in Compose read it, to tell a worker that has stopped or hung.
import { timeIn } from './clock.ts';
import type { Executor } from './db/index.ts';
import { workerHeartbeat } from './db/schema.ts';
import { count } from './words.ts';

/** How old the heartbeat may be before the worker counts as having done nothing. */
const heartbeatLimit = 5 * 60_000;

/** The limit in words, "5 minutes". */
export const heartbeatLimitInWords = count(heartbeatLimit / 60_000, 'minute');

/** Notes the heartbeat at this time, in place of the one noted before. */
export async function noteHeartbeat(db: Executor, at: Date): Promise<void> {
	await db
		.insert(workerHeartbeat)
		.values({ notedAt: at })
		.onConflictDoUpdate({ target: workerHeartbeat.id, set: { notedAt: at } });
}

/**
 * How the worker's heartbeat stands at this time: when it was last noted, if
 * ever, and whether that is within the limit.
 */
export async function readHeartbeat(
	db: Executor,
	now: Date
): Promise<{ notedAt: Date | undefined; fresh: boolean }> {
	const [heartbeat] = await db.select({ notedAt: workerHeartbeat.notedAt }).from(workerHeartbeat);
	const notedAt = heartbeat?.notedAt;
	return { notedAt, fresh: !!notedAt && now.getTime() - notedAt.getTime() <= heartbeatLimit };
}

/** The heartbeat as the log and the health check say it, such as "2027-01-04 06:00 UTC". */
export const heartbeatTime = (notedAt: Date) => `${timeIn('UTC', notedAt)} UTC`;

/**
 * What the log says of a heartbeat older than the limit, such as "The worker
 * last began to plan at 2027-01-04 06:00 UTC, more than 5 minutes ago."
 */
export const staleHeartbeat = (notedAt: Date) =>
	`The worker last began to plan at ${heartbeatTime(notedAt)}, more than ${heartbeatLimitInWords} ago.`;
