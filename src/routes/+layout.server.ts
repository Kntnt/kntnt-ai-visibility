import { database } from '#lib/server/app.ts';
import { dayIn, systemClock } from '#lib/server/clock.ts';
import { deliveryWarning, type DeliveryWarning } from '#lib/server/destinations.ts';
import type { LayoutServerLoad } from './$types';

/**
 * What every page shows: the notice in place of the tool, or the organisation
 * and the user signed in, with the warning of the destinations that have been
 * failing for an hour or more, if any; the theme it is drawn in; and the day
 * it is drawn on, which its printout gives until the browser gives its own.
 */
export const load: LayoutServerLoad = async ({ locals, url }) => ({
	theme: locals.theme,
	today: dayIn('UTC', new Date(systemClock.now())),
	notice: locals.notice,
	organisation: locals.organisation && { name: locals.organisation.name },
	user: locals.user,
	deliveryWarning: await warningFor(locals, url)
});

/**
 * The warning of the destinations that have been failing for an hour or
 * more, for a user signed in. Reading the page's path makes SvelteKit load
 * it again at each page the user goes to, so that the warning comes and goes
 * as the deliveries fail and work again.
 */
async function warningFor(
	{ organisation, user }: App.Locals,
	{ pathname }: URL
): Promise<DeliveryWarning | undefined> {
	if (!organisation || !user || !pathname) return undefined;
	return deliveryWarning(database(), organisation.id, new Date(systemClock.now()));
}
