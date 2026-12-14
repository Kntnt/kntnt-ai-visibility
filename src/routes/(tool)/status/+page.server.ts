import { administratorOnly } from '#lib/server/access.ts';
import { database } from '#lib/server/app.ts';
import { readChangeRecords } from '#lib/server/change-records.ts';
import { systemClock } from '#lib/server/clock.ts';
import { readStatus } from '#lib/server/status.ts';
import { readChangeRecordsChoice } from '#lib/status/address.ts';
import type { PageServerLoad } from './$types';

/**
 * Status, for administrators: how the collection is going, and the change
 * records that the address chooses. An observer gets 403. While a run is
 * going, the page loads it again every ten seconds, by invalidating
 * `app:status`.
 */
export const load: PageServerLoad = async ({ locals, depends, url }) => {
	const { organisation } = administratorOnly(locals);
	depends('app:status');
	const choice = readChangeRecordsChoice(url.searchParams);
	return {
		status: await readStatus(database(), {
			organisationId: organisation.id,
			now: new Date(systemClock.now())
		}),
		changeRecords: {
			choice,
			...(await readChangeRecords(database(), organisation.id, {
				kind: choice.kind,
				latest: choice.shown
			}))
		}
	};
};
