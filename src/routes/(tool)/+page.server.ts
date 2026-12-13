import { fail } from '@sveltejs/kit';
import { overviewQuery } from '#lib/overview/address.ts';
import { readAnswersForm } from '#lib/overview/answers.ts';
import { database } from '#lib/server/app.ts';
import { systemClock } from '#lib/server/clock.ts';
import { UnknownGroupError } from '#lib/server/metrics.ts';
import { answersBehindOverview, workOutOverview } from '#lib/server/overview.ts';
import type { Actions, PageServerLoad } from './$types';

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

export const actions = {
	/**
	 * A page of the answers behind one of the Overview's figures, which its
	 * side sheet asks for: for the period and filters that the address
	 * chooses, and the figure, row and page that the form gives. The hook
	 * sends a request without a session to sign-in, so it gets no answers.
	 */
	answers: async ({ locals, request, url }) => {
		const asked = readAnswersForm(await request.formData());
		if (asked === undefined) return fail(400);
		try {
			return await answersBehindOverview(database(), {
				organisationId: locals.organisation!.id,
				query: url.searchParams,
				now: new Date(systemClock.now()),
				...asked
			});
		} catch (error) {
			if (error instanceof UnknownGroupError) return fail(400);
			throw error;
		}
	}
} satisfies Actions;
