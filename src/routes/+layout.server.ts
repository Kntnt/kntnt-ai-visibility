import { database } from '#lib/server/app.ts';
import { dayIn, systemClock } from '#lib/server/clock.ts';
import { reasonOf } from '#lib/server/db/index.ts';
import { deliveryWarning, type DeliveryWarning } from '#lib/server/destinations.ts';
import { log } from '#lib/server/log.ts';
import { version } from '#lib/server/release.ts';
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
	organisation: locals.organisation && { name: locals.organisation.name },
	...shownTo(locals),
	deliveryWarning: await warningFor(locals, url)
});

/**
 * Whom the page is shown to: anyone, where it shows a notice in place of the
 * tool; the user signed in; or a visitor. The first two get the version of the
 * release, which the links to its guides name. A visitor, such as one on the
 * sign-in page, doesn't, since the release tells which known faults an
 * installation has, as `/health` doesn't tell it either.
 */
function shownTo({ notice, user }: App.Locals) {
	if (notice) return { notice, user: undefined, version };
	if (user) return { notice: undefined, user, version };
	return { notice: undefined, user: undefined, version: undefined };
}

/**
 * The warning of the destinations that have been failing for an hour or
 * more, for a user signed in. Reading the page's path makes SvelteKit load
 * it again at each page the user goes to, so that the warning comes and goes
 * as the deliveries fail and work again. Where it can't be read, the page
 * shows without it, since every page, the error pages too, reads it, and the
 * failure goes to the log.
 */
async function warningFor(
	{ organisation, user }: App.Locals,
	{ pathname }: URL
): Promise<DeliveryWarning | undefined> {
	if (!organisation || !user || !pathname) return undefined;
	try {
		return await deliveryWarning(database(), organisation.id, new Date(systemClock.now()));
	} catch (error) {
		log.error(
			'app',
			`The warning about failing destinations could not be read: ${reasonOf(error)}`
		);
		return undefined;
	}
}
