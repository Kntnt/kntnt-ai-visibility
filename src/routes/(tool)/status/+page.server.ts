import { administratorOnly } from '#lib/server/access.ts';
import { database } from '#lib/server/app.ts';
import { systemClock } from '#lib/server/clock.ts';
import { readStatus } from '#lib/server/status.ts';
import type { PageServerLoad } from './$types';

/**
 * Status, for administrators: how the collection is going. An observer gets
 * 403. While a run is going, the page loads it again every ten seconds, by
 * invalidating `app:status`.
 */
export const load: PageServerLoad = async ({ locals, depends }) => {
	const { organisation } = administratorOnly(locals);
	depends('app:status');
	return {
		status: await readStatus(database(), {
			organisationId: organisation.id,
			now: new Date(systemClock.now())
		})
	};
};
