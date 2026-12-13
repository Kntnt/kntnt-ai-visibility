import type { LayoutServerLoad } from './$types';

/** What every page shows: the notice in place of the tool, or the organisation and the user signed in. */
export const load: LayoutServerLoad = ({ locals }) => ({
	notice: locals.notice,
	organisation: locals.organisation && { name: locals.organisation.name },
	user: locals.user
});
