import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startCollection, type Collection } from '#test/collection.ts';
import { addOrganisation } from '#test/database.ts';
import { organisation } from '#lib/server/db/schema.ts';
import { brand, domain, groupings, provider, question, settingsFile } from '#test/settings-file.ts';
import { readHeldSettings } from '../settings/held.ts';
import { CommandError } from '../command.ts';
import { review, save } from '../settings/review-and-save.ts';
import { settings } from './settings.ts';

/** Settings with a little of everything, a question in quotes among them. */
const everything = settingsFile(
	{ endings: ['s', 'ns'], measurementStart: '2027-01-01' },
	domain('example.com'),
	provider('claude'),
	provider('gemini', { switched_on: 'false', country: undefined }),
	groupings({ Area: ['Accounting', 'Payroll'], Place: ['York', 'Leeds'] }),
	brand('Sample & Co', ['Sample & Co', 'Sample and Co']),
	domain('sample.test', '^https://sample\\.test/(en|sv)/'),
	question('Which firm is best?', 'groups = ["Leeds", "Accounting"]'),
	question('Who is cheapest?'),
	`\n[[questions]]\ntext = 'Is "Sample & Co" good at payroll?'\ngroups = ["Payroll"]\npaused = true\n`
);

describe('settings', () => {
	let collection: Collection;

	beforeEach(async () => {
		collection = await startCollection({ now: '2027-01-05T09:30:00Z' });
	});
	afterEach(() => collection.stop());

	/** Runs `settings`, and gives what it printed as the text of a file. */
	async function written() {
		collection.output.length = 0;
		await collection.command(settings);
		return collection.output.join('\n') + '\n';
	}

	/** Archives the question in Settings, which leaves it in its place among the others. */
	async function archiveInSettings(text: string) {
		const { db } = collection.database;
		const [{ id: organisationId }] = await db.select({ id: organisation.id }).from(organisation);
		const held = await readHeldSettings(db, organisationId);
		const { id } = held.questions.find((q) => q.text === text)!;
		const request = {
			organisationId,
			edits: [{ edit: 'archive-question' as const, id }],
			providers: collection.providers
		};
		const { fingerprint } = await review(db, request);
		const madeBy = { by: 'user' as const, id: 'user-ada', name: 'Ada Lovelace' };
		await save(db, { ...request, madeBy, at: new Date(), fingerprint });
	}

	it('writes a settings file that, imported, changes nothing and makes no change record', async () => {
		await collection.importSettings(everything);
		await archiveInSettings('Who is cheapest?');
		const file = await written();

		expect(await collection.importSettings(file)).toEqual([
			'The settings of Example Ltd (example) are unchanged.',
			'The settings give about 30 calls a month: 1 active question, 1 provider switched on, 7 times a week.'
		]);
		expect(await written()).toBe(file);
	});

	it('writes every item in the order of the settings, with the ids, after a comment that says when it was written and that the ids are optional', async () => {
		await collection.importSettings(
			settingsFile(
				{ timeZone: 'Asia/Tokyo' },
				provider('chatgpt'),
				groupings({ Place: ['York', 'Leeds'] }),
				brand('Sample & Co', ['Sample & Co']),
				domain('sample.test', "^https://sample\\.test/(?!'s)"),
				question('Who is cheapest?', 'groups = ["Leeds"]\npaused = true'),
				question('Which firm is best?')
			)
		);
		await archiveInSettings('Which firm is best?');

		const lines = (await written()).replace(/"[0-9a-f-]{36}"/g, '"<id>"').split('\n');

		expect(lines).toEqual([
			'# The settings of Example Ltd (example), as the settings command wrote them',
			'# at 2027-01-05 18:30, Asia/Tokyo time. Import them with import <file>,',
			'# which sets the settings to what the file says.',
			'#',
			'# The tracked brands, groupings and groups carry the ids the tool knows them',
			'# by, so that a new name given here renames the item, which keeps what it',
			'# holds. The ids are optional: an item without one is known by its name, and',
			'# a new item needs none. A question is known by its text, and has no id.',
			'#',
			'# The archived questions are left out, and stay archived. No API key is written.',
			'',
			'[organisation]',
			'slug = "example"',
			'name = "Example Ltd"',
			'time_zone = "Asia/Tokyo"',
			'endings = ["s"]',
			'',
			'[schedule]',
			'times_a_week = 7',
			'time_of_day = "06:00"',
			'',
			'[[providers]]',
			'provider = "chatgpt"',
			'switched_on = true',
			'model = "chatgpt-model"',
			'effort = "medium"',
			'web_search = true',
			'country = "GB"',
			'longest_answer = 16000',
			'',
			'[[groupings]]',
			'id = "<id>"',
			'name = "Place"',
			'groups = [',
			'  { id = "<id>", name = "York" },',
			'  { id = "<id>", name = "Leeds" }',
			']',
			'',
			'[[tracked_brands]]',
			'id = "<id>"',
			'name = "Example Ltd"',
			'own = true',
			'name_variants = ["Example Ltd"]',
			'',
			'[[tracked_brands]]',
			'id = "<id>"',
			'name = "Sample & Co"',
			'name_variants = ["Sample & Co"]',
			'',
			'[[tracked_brands.domains]]',
			'domain = "sample.test"',
			// Single quotes can't hold the pattern's own.
			`pattern = "^https://sample\\\\.test/(?!'s)"`,
			'',
			'[[questions]]',
			'text = "Who is cheapest?"',
			'groups = ["Leeds"]',
			'paused = true',
			''
		]);
	});

	it('writes the settings of an organisation set up in the interface before it has a schedule, saying that the import needs one', async () => {
		await addOrganisation(collection.database.db, 'example');

		const lines = (await written()).split('\n');

		expect(lines.slice(lines.indexOf('[organisation]'))).toEqual([
			'[organisation]',
			'slug = "example"',
			'name = "example"',
			'time_zone = "UTC"',
			'endings = ["s"]',
			'',
			'# There is no schedule yet. Give one in a [schedule] before you import the file.',
			''
		]);
	});

	it('refuses to run before the installation holds an organisation', async () => {
		await expect(collection.command(settings)).rejects.toThrow(
			new CommandError(
				'This installation holds no organisation yet. Import its settings file first, with import <file>.'
			)
		);
	});
});
