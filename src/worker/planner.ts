import { eq } from 'drizzle-orm';
import { organisation, schedule } from '#lib/server/db/schema.ts';
import { timeIn } from './clock.ts';
import { startScheduledRun } from './runs.ts';
import type { Services } from './services.ts';

/**
 * Plans the scheduled runs, as the planner's job, which the worker runs every
 * few minutes: starts the run of every organisation whose time of day has come
 * in its time zone.
 */
export async function planRuns(services: Pick<Services, 'db' | 'boss' | 'clock'>): Promise<void> {
	const now = new Date(services.clock.now());
	const organisations = await services.db
		.select({
			id: organisation.id,
			timeZone: organisation.timeZone,
			timeOfDay: schedule.timeOfDay
		})
		.from(organisation)
		.innerJoin(schedule, eq(schedule.organisationId, organisation.id));

	for (const org of organisations) {
		if (timeOfDayHasCome(org.timeZone, org.timeOfDay, now)) {
			await startScheduledRun(services, org, now);
		}
	}
}

/**
 * Whether the time of day, as `HH:MM` or `HH:MM:SS`, has come by the instant
 * on its day in the time zone.
 */
export function timeOfDayHasCome(timeZone: string, timeOfDay: string, instant: Date): boolean {
	return timeIn(timeZone, instant).slice(11) >= timeOfDay.slice(0, 5);
}
