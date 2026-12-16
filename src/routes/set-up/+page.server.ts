import { fail } from '@sveltejs/kit';
import { z } from 'zod';
import { auth, database, signInAfterwards } from '#lib/server/app.ts';
import { passwordProblem } from '#lib/passwords.ts';
import { isTimeZone, systemClock } from '#lib/server/clock.ts';
import { field } from '#lib/server/forms.ts';
import { readInstallation } from '#lib/server/installation.ts';
import { version } from '#lib/server/release.ts';
import { openSetUpLink, setUp } from '#lib/server/set-up.ts';
import { m } from '#lib/paraglide/messages.js';
import type { Actions, PageServerLoad } from './$types';

/**
 * The page that a set-up link opens. The hook lets a visitor through to it in
 * an installation with no administrator, and in one that is set up, where it
 * says that the link has been used. In the first, it gives the version of the
 * release, whose guide to running the tool the page links to where it has no
 * link to open.
 */
export const load: PageServerLoad = async () =>
	(await readInstallation(database())).state === 'ready'
		? { setUp: true as const }
		: { setUp: false as const, version };

/** The fields of the set-up form, as sent, so that the page can show them again. */
interface SetUpValues {
	name: string;
	email: string;
	organisation: string;
	timeZone: string;
}

export const actions: Actions = {
	/**
	 * Tells the page what the link in its fragment, which reaches no server
	 * but this, leads to, before it asks for anything.
	 */
	open: async ({ request }) => {
		const token = field(await request.formData(), 'token');
		return { link: await openSetUpLink(database(), token, new Date(systemClock.now())) };
	},

	/** Sets the tool up, signs the new administrator in, and shows them the Overview. */
	setUp: async ({ request }) => {
		const form = await request.formData();
		const values: SetUpValues = {
			name: field(form, 'name').trim(),
			email: field(form, 'email').trim(),
			organisation: field(form, 'organisation').trim(),
			timeZone: field(form, 'timeZone')
		};
		const password = field(form, 'password');
		// The page asks for the organisation only where no import has made one.
		const withOrganisation = form.has('organisation');

		const errors: Partial<Record<keyof SetUpValues | 'password', string>> = {};
		if (!values.name) errors.name = m.set_up_error_name();
		if (!z.email().safeParse(values.email).success) errors.email = m.set_up_error_email();
		const passwordIsWrong = passwordProblem(password);
		if (passwordIsWrong) errors.password = passwordIsWrong;
		if (withOrganisation && !values.organisation) {
			errors.organisation = m.set_up_error_organisation();
		}
		if (withOrganisation && !isTimeZone(values.timeZone)) {
			errors.timeZone = m.set_up_error_time_zone();
		}
		if (Object.keys(errors).length > 0) return fail(400, { values, errors });

		const { password: hasher } = await auth().$context;
		const result = await setUp(database(), new Date(systemClock.now()), {
			token: field(form, 'token'),
			name: values.name,
			email: values.email,
			passwordHash: await hasher.hash(password),
			organisation: withOrganisation
				? { name: values.organisation, timeZone: values.timeZone }
				: undefined
		});
		switch (result.status) {
			case 'invalid link':
				return fail(410, { values, errors, invalidLink: true });
			case 'organisation needed':
				// An organisation was removed while the page was open; it asks again.
				return fail(409, { values, errors, organisationNeeded: true });
			case 'email in use':
				return fail(400, { values, errors: { email: m.set_up_error_email_in_use() } });
		}

		await signInAfterwards(values.email, password);
	}
};
