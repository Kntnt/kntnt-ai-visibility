import { fail } from '@sveltejs/kit';
import { administratorOnly } from '#lib/server/access.ts';
import { database, queue } from '#lib/server/app.ts';
import { readChangeRecords } from '#lib/server/change-records.ts';
import { systemClock } from '#lib/server/clock.ts';
import { release } from '#lib/server/release.ts';
import { readStatus, startRunFromStatus } from '#lib/server/status.ts';
import { readChangeRecordsChoice } from '#lib/status/address.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * Status, for administrators: the release that runs, how the collection is
 * going, and the change records that the address chooses. An observer or an
 * integrator gets 403, from the page and from its action. While a run is
 * going, the page loads it again every ten seconds, by invalidating
 * `app:status`.
 */
export const load: PageServerLoad = async ({ locals, depends, url }) => {
	const { organisation } = administratorOnly(locals);
	depends('app:status');
	const choice = readChangeRecordsChoice(url.searchParams);
	return {
		release: release(),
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

export const actions: Actions = {
	/**
	 * **Start a run**: starts a run by hand, as `run` does, whose calls the
	 * worker makes, and gives how many. Refused with 409 where it would make no
	 * calls, as when the settings have changed since the page was loaded.
	 */
	start: async ({ locals }) => {
		const { organisation } = administratorOnly(locals);
		const start = await startRunFromStatus(
			{ db: database(), boss: await queue(), clock: systemClock },
			organisation.id
		);
		if ('refused' in start) return fail(409, { toAsk: start.refused });
		return { calls: start.started.calls };
	}
};
