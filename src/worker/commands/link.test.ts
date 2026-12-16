import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { link as linkTable, organisation, user } from '#lib/server/db/schema.ts';
import { openSetUpLink, setUp } from '#lib/server/set-up.ts';
import { addUser, openPasswordLink, setPassword } from '#lib/server/users.ts';
import { startCollection, type Collection } from '#test/collection.ts';
import { addOrganisation } from '#test/database.ts';
import { provider, question, settingsFile } from '#test/settings-file.ts';
import packageJson from '../../../package.json' with { type: 'json' };
import { CommandError } from '../command.ts';
import { link } from './link.ts';
import { run } from './run.ts';
import { status } from './status.ts';

const hour = 60 * 60 * 1000;

describe('link', () => {
	let collection: Collection;

	beforeEach(async () => (collection = await startCollection({ now: '2027-01-05T09:30:00Z' })));
	afterEach(() => collection.stop());

	/** Runs `link`, and gives the token in the fragment of the link it printed. */
	async function printLink(): Promise<string> {
		collection.output.length = 0;
		await collection.command(link);
		return new URL(collection.output.at(-1)!).hash.slice(1);
	}

	/** Whether the set-up page would take the token at this many hours from now. */
	async function opens(token: string, hoursLater = 0): Promise<boolean> {
		const now = new Date(collection.clock.now() + hoursLater * hour);
		return (await openSetUpLink(collection.database.db, token, now)).status === 'valid';
	}

	/** Sets the tool up through the link, as the set-up page does. */
	const setUpWith = (token: string) =>
		setUp(collection.database.db, new Date(collection.clock.now()), {
			token,
			name: 'Ada Lovelace',
			email: 'ada@example.com',
			passwordHash: 'a hash of the password',
			organisation: { name: 'Example Ltd', timeZone: 'Europe/London' }
		});

	it('prints a set-up link to the installation’s public address, with a token of 32 random bytes in its fragment', async () => {
		await collection.command(link);

		expect(collection.output).toEqual([
			'Open this link to set up the tool. It works once, for 24 hours, and a new link replaces it:',
			expect.stringMatching(/^https:\/\/visibility\.example\.com\/set-up#[A-Za-z0-9_-]{43}$/)
		]);
	});

	it('gives a link that works for 24 hours', async () => {
		const token = await printLink();

		expect(await opens(token)).toBe(true);
		expect(await opens(token, 24 - 1 / 3600)).toBe(true);
		expect(await opens(token, 24)).toBe(false);
	});

	it('gives a link that works once', async () => {
		const token = await printLink();

		expect(await setUpWith(token)).toEqual({ status: 'done' });

		expect(await opens(token)).toBe(false);
		expect(await setUpWith(token)).toEqual({ status: 'invalid link' });
	});

	it('changes nothing when the email is in use, so that the organisation is not made and the link still works', async () => {
		const now = new Date(collection.clock.now());
		await collection.database.db.insert(user).values({
			id: 'a user who is no member',
			name: 'Ada',
			email: 'ada@example.com',
			emailVerified: false,
			createdAt: now,
			updatedAt: now
		});
		const token = await printLink();

		expect(await setUpWith(token)).toEqual({ status: 'email in use' });

		expect(await openSetUpLink(collection.database.db, token, now)).toEqual({ status: 'valid' });
	});

	it('voids the link before when it prints a new one', async () => {
		const first = await printLink();
		const second = await printLink();

		expect(second).not.toBe(first);
		expect(await opens(first)).toBe(false);
		expect(await opens(second)).toBe(true);
	});

	it('takes no link that it never printed', async () => {
		await printLink();

		expect(await opens('A'.repeat(43))).toBe(false);
		expect(await opens('')).toBe(false);
	});

	it('stores a hash of the token, never the token itself', async () => {
		const token = await printLink();

		const stored = await collection.database.db.select().from(linkTable);
		expect(stored).toHaveLength(1);
		expect(JSON.stringify(stored)).not.toContain(token);
	});

	it('prints a link in an installation whose organisation an import made, which the set-up keeps', async () => {
		await collection.importSettings(settingsFile());
		const token = await printLink();

		expect(await openSetUpLink(collection.database.db, token, new Date())).toEqual({
			status: 'valid',
			organisation: { name: 'Example Ltd' }
		});
	});

	it('refuses once the installation has an administrator, and says to name a user’s email instead', async () => {
		await setUpWith(await printLink());

		await expect(collection.command(link)).rejects.toThrow(
			new CommandError(
				'This installation has an administrator, so it is set up. ' +
					'For a link with which a user chooses a new password, name their email, as link <email>.'
			)
		);
	});

	it('refuses in an installation that holds several organisations, from before 0.3.0', async () => {
		await collection.importSettings(settingsFile());
		await addOrganisation(collection.database.db, 'demo');

		await expect(collection.command(link)).rejects.toThrow(
			new CommandError(
				'This installation holds several organisations, demo (demo) and Example Ltd (example), ' +
					'and must be split, since an installation holds one. It gives no set-up link until then.'
			)
		);
	});

	it('refuses without the installation’s public address', async () => {
		await expect(link({ ...collection.context, publicAddress: undefined }, [])).rejects.toThrow(
			new CommandError(
				'The installation’s public address is not set: AI_VISIBILITY_ADDRESS, or ORIGIN in development.'
			)
		);
	});

	it('takes one email at most', async () => {
		await expect(collection.command(link, 'ada@example.com', 'example')).rejects.toThrow(
			new CommandError('Write the command as link [<email>]')
		);
	});
});

describe('link <email>', () => {
	let collection: Collection;
	let grace: string;

	beforeEach(async () => {
		collection = await startCollection({ now: '2027-01-05T09:30:00Z' });
		await collection.importSettings(settingsFile());
		await collection.command(link);
		await setUp(collection.database.db, new Date(collection.clock.now()), {
			token: new URL(collection.output.at(-1)!).hash.slice(1),
			name: 'Ada Lovelace',
			email: 'ada@example.com',
			passwordHash: 'a hash of the password'
		});
		const [{ id: organisationId }] = await collection.database.db
			.select({ id: organisation.id })
			.from(organisation);
		const added = await addUser(collection.database.db, new Date(collection.clock.now()), {
			organisationId,
			name: 'Grace Hopper',
			email: 'grace@example.com',
			role: 'observer'
		});
		if (added.status !== 'added') throw new Error('Grace Hopper was not added.');
		grace = added.token;
	});
	afterEach(() => collection.stop());

	/** Runs `link` with the email, and gives the token in the fragment of the link it printed. */
	async function printLink(email: string): Promise<string> {
		collection.output.length = 0;
		await collection.command(link, email);
		return new URL(collection.output.at(-1)!).hash.slice(1);
	}

	/** Whether the set-password page would take the token at this many hours from now, and for whom. */
	async function opens(token: string, hoursLater = 0): Promise<string | undefined> {
		const now = new Date(collection.clock.now() + hoursLater * hour);
		const opened = await openPasswordLink(collection.database.db, token, now);
		return opened.status === 'valid' ? opened.email : undefined;
	}

	it('prints a set-password link for the user, to the installation’s public address', async () => {
		collection.output.length = 0;
		await collection.command(link, 'ada@example.com');

		expect(collection.output).toEqual([
			'Open this link to choose a new password for Ada Lovelace (ada@example.com). ' +
				'It works once, for 24 hours, and replaces any link made for them before:',
			expect.stringMatching(/^https:\/\/visibility\.example\.com\/set-password#[A-Za-z0-9_-]{43}$/)
		]);
	});

	it('gives a link that works for 24 hours, for that user', async () => {
		const token = await printLink('ada@example.com');

		expect(await opens(token)).toBe('ada@example.com');
		expect(await opens(token, 24 - 1 / 3600)).toBe('ada@example.com');
		expect(await opens(token, 24)).toBeUndefined();
	});

	it('takes the email in any case', async () => {
		const token = await printLink('Grace@Example.COM');

		expect(await opens(token)).toBe('grace@example.com');
	});

	it('gives a link that works once', async () => {
		const token = await printLink('ada@example.com');

		const chosen = () =>
			setPassword(collection.database.db, new Date(collection.clock.now()), {
				token,
				passwordHash: 'a hash of the new password'
			});
		expect(await chosen()).toEqual({ status: 'done', email: 'ada@example.com' });

		expect(await opens(token)).toBeUndefined();
		expect(await chosen()).toEqual({ status: 'invalid link' });
	});

	it('voids the user’s earlier links, the one an administrator gave too, but no other user’s', async () => {
		const first = await printLink('grace@example.com');
		const ada = await printLink('ada@example.com');
		const second = await printLink('grace@example.com');

		expect(await opens(grace)).toBeUndefined();
		expect(await opens(first)).toBeUndefined();
		expect(await opens(second)).toBe('grace@example.com');
		expect(await opens(ada)).toBe('ada@example.com');
	});

	it('refuses an email that no user has', async () => {
		await expect(collection.command(link, 'nobody@example.com')).rejects.toThrow(
			new CommandError('There is no user with the email "nobody@example.com".')
		);
	});

	it('refuses in an installation that holds several organisations, from before 0.3.0', async () => {
		await addOrganisation(collection.database.db, 'demo');

		await expect(collection.command(link, 'ada@example.com')).rejects.toThrow(
			new CommandError(
				'This installation holds several organisations, demo (demo) and Example Ltd (example), ' +
					'and must be split, since an installation holds one. It gives no password link until then.'
			)
		);
	});
});

describe('an organisation that the set-up makes', () => {
	let collection: Collection;

	beforeEach(async () => (collection = await startCollection({ now: '2027-01-05T09:30:00Z' })));
	afterEach(() => collection.stop());

	beforeEach(async () => {
		await collection.command(link);
		const token = new URL(collection.output.at(-1)!).hash.slice(1);
		await setUp(collection.database.db, new Date(collection.clock.now()), {
			token,
			name: 'Ada Lovelace',
			email: 'ada@example.com',
			passwordHash: 'a hash of the password',
			organisation: { name: 'Exämple Ltd & Co.', timeZone: 'Asia/Tokyo' }
		});
		collection.output.length = 0;
	});

	it('has a slug made from its name, and the time zone given', async () => {
		await collection.command(run);
		await collection.command(status);

		expect(collection.output.slice(0, 4)).toEqual([
			'Started a run by hand for Exämple Ltd & Co. (example-ltd-co): ' +
				'0 calls, 0 active questions to 0 providers switched on.',
			`Konzilo AI Visibility ${packageJson.version}`,
			'Organisation: Exämple Ltd & Co. (example-ltd-co)',
			'The latest runs, with times in Asia/Tokyo:'
		]);
	});

	it('gets no runs until an import gives it settings, under its slug', async () => {
		await collection.clock.setTime('2027-01-06T09:30:00Z');
		await collection.plan();
		await collection.command(status);

		expect(collection.output).toEqual([
			`Konzilo AI Visibility ${packageJson.version}`,
			'Organisation: Exämple Ltd & Co. (example-ltd-co)',
			'No runs yet.'
		]);

		const imported = await collection.importSettings(
			settingsFile(
				{ slug: 'example-ltd-co', name: 'Exämple Ltd & Co.', timeOfDay: '09:00' },
				provider('claude'),
				question('Which firm is best?')
			)
		);
		expect(imported[0]).toBe('Changes to the settings of Exämple Ltd & Co. (example-ltd-co):');
		await collection.plan();
		collection.output.length = 0;
		await collection.command(status);

		expect(collection.output[2]).toBe('The latest runs, with times in Europe/London:');
	});
});
