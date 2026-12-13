import { database } from '#lib/server/app.ts';
import { systemClock } from '#lib/server/clock.ts';
import { workOutOverview } from '#lib/server/overview.ts';
import type { PageServerLoad } from './$types';

/**
 * The Overview of the measurement, for the period and comparison its address
 * chooses, and whether its user is one who can import settings.
 */
export const load: PageServerLoad = async ({ locals, url }) => ({
	overview: await workOutOverview(database(), {
		// The hook lets only a user signed in to the organisation this far.
		organisationId: locals.organisation!.id,
		query: url.searchParams,
		now: new Date(systemClock.now())
	}),
	administrator: locals.user?.role === 'administrator',
	results: true
});
