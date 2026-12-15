import { error } from '@sveltejs/kit';
import { connectsDestinations } from '#lib/destinations.ts';
import { m } from '#lib/paraglide/messages.js';
import type { Organisation } from './installation.ts';

/**
 * Lets an administrator through, and refuses anyone else with 403: what the
 * pages and actions of Settings and Status call first, so that an observer or
 * an integrator is refused whether they follow a link or ask for the address
 * directly. The hook has already sent a visitor without a session to sign-in.
 * Gives the organisation and the administrator. Only the app imports this
 * module.
 */
export function administratorOnly(locals: App.Locals): {
	organisation: Organisation;
	user: NonNullable<App.Locals['user']>;
} {
	const { organisation, user } = locals;
	if (!organisation || user?.role !== 'administrator') {
		error(403, m.administrator_only());
	}
	return { organisation, user };
}

/**
 * Lets an administrator or an integrator through, and refuses an observer
 * with 403: what the page and the actions of Destinations call first, as
 * `administratorOnly` is for Settings and Status. Gives the organisation and
 * the user.
 */
export function administratorOrIntegrator(locals: App.Locals): {
	organisation: Organisation;
	user: NonNullable<App.Locals['user']>;
} {
	const { organisation, user } = locals;
	if (!organisation || !user || !connectsDestinations(user.role)) {
		error(403, m.destinations_only());
	}
	return { organisation, user };
}
