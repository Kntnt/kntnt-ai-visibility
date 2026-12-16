import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startCollection, type Collection } from '#test/collection.ts';
import { addOrganisation } from '#test/database.ts';
import { answer } from '#test/fake-provider.ts';
import { organisation } from '#lib/server/db/schema.ts';
import { brand, domain, groupings, provider, question, settingsFile } from '#test/settings-file.ts';
import type { Edit } from '#lib/settings/edits.ts';
import { readHeldSettings } from '../settings/held.ts';
import { CommandError } from '../command.ts';
import { review, save } from '../settings/review-and-save.ts';
import { metrics } from './metrics.ts';
import { run } from './run.ts';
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

	it('writes each tracked brand’s domains in the order of the settings, not by name', async () => {
		await collection.importSettings(
			settingsFile({}, domain('example.org'), domain('example.com'), domain('example.co.uk'))
		);

		const domains = (await written()).split('\n').filter((line) => line.startsWith('domain = '));

		expect(domains).toEqual([
			'domain = "example.org"',
			'domain = "example.com"',
			'domain = "example.co.uk"'
		]);
	});

	it('writes a file in which a new name for a tracked brand, a grouping or a group makes one rename each, which keeps its hits and its questions', async () => {
		await collection.importSettings(
			settingsFile(
				{},
				provider('claude'),
				groupings({ Area: ['Accounting', 'Payroll'] }),
				brand('Sample & Co', ['Sample & Co']),
				question('Which firm is best?', 'groups = ["Accounting"]'),
				question('Who runs payroll?', 'groups = ["Payroll"]')
			)
		);
		const { claude } = collection.providers;
		claude.gives('Which firm is best?', answer({ text: 'Sample & Co, or Example Ltd.' }));
		claude.gives('Who runs payroll?', answer({ text: 'Sample & Co.' }));
		await collection.command(run);
		await collection.work();
		const file = await written();

		const printed = await collection.importSettings(
			file
				.replace('name = "Sample & Co"', 'name = "Sample and Co"')
				.replace('name = "Area"', 'name = "Field"')
				.replaceAll('"Accounting"', '"Bookkeeping"')
		);

		expect(printed).toEqual([
			'Changes to the settings of Example Ltd (example):',
			'  Grouping renamed from Area to Field.',
			'  Group in Field renamed from Accounting to Bookkeeping.',
			'  Tracked brand renamed from Sample & Co to Sample and Co.',
			'The changes are applied.',
			'The settings give about 61 calls a month: 2 active questions, 1 provider switched on, 7 times a week.'
		]);
		collection.output.length = 0;
		await collection.command(metrics, '--day', '2027-01-05', '--group', 'Bookkeeping');
		expect(collection.output).toContain('Groups: Bookkeeping');
		expect(collection.output).toContain('Basis: 1 answer');
		expect(collection.output).toContain('  Sample and Co: 100.0% (20.7–100.0%) of 1 answer');
	});

	describe('refuses to write a file that import would refuse, naming what the settings lack, and prints nothing', () => {
		/** Saves the edits in Settings, to the organisation that `link` set up. */
		async function saveInSettings(edits: Edit[]) {
			const { db } = collection.database;
			const organisationId = await addOrganisation(db, 'example');
			const request = { organisationId, edits, providers: collection.providers };
			const { fingerprint } = await review(db, request);
			const madeBy = { by: 'user' as const, id: 'user-ada', name: 'Ada Lovelace' };
			expect(await save(db, { ...request, madeBy, at: new Date(), fingerprint })).toMatchObject({
				saved: true
			});
		}

		it('with no schedule and no own brand', async () => {
			await saveInSettings([]);

			await expect(collection.command(settings)).rejects.toThrow(
				new CommandError(
					'The settings have no schedule and no own brand yet: save them in Settings first.'
				)
			);
			expect(collection.output).toEqual([]);
		});

		it('with no schedule', async () => {
			await saveInSettings([
				{
					edit: 'add-tracked-brand',
					id: randomUUID(),
					name: 'Example Ltd',
					nameVariants: ['Example Ltd']
				}
			]);

			await expect(collection.command(settings)).rejects.toThrow(
				new CommandError('The settings have no schedule yet: save one in Settings first.')
			);
			expect(collection.output).toEqual([]);
		});

		it('with no own brand', async () => {
			await saveInSettings([{ edit: 'schedule', set: { timesAWeek: 2, timeOfDay: '06:00' } }]);

			await expect(collection.command(settings)).rejects.toThrow(
				new CommandError('The settings have no own brand yet: add one in Settings first.')
			);
			expect(collection.output).toEqual([]);
		});
	});

	it('refuses to run before the installation holds an organisation', async () => {
		await expect(collection.command(settings)).rejects.toThrow(
			new CommandError(
				'This installation holds no organisation yet. Import its settings file first, with import <file>, ' +
					'or set the installation up with link, which can create the organisation too.'
			)
		);
	});
});
