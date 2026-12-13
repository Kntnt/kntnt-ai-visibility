import type { LayoutServerLoad } from './$types';

/**
 * What every page shows: the notice in place of the tool, or the organisation
 * and the user signed in; and the theme it is drawn in.
 */
export const load: LayoutServerLoad = ({ locals }) => ({
	theme: locals.theme,
	notice: locals.notice,
	organisation: locals.organisation && { name: locals.organisation.name },
	user: locals.user
});
