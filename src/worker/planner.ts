import { eq } from 'drizzle-orm';
import { timeOfDayHasCome } from '#lib/server/clock.ts';
import { reasonOf } from '#lib/server/db/index.ts';
import { organisation, schedule } from '#lib/server/db/schema.ts';
import { noteHeartbeat } from '#lib/server/heartbeat.ts';
import { startScheduledRun } from './runs.ts';
import type { Services } from './services.ts';

/**
 * Notes the worker's heartbeat at the clock's time, as the planner does each
 * minute before it plans anything, for `/health` and the worker's health
 * check. A failure is logged, so that the planner plans all the same.
 */
export async function noteWorkerHeartbeat(
	services: Pick<Services, 'db' | 'clock' | 'log'>
): Promise<void> {
	try {
		await noteHeartbeat(services.db, new Date(services.clock.now()));
	} catch (error) {
		services.log.error(
			'planner',
			`The heartbeat of the worker could not be noted: ${reasonOf(error)}`
		);
	}
}

/**
 * Plans the scheduled runs, as the planner's job, which the worker runs every
 * minute: starts the run of every organisation whose time of day has come
 * in its time zone. A failure is logged, so that the planner's other work is
 * done all the same, and the next minute's planning tries again.
 */
export async function planRuns(
	services: Pick<Services, 'db' | 'boss' | 'clock' | 'log'>
): Promise<void> {
	try {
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
	} catch (error) {
		services.log.error('planner', `The runs could not be planned: ${reasonOf(error)}`);
	}
}
