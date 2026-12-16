import { fail } from '@sveltejs/kit';
import { administratorOnly } from '#lib/server/access.ts';
import { database, queue } from '#lib/server/app.ts';
import { readChangeRecords } from '#lib/server/change-records.ts';
import { systemClock } from '#lib/server/clock.ts';
import { checksForReleases } from '#lib/server/env.ts';
import { release } from '#lib/server/release.ts';
import { readNewerRelease } from '#lib/server/releases.ts';
import { readStatus, startRunFromStatus } from '#lib/server/status.ts';
import { readChangeRecordsChoice } from '#lib/status/address.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * Status, for administrators: the release that runs, with a newer one where
 * the worker has learnt from GitHub that one is out, how the collection is
 * going, and the change records that the address chooses. An observer or an
 * integrator gets 403, from the page and from its actions. While a run is
 * going, the page asks for itself again every ten seconds, from its action
 * `update`.
 */
export const load: PageServerLoad = async ({ locals, url }) => {
	const { organisation } = administratorOnly(locals);
	return {
		release: release(),
		newerRelease: await readNewerRelease(database(), checksForReleases(process.env)),
		...(await statusPage(organisation.id, url))
	};
};

/** What Status shows, as it is now, with the change records that the address chooses. */
async function statusPage(organisationId: string, url: URL) {
	const choice = readChangeRecordsChoice(url.searchParams);
	return {
		status: await readStatus(database(), { organisationId, now: new Date(systemClock.now()) }),
		changeRecords: {
			choice,
			...(await readChangeRecords(database(), organisationId, {
				kind: choice.kind,
				latest: choice.shown
			}))
		}
	};
}

/** What Status shows, which its action `update` gives. */
export type StatusPage = Awaited<ReturnType<typeof statusPage>>;

export const actions: Actions = {
	/**
	 * An update of the page: what it shows, as it is now, which the page asks
	 * for while a run is going, and after **Start a run**. Unlike loading the
	 * page again, it lets the page keep what it shows where it fails.
	 */
	update: ({ locals, url }) => {
		const { organisation } = administratorOnly(locals);
		return statusPage(organisation.id, url);
	},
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
