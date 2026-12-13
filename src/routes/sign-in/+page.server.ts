import { fail, redirect } from '@sveltejs/kit';
import { auth, throughHandler } from '#lib/server/app.ts';
import { field } from '#lib/server/forms.ts';
import { longestPassword, shortestPassword } from '#lib/passwords.ts';
import { m } from '#lib/paraglide/messages.js';
import type { Actions, PageServerLoad } from './$types';

/** The page to return to after signing in, `to` in the address, which the hook sets. */
export const load: PageServerLoad = ({ locals, url }) => {
	const to = url.searchParams.get('to') ?? '';
	if (locals.user) redirect(303, returnPath(to));
	return { to };
};

export const actions: Actions = {
	/**
	 * Signs a user in with Better Auth, and returns them to the page they asked
	 * for. An unknown email and a wrong password give the same answer, so that
	 * nobody learns who has an account. Sign-in goes through Better Auth's
	 * handler, whose rate limiting refuses a fourth attempt from one address
	 * within ten seconds, whether the password is right or not.
	 */
	signIn: async ({ request }) => {
		const form = await request.formData();
		const email = field(form, 'email').trim();
		const password = field(form, 'password');
		const answer = await throughHandler('/sign-in/email', { email, password });
		// Better Auth refuses a wrong email or password with 401, and one that is
		// no email or too long a password with 400.
		if (answer.status === 400 || answer.status === 401) return fail(400, { email, wrong: true });
		if (answer.status === 429) return fail(429, { email, tooMany: true });
		if (!answer.ok) throw new Error(`Better Auth answered a sign-in with ${answer.status}.`);
		redirect(303, returnPath(field(form, 'to')));
	},

	/** Ends the user's session, and shows sign-in. */
	signOut: async ({ request }) => {
		await auth().api.signOut({ headers: request.headers });
		redirect(303, '/sign-in');
	},

	/**
	 * Changes the password of the user signed in, who gives the current one
	 * too, from the user menu on any page. It signs them out everywhere else,
	 * but not here. It goes through Better Auth's handler, whose rate limiting
	 * refuses a fourth attempt from one address within ten seconds, as for
	 * sign-in.
	 */
	changePassword: async ({ locals, request }) => {
		if (!locals.user) redirect(303, '/sign-in');
		const form = await request.formData();
		const current = field(form, 'current');
		const chosen = field(form, 'new');

		if (chosen.length < shortestPassword) {
			return fail(400, { errors: { new: m.error_password_short({ length: shortestPassword }) } });
		}
		if (chosen.length > longestPassword) {
			return fail(400, { errors: { new: m.error_password_long({ length: longestPassword }) } });
		}
		const answer = await throughHandler('/change-password', {
			currentPassword: current,
			newPassword: chosen,
			revokeOtherSessions: true
		});
		// Better Auth refuses a wrong current password with 400, and a request
		// without a session, such as one whose session has just ended, with 401.
		if (answer.status === 400)
			return fail(400, { errors: { current: m.current_password_wrong() } });
		if (answer.status === 401) redirect(303, '/sign-in');
		if (answer.status === 429) return fail(429, { tooMany: true });
		if (!answer.ok)
			throw new Error(`Better Auth answered a change of password with ${answer.status}.`);
		return { changed: true };
	}
};

/**
 * The page to return to: the path given, if it is one of the tool's own,
 * and otherwise the Overview, so that a link to sign-in can never send a user
 * to an address outside the tool.
 */
function returnPath(to: string): string {
	if (!to.startsWith('/') || to.startsWith('//') || to.startsWith('/\\')) return '/';
	const base = 'http://tool.invalid';
	const url = new URL(to, base);
	return url.origin === base ? url.pathname + url.search + url.hash : '/';
}
