import { fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { administratorOnly } from '#lib/server/access.ts';
import { auth, database, keySource } from '#lib/server/app.ts';
import { systemClock } from '#lib/server/clock.ts';
import { publicAddress } from '#lib/server/env.ts';
import { field } from '#lib/server/forms.ts';
import type { Role } from '#lib/server/installation.ts';
import { linkAddress } from '#lib/server/links.ts';
import { readEdits } from '#lib/server/settings-edits.ts';
import { addUser, changeRole, givePasswordLink, listUsers, removeUser } from '#lib/server/users.ts';
import { m } from '#lib/paraglide/messages.js';
import { lookUpKey, readKeyStatus, type CallKey } from '../../../worker/keys.ts';
import { providers } from '../../../worker/providers.ts';
import { keysIn } from '../../../worker/settings/edits.ts';
import { readHeldSettings } from '../../../worker/settings/held.ts';
import { readProviderStatus, type Tested } from '../../../worker/settings/provider-status.ts';
import { review, save } from '../../../worker/settings/review-and-save.ts';
import { makeTestCalls, type SavedAfterTestCalls } from '../../../worker/settings/test-calls.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * Settings, for administrators: the settings, which the page changes as a
 * draft and saves together, after a review, and the users, which it changes
 * at once. An observer gets 403 from the page and from each of its actions.
 */
export const load: PageServerLoad = async ({ locals }) => {
	const { organisation } = administratorOnly(locals);
	const db = database();
	return {
		users: await listUsers(db, organisation.id),
		settings: await readHeldSettings(db, organisation.id),
		/** The providers the tool can ask, by the settings' name for each, with the name the interface gives it. */
		providers: Object.fromEntries(
			Object.entries(providers).map(([provider, { name }]) => [provider, name])
		),
		/** What each provider's adapter declares, by the settings' name for it, which its card is built from. */
		declared: Object.fromEntries(
			Object.entries(providers).map(([provider, { declared }]) => [provider, declared])
		),
		/** What each provider added says beside its settings: the model it reported, and its latest test call. */
		providerStatus: await readProviderStatus(db, organisation.id),
		/** Where each provider's API key comes from, by the settings' name for it, which says nothing of the key itself. */
		keys: await readKeyStatus(db, organisation.id, keySource(), Object.keys(providers)),
		/** Whether a key secret is set, without which no key can be entered. */
		keySecret: keySource().secret !== undefined
	};
};

/** A password link that the page shows, for the administrator to pass on. */
export interface GivenLink {
	/** Whether it is for a user just added, or a new link for one who was there. */
	kind: 'added' | 'new';
	/** The user's name. */
	name: string;
	/** The link itself, with its token in the fragment. */
	address: string;
}

/** The fields of the form for adding a user, as sent, so that the page can show them again. */
interface NewUserValues {
	name: string;
	email: string;
	role: string;
}

const roles: readonly string[] = ['administrator', 'observer'] satisfies Role[];

export const actions: Actions = {
	/**
	 * Reviews the draft's edits, sent as JSON in the field `edits`: what
	 * saving them would do against the settings as they are now, with the
	 * rules they break. The page reviews the draft as it changes, to show
	 * each error at its field, and when Review and save is chosen.
	 */
	review: async ({ locals, request }) => {
		const { organisation } = administratorOnly(locals);
		const edits = readEdits(field(await request.formData(), 'edits'));
		if (!edits) return fail(400, { unreadable: true });
		return {
			review: await review(database(), {
				organisationId: organisation.id,
				edits,
				providers,
				keys: keySource()
			})
		};
	},

	/**
	 * Saves the draft's edits, as the review whose fingerprint is sent with
	 * them confirmed, with the administrator as who made the changes. Where the
	 * changes are no longer those reviewed, since the settings have changed
	 * meanwhile, nothing is saved, and the review as it is now is given. Each
	 * provider switched on whose settings or key change gets a test call
	 * first, with the key in the draft, or else the key looked up as a call
	 * looks it up, and where any fails, nothing is saved, and the failures are
	 * given.
	 */
	save: async ({ locals, request }) => {
		const { organisation, user } = administratorOnly(locals);
		const form = await request.formData();
		const edits = readEdits(field(form, 'edits'));
		const fingerprint = field(form, 'fingerprint');
		if (!edits || !fingerprint) return fail(400, { unreadable: true });
		const db = database();
		const asked = { organisationId: organisation.id, edits, providers, keys: keySource() };

		// The review before the transaction, which names the providers whose
		// test calls come first, outside it.
		const now = await review(db, asked);
		if (now.fingerprint !== fingerprint) {
			const saved: SavedAfterTestCalls = { saved: false, because: 'changed', review: now };
			return { saved };
		}
		// A draft that breaks a rule is saved by no one, so it is tested by no one.
		const tested: Tested[] = [];
		if (now.errors.length === 0) {
			const entered = keysIn(edits);
			const keyOf = async (provider: string): Promise<CallKey> =>
				provider in entered
					? { ok: true, apiKey: entered[provider] }
					: lookUpKey(db, organisation.id, provider, keySource());
			const calls = await Promise.all(
				now.testCalls.map(async (settings) => ({ settings, key: await keyOf(settings.provider) }))
			);
			const called = await makeTestCalls(providers, calls);
			const failed = called.filter((c) => !c.ok);
			if (failed.length > 0) {
				const saved: SavedAfterTestCalls = {
					saved: false,
					because: 'test-calls',
					review: now,
					failed
				};
				return { saved };
			}
			for (const c of called) if (c.ok) tested.push(c);
		}

		const saved: SavedAfterTestCalls = await save(db, {
			...asked,
			madeBy: { by: 'user', id: user.id, name: user.name },
			at: new Date(systemClock.now()),
			fingerprint,
			tested
		});
		return { saved };
	},

	/**
	 * Adds a user, who awaits a password, and gives the link with which they
	 * choose one, since the tool sends no email.
	 */
	add: async ({ locals, request, url }) => {
		const { organisation } = administratorOnly(locals);
		const form = await request.formData();
		const values: NewUserValues = {
			name: field(form, 'name').trim(),
			email: field(form, 'email').trim(),
			role: field(form, 'role')
		};

		const errors: Partial<Record<keyof NewUserValues, string>> = {};
		if (!values.name) errors.name = m.add_user_error_name();
		if (!z.email().safeParse(values.email).success) errors.email = m.set_up_error_email();
		if (!roles.includes(values.role)) errors.role = m.add_user_error_role();
		if (Object.keys(errors).length > 0) return fail(400, { values, errors });

		const added = await addUser(database(), new Date(systemClock.now()), {
			organisationId: organisation.id,
			name: values.name,
			email: values.email,
			role: values.role as Role
		});
		if (added.status === 'email in use') {
			return fail(400, { values, errors: { email: m.set_up_error_email_in_use() } });
		}
		const given: GivenLink = {
			kind: 'added',
			name: values.name,
			address: passwordLinkAddress(added.token, url)
		};
		return { given };
	},

	/** Gives a user a new password link, which voids their earlier ones. */
	newLink: async ({ locals, request, url }) => {
		const { organisation } = administratorOnly(locals);
		const form = await request.formData();
		const link = await givePasswordLink(database(), new Date(systemClock.now()), {
			organisationId: organisation.id,
			userId: field(form, 'user')
		});
		if (!link) return fail(404, { userGone: true });
		const given: GivenLink = {
			kind: 'new',
			name: link.name,
			address: passwordLinkAddress(link.token, url)
		};
		return { given };
	},

	/**
	 * Gives a user another role, which takes effect at their next request. The
	 * organisation keeps at least one administrator, so the last can't be
	 * demoted. An administrator who demotes themselves goes to the Overview,
	 * since Settings is no longer theirs.
	 */
	role: async ({ locals, request }) => {
		const { organisation, user } = administratorOnly(locals);
		const form = await request.formData();
		const userId = field(form, 'user');
		const role = field(form, 'role');
		if (!roles.includes(role)) return fail(400, { roleUnknown: true });

		const changed = await changeRole(database(), {
			organisationId: organisation.id,
			userId,
			role: role as Role
		});
		if (changed.status === 'user gone') return fail(404, { userGone: true });
		if (changed.status === 'last administrator') return fail(409, { lastAdministrator: true });
		if (userId === user.id && role !== 'administrator') redirect(303, '/');
		return { changed: true };
	},

	/**
	 * Removes a user, after the page has asked. The organisation keeps at
	 * least one administrator, so the last can't be removed. An administrator
	 * who removes themselves is signed out.
	 */
	remove: async ({ locals, request }) => {
		const { organisation, user } = administratorOnly(locals);
		const userId = field(await request.formData(), 'user');

		const removed = await removeUser(database(), { organisationId: organisation.id, userId });
		if (removed.status === 'user gone') return fail(404, { userGone: true });
		if (removed.status === 'last administrator') return fail(409, { lastAdministrator: true });
		if (userId === user.id) {
			// Their session is gone with them; this clears its cookie too.
			await auth().api.signOut({ headers: request.headers });
			redirect(303, '/sign-in');
		}
		return { removed: true };
	}
};

/**
 * The address of a password link, on the installation's public address, or
 * else on the address that the page was asked for at.
 */
function passwordLinkAddress(token: string, url: URL): string {
	return linkAddress(publicAddress() ?? url.origin, '/set-password', token);
}
