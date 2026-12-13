import { dayIn, systemClock } from '#lib/server/clock.ts';
import type { LayoutServerLoad } from './$types';

/**
 * What every page shows: the notice in place of the tool, or the organisation
 * and the user signed in; the theme it is drawn in; and the day it is drawn
 * on, which its printout gives until the browser gives its own.
 */
export const load: LayoutServerLoad = ({ locals }) => ({
	theme: locals.theme,
	today: dayIn('UTC', new Date(systemClock.now())),
	notice: locals.notice,
	organisation: locals.organisation && { name: locals.organisation.name },
	user: locals.user
});
