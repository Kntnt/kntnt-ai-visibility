import { fail, redirect } from '@sveltejs/kit';
import { isAPIError } from 'better-auth/api';
import { auth } from '#lib/server/app.ts';
import { field } from '#lib/server/forms.ts';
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
	 * nobody learns who has an account.
	 */
	signIn: async ({ request }) => {
		const form = await request.formData();
		const email = field(form, 'email').trim();
		const password = field(form, 'password');
		try {
			await auth().api.signInEmail({ body: { email, password }, headers: request.headers });
		} catch (error) {
			// Better Auth refuses a wrong email or password with 401, and one that is
			// no email or too long a password with 400.
			if (isAPIError(error) && (error.statusCode === 400 || error.statusCode === 401)) {
				return fail(400, { email, wrong: true });
			}
			throw error;
		}
		redirect(303, returnPath(field(form, 'to')));
	},

	/** Ends the user's session, and shows sign-in. */
	signOut: async ({ request }) => {
		await auth().api.signOut({ headers: request.headers });
		redirect(303, '/sign-in');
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
