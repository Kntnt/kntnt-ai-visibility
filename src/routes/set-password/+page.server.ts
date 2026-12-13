import { fail } from '@sveltejs/kit';
import { auth, database, signInAfterwards } from '#lib/server/app.ts';
import { longestPassword, shortestPassword } from '#lib/passwords.ts';
import { systemClock } from '#lib/server/clock.ts';
import { field } from '#lib/server/forms.ts';
import { openPasswordLink, setPassword } from '#lib/server/users.ts';
import { m } from '#lib/paraglide/messages.js';
import type { Actions } from './$types';

/**
 * The page that a password link opens, on which a user chooses a password.
 * The hook lets anyone through to it, signed in or not.
 */
export const actions: Actions = {
	/**
	 * Tells the page what the link in its fragment, which reaches no server
	 * but this, leads to, before it asks for anything: whose it is, and until
	 * when it works.
	 */
	open: async ({ request }) => {
		const token = field(await request.formData(), 'token');
		return { link: await openPasswordLink(database(), token, new Date(systemClock.now())) };
	},

	/**
	 * Sets the password, which signs the user out everywhere else, then signs
	 * them in here, and shows them the Overview.
	 */
	choose: async ({ request }) => {
		const form = await request.formData();
		const password = field(form, 'password');
		const again = field(form, 'again');

		const errors: { password?: string; again?: string } = {};
		if (password.length < shortestPassword) {
			errors.password = m.error_password_short({ length: shortestPassword });
		} else if (password.length > longestPassword) {
			errors.password = m.error_password_long({ length: longestPassword });
		} else if (again !== password) {
			errors.again = m.error_passwords_differ();
		}
		if (errors.password || errors.again) return fail(400, { errors });

		const { password: hasher } = await auth().$context;
		const result = await setPassword(database(), new Date(systemClock.now()), {
			token: field(form, 'token'),
			passwordHash: await hasher.hash(password)
		});
		if (result.status === 'invalid link') return fail(410, { invalidLink: true });

		await signInAfterwards(result.email, password);
	}
};
