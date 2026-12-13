import { overviewQuery } from '#lib/overview/address.ts';
import { database } from '#lib/server/app.ts';
import { systemClock } from '#lib/server/clock.ts';
import { workOutOverview } from '#lib/server/overview.ts';
import type { PageServerLoad } from './$types';

/**
 * The Overview of the measurement, for the period and comparison its address
 * chooses, with the query string that chooses them, each key at its default
 * left out; and whether its user is one who can import settings. An
 * installation that is not ready has no Overview, since every page shows its
 * notice instead.
 */
export const load: PageServerLoad = async ({ locals, url }) => {
	if (locals.notice) return {};
	const overview = await workOutOverview(database(), {
		// Else the hook lets only a user signed in to the organisation this far.
		organisationId: locals.organisation!.id,
		query: url.searchParams,
		now: new Date(systemClock.now())
	});
	return {
		overview,
		overviewQuery: overviewQuery(overview.choice),
		administrator: locals.user?.role === 'administrator',
		results: true
	};
};
