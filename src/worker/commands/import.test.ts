import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PgBoss } from 'pg-boss';
import { afterEach, beforeEach, describe, expect, inject, it } from 'vitest';
import { addOrganisation, createTestDatabase, type TestDatabase } from '#test/database.ts';
import { FakeProvider } from '#test/fake-provider.ts';
import {
	brand,
	domain,
	grouping,
	groupings,
	organisationSettings,
	provider,
	question,
	scheduleSettings
} from '#test/settings-file.ts';
import { count, eq, sql } from 'drizzle-orm';
import { changeForCommands } from '#lib/change-records.ts';
import { recordedChange, recordedChangeColumns } from '#lib/server/change-records.ts';
import { changeRecord, organisation as organisationTable } from '#lib/server/db/schema.ts';
import { createLog } from '#lib/server/log.ts';
import { attemptTimeout } from '../calls.ts';
import { CommandError, type Context } from '../command.ts';
import { proposedPattern } from '../settings/file.ts';
import { readHeldSettings } from '../settings/held.ts';
import { readSettings } from '../settings/store.ts';
import { importSettings } from './import.ts';

// Building blocks of a settings file. Each test puts together the parts it needs.
const organisation = organisationSettings();
const schedule = scheduleSettings({ timesAWeek: 2 });
const ownBrand = brand('Example Ltd', ['Example Ltd', 'Example'], { own: true });

describe('import', () => {
	let database: TestDatabase;
	let folder: string;
	let output: string[];
	let context: Context;

	beforeEach(async () => {
		database = await createTestDatabase(inject('postgresUrl'));
		folder = await mkdtemp(join(tmpdir(), 'settings-'));
		output = [];
		context = {
			db: database.db,
			// The import sends no jobs, so the job queue is never started.
			boss: new PgBoss(database.url),
			print: (line) => output.push(line),
			// The import writes no file.
			write: () => Promise.resolve(),
			toTerminal: false,
			clock: { now: () => Date.parse('2027-01-05T09:30:00Z') },
			providers: {
				claude: new FakeProvider(),
				chatgpt: new FakeProvider(),
				gemini: new FakeProvider()
			},
			keys: { env: {}, secret: undefined },
			attemptTimeout,
			allowPrivateDestinations: true,
			log: createLog({ write: () => {} })
		};
	});
	afterEach(async () => {
		await database.drop();
		await rm(folder, { recursive: true });
	});

	/** Writes the parts as a settings file and imports it. */
	async function importFile(...parts: string[]) {
		await importFileNamed('settings.toml', ...parts);
	}

	/** Writes the parts as a settings file with the name, and imports it. */
	async function importFileNamed(name: string, ...parts: string[]) {
		const file = join(folder, name);
		await writeFile(file, parts.join('\n'));
		await importSettings(context, [file]);
	}

	it('creates the organisation with the settings in the file', async () => {
		await importFile(organisation, schedule, ownBrand);

		expect(await readSettings(database.db, 'example')).toEqual({
			organisation: {
				slug: 'example',
				name: 'Example Ltd',
				timeZone: 'Europe/London',
				endings: ['s'],
				measurementStart: null
			},
			schedule: { timesAWeek: 2, timeOfDay: '06:00' },
			providers: [],
			groupings: [],
			trackedBrands: [
				{ name: 'Example Ltd', own: true, nameVariants: ['Example', 'Example Ltd'], domains: [] }
			],
			questions: []
		});
	});

	describe('takes the endings of the organisation', () => {
		const endings = async () => (await readSettings(database.db, 'example'))?.organisation.endings;

		it('as a list of letters', async () => {
			await importFile(organisationSettings({ endings: ['s', 'ns', 'ö'] }), schedule, ownBrand);
			expect(await endings()).toEqual(['ns', 's', 'ö']);
		});

		it('as none', async () => {
			await importFile(organisationSettings({ endings: [] }), schedule, ownBrand);
			expect(await endings()).toEqual([]);
		});

		it('as the genitive s when the file gives none', async () => {
			await importFile(organisation, schedule, ownBrand);
			expect(await endings()).toEqual(['s']);
		});

		it('and refuses an ending of anything but letters', async () => {
			const broken = importFile(
				// The last is a combining acute accent with no letter to go on.
				organisationSettings({ endings: ['s', "'s", '', 'n2', 'e\u0301', '\u0301'] }),
				schedule,
				ownBrand
			);

			await expect(broken).rejects.toThrow(
				new CommandError(
					[
						'The settings file has 4 errors, and nothing was changed:',
						'  organisation.endings[2]: Give letters only, such as "s".',
						'  organisation.endings[3]: Give letters only, such as "s".',
						'  organisation.endings[4]: Give letters only, such as "s".',
						'  organisation.endings[6]: Give letters only, such as "s".'
					].join('\n')
				)
			);
		});

		it('and refuses an ending given more than once, in any case or Unicode form', async () => {
			const broken = importFile(
				organisationSettings({ endings: ['s', 'S', 'é', 'e\u0301', 'n'] }),
				schedule,
				ownBrand
			);

			await expect(broken).rejects.toThrow(
				new CommandError(
					[
						'The settings file has 2 errors, and nothing was changed:',
						'  organisation.endings: The ending "s" is given more than once.',
						'  organisation.endings: The ending "é" is given more than once.'
					].join('\n')
				)
			);
		});

		it('and refuses endings that are not a list of strings', async () => {
			await expect(importFile(organisation + 'endings = "s"', schedule, ownBrand)).rejects.toThrow(
				'  organisation.endings: Expected a list.'
			);
			await expect(importFile(organisation + 'endings = [1]', schedule, ownBrand)).rejects.toThrow(
				'  organisation.endings[1]: Expected a string in quotes.'
			);
		});

		it('and prints a change to them', async () => {
			await importFile(organisation, schedule, ownBrand);
			output = [];

			await importFile(organisationSettings({ endings: ['s', 'es'] }), schedule, ownBrand);

			expect(output.slice(0, -1)).toEqual([
				'Changes to the settings of Example Ltd (example):',
				'  Endings changed from "s" to "es" and "s".',
				'The changes are applied.',
				'The hits of 0 answers are worked out again. The answers with a hit, before and after:',
				'  Mentioning Example Ltd: 0 before, 0 after.',
				'  Citing Example Ltd: 0 before, 0 after.'
			]);
		});

		it('and sees no change in the same endings in another order, or in the genitive s left out', async () => {
			await importFile(organisationSettings({ endings: ['s', 'n'] }), schedule, ownBrand);
			await importFile(organisationSettings({ endings: ['n', 's'] }), schedule, ownBrand);
			await importFile(organisationSettings({ endings: ['s'] }), schedule, ownBrand);
			output = [];

			await importFile(organisation, schedule, ownBrand);

			expect(output[0]).toBe('The settings of Example Ltd (example) are unchanged.');
			expect((await changeRecords()).filter((r) => r.kind === 'endings')).toHaveLength(2);
		});
	});

	describe('takes the measurement start of the organisation', () => {
		const measurementStart = async () =>
			(await readSettings(database.db, 'example'))?.organisation.measurementStart;

		it('as a day', async () => {
			await importFile(
				organisationSettings({ measurementStart: '2027-01-01' }),
				schedule,
				ownBrand
			);
			expect(await measurementStart()).toBe('2027-01-01');
		});

		it('as none when the file gives none', async () => {
			await importFile(organisation, schedule, ownBrand);
			expect(await measurementStart()).toBeNull();
		});

		it('and prints setting, moving and removing it', async () => {
			const printed = async (measurementStart?: string) => {
				output = [];
				await importFile(organisationSettings({ measurementStart }), schedule, ownBrand);
				return output.slice(1, -2);
			};
			await importFile(organisation, schedule, ownBrand);

			expect(await printed('2027-01-01')).toEqual(['  Measurement start set: 2027-01-01.']);
			expect(await printed('2027-02-01')).toEqual([
				'  Measurement start moved from 2027-01-01 to 2027-02-01.'
			]);
			expect(await printed()).toEqual(['  Measurement start removed: 2027-02-01.']);
			expect(await printed()).toEqual([]);
		});

		it.each([
			['"2027-02-30"', 'Give a date as YYYY-MM-DD, such as "2027-01-01".'],
			['"2027-1-1"', 'Give a date as YYYY-MM-DD, such as "2027-01-01".'],
			['"1 January 2027"', 'Give a date as YYYY-MM-DD, such as "2027-01-01".'],
			['2027-01-01', 'Expected a string in quotes.']
		])('and refuses %s, which is no date as YYYY-MM-DD in quotes', async (value, message) => {
			const broken = importFile(organisation + `measurement_start = ${value}`, schedule, ownBrand);

			await expect(broken).rejects.toThrow(
				new CommandError(
					[
						'The settings file has an error, and nothing was changed:',
						`  organisation.measurement_start: ${message}`
					].join('\n')
				)
			);
		});
	});

	describe('refuses a file with errors', () => {
		it('with every error and where it is', async () => {
			const broken = importFile(
				`
				[organisation]
				slug = "example"
				name = "Example Ltd"
				time_zone = "Europe/Gothenburg"

				[schedule]
				times_a_week = 8
				time_of_day = "06:00"

				[[groupings]]
				name = "Area"
				groups = ["Accounting", "Payroll"]

				[[tracked_brands]]
				name = "Example Ltd"
				name_variants = ["Example Ltd"]

				[[tracked_brands.domains]]
				domain = "example.com"
				pattern = "^https://(www\\\\.example\\\\.com"

				[[questions]]
				text = "Which firm does payroll for small businesses?"
				groups = ["Accounting", "Payroll"]

				[[questions]]
				text = "Which firm does the books for a bakery?"
				groups = ["Bookkeeping"]
				`
			);

			await expect(broken).rejects.toThrow(
				new CommandError(
					[
						'The settings file has 6 errors, and nothing was changed:',
						'  organisation.time_zone: There is no such time zone. Give one such as "Europe/London".',
						'  schedule.times_a_week: Must be at most 7.',
						'  tracked_brands: There is no own brand. Mark one with own = true.',
						'  tracked_brands[1].domains[1].pattern: The pattern does not compile: Invalid regular expression: /^https://(www\\.example\\.com/u: Unterminated group.',
						'  questions[1].groups: The question is in two groups of the grouping "Area": "Accounting" and "Payroll".',
						'  questions[2].groups: The group "Bookkeeping" is not declared in any grouping.'
					].join('\n')
				)
			);
		});

		it('with more than one own brand', async () => {
			const competitorAsOwn = `
				[[tracked_brands]]
				name = "Sample & Co"
				own = true
				name_variants = ["Sample & Co"]
			`;

			await expect(importFile(organisation, schedule, ownBrand, competitorAsOwn)).rejects.toThrow(
				'  tracked_brands: There is more than one own brand: "Example Ltd" and "Sample & Co". Mark only one with own = true.'
			);
		});

		it('and changes nothing', async () => {
			await importFile(organisation, schedule, ownBrand, question('Which firm is best?'));
			const before = await readSettings(database.db, 'example');
			const records = await changeRecords();

			const broken = importFile(
				organisation,
				schedule.replace('times_a_week = 2', 'times_a_week = 0'),
				ownBrand,
				question('Which firm is cheapest?')
			);

			await expect(broken).rejects.toThrow('  schedule.times_a_week: Must be at least 1.');
			expect(await readSettings(database.db, 'example')).toEqual(before);
			expect(await changeRecords()).toEqual(records);
		});

		it('that is not TOML, saying where', async () => {
			await expect(importFile(organisation, 'times_a_week = 2 times')).rejects.toThrow(
				/^The settings file has an error, and nothing was changed:\n {2}Invalid TOML document: .*\n\n.*7: {2}times_a_week = 2 times\n/
			);
		});

		it('with keys it does not know, or missing', async () => {
			const misspelt = `
				[organization]
				slug = "example"

				[schedule]
				times_a_week = 2
				time = "06:00"
			`;

			await expect(importFile(misspelt, ownBrand)).rejects.toThrow(
				new CommandError(
					[
						'The settings file has 4 errors, and nothing was changed:',
						'  The file: Unknown key "organization".',
						'  organisation: Missing.',
						'  schedule.time_of_day: Missing.',
						'  schedule: Unknown key "time".'
					].join('\n')
				)
			);
		});

		it('with the keys of 0.2.0, each named with its new key, and imports none of it', async () => {
			const keysOf020 = `
				[[providers]]
				provider = "claude"
				switched_on = true
				model = "claude-model"
				effort = "medium"
				web_search = true
				location = "GB"
				longest_answer = 16000

				[[providers]]
				provider = "gemini"
				switched_on = true
				model = "gemini-model"
				effort = "medium"
				web_search = true
				longest_answer = 16000

				[[tracked_companies]]
				name = "Example Ltd"
				own = true
				name_variants = ["Example Ltd"]

				[[tracked_companies.domains]]
				domain = "example.com"
			`;

			await expect(importFile(organisation, schedule, keysOf020)).rejects.toThrow(
				new CommandError(
					[
						'The settings file has 2 errors, and nothing was changed:',
						'  providers[1].location: The key is now called "country". Rename it.',
						'  tracked_companies: The key is now called "tracked_brands". Rename it.'
					].join('\n')
				)
			);
			expect(await readSettings(database.db, 'example')).toBeUndefined();
		});

		it('with a provider the tool does not know, or settings the provider does not take', async () => {
			context.providers = {
				claude: new FakeProvider({
					checkSettings: ({ effort }) =>
						effort === 'medium'
							? []
							: [{ problem: 'effort-not-taken', provider: 'Claude', efforts: ['medium'], effort }]
				})
			};

			const providers = `
				[[providers]]
				provider = "claude"
				switched_on = true
				model = "claude-model"
				effort = "huge"
				web_search = true
				longest_answer = 16000

				[[providers]]
				provider = "eliza"
				switched_on = true
				model = "eliza-1"
				effort = "medium"
				web_search = false
				longest_answer = 16000
			`;

			await expect(importFile(organisation, schedule, providers, ownBrand)).rejects.toThrow(
				new CommandError(
					[
						'The settings file has 2 errors, and nothing was changed:',
						'  providers[1]: Claude takes the efforts medium, not "huge".',
						'  providers[2].provider: There is no provider "eliza". The providers are: claude.'
					].join('\n')
				)
			);
		});
	});

	describe('knows a question by its text', () => {
		const questions = async () =>
			(await readSettings(database.db, 'example'))?.questions.map((q) => [q.text, q.status]);

		it('with spaces at either end ignored', async () => {
			await importFile(organisation, schedule, ownBrand, question('Which firm is best?'));
			output = [];

			await importFile(organisation, schedule, ownBrand, question('  Which firm is best? '));

			expect(await questions()).toEqual([['Which firm is best?', 'active']]);
			expect(output[0]).toBe('The settings of Example Ltd (example) are unchanged.');
		});

		it('so that one left out of the file is archived, and the import says so', async () => {
			await importFile(
				organisation,
				schedule,
				ownBrand,
				question('Which firm is best?'),
				question('Which firm is cheapest?')
			);
			output = [];

			await importFile(organisation, schedule, ownBrand, question('Which firm is best?'));

			expect(await questions()).toEqual([
				['Which firm is best?', 'active'],
				['Which firm is cheapest?', 'archived']
			]);
			expect(output.slice(0, -1)).toEqual([
				'Changes to the settings of Example Ltd (example):',
				'  Question archived: "Which firm is cheapest?"',
				'The changes are applied.'
			]);
		});

		it('so that rewording one makes a new question, and archives but keeps the old', async () => {
			await importFile(organisation, schedule, ownBrand, question('Which firm is best?'));

			await importFile(organisation, schedule, ownBrand, question('Which firm is the best?'));

			expect(await questions()).toEqual([
				['Which firm is the best?', 'active'],
				['Which firm is best?', 'archived']
			]);
		});

		it('so that an archived question that comes back word for word is the same again', async () => {
			await importFile(organisation, schedule, ownBrand, question('Which firm is best?'));
			await importFile(organisation, schedule, ownBrand);

			await importFile(organisation, schedule, ownBrand, question('Which firm is best?'));

			expect(await questions()).toEqual([['Which firm is best?', 'active']]);
			expect((await changeRecords()).map((r) => r.description)).toContain(
				'Question brought back: "Which firm is best?"'
			);
		});

		it('and refuses one with an id', async () => {
			const withId = `\n[[questions]]\nid = "${randomUUID()}"\ntext = "Which firm is best?"\n`;

			await expect(importFile(organisation, schedule, ownBrand, withId)).rejects.toThrow(
				new CommandError(
					'The settings file has an error, and nothing was changed:\n  questions[1]: Unknown key "id".'
				)
			);
		});
	});

	describe('knows a tracked brand, grouping or group by the id the file gives it', () => {
		/** The settings that the tests change, without ids. */
		const first = [
			organisation,
			schedule,
			grouping('Area', ['Accounting', 'Payroll']),
			grouping('Place', ['Leeds']),
			ownBrand,
			brand('Sample & Co', ['Sample & Co']),
			question('Which firm is best?', 'groups = ["Accounting", "Leeds"]')
		];

		/** The ids of the settings' items, by the name of each. */
		async function ids() {
			const [org] = await database.db.select().from(organisationTable);
			const held = await readHeldSettings(database.db, org.id);
			return Object.fromEntries([
				...held.groupings.flatMap((g) => [[g.name, g.id], ...g.groups.map((x) => [x.name, x.id])]),
				...held.trackedBrands.map((b) => [b.name, b.id]),
				...held.questions.map((q) => [q.text, q.id])
			]) as Record<string, string>;
		}

		it('so that a new name makes a rename, with one change record, and a name with no id is known as before', async () => {
			await importFile(...first);
			const id = await ids();
			output = [];

			await importFile(
				organisation,
				schedule,
				grouping('Field', [{ id: id.Accounting, name: 'Bookkeeping' }, 'Payroll'], { id: id.Area }),
				grouping('Place', [{ id: id.Leeds, name: 'Leeds City' }]),
				ownBrand,
				brand('Sample and Co', ['Sample & Co'], { id: id['Sample & Co'] }),
				question('Which firm is best?', 'groups = ["Bookkeeping", "Leeds City"]')
			);

			expect(output.slice(0, -1)).toEqual([
				'Changes to the settings of Example Ltd (example):',
				'  Grouping renamed from Area to Field.',
				'  Group in Field renamed from Accounting to Bookkeeping.',
				'  Group in Place renamed from Leeds to Leeds City.',
				'  Tracked brand renamed from Sample & Co to Sample and Co.',
				'The changes are applied.'
			]);
			// The same items, under their new names.
			const { Area, Accounting, Leeds, 'Sample & Co': sample, ...others } = id;
			expect(await ids()).toEqual({
				...others,
				Field: Area,
				Bookkeeping: Accounting,
				'Leeds City': Leeds,
				'Sample and Co': sample
			});
		});

		it('so that the name of an item that the file gives another name, by its id, is a new item', async () => {
			await importFile(...first);
			const id = await ids();
			output = [];

			await importFile(
				organisation,
				schedule,
				grouping('Area', ['Accounting', 'Payroll']),
				grouping('Place', [{ id: id.Leeds, name: 'Leeds City' }, 'Leeds']),
				ownBrand,
				brand('Sample Holdings', ['Sample & Co'], { id: id['Sample & Co'] }),
				brand('Sample & Co', ['Sample & Co']),
				question('Which firm is best?', 'groups = ["Accounting", "Leeds City"]')
			);

			expect(output.slice(0, -1)).toEqual([
				'Changes to the settings of Example Ltd (example):',
				'  Group added to Place: Leeds.',
				'  Group in Place renamed from Leeds to Leeds City.',
				'  Tracked brand added: Sample & Co, with the name variants "Sample & Co".',
				'  Tracked brand renamed from Sample & Co to Sample Holdings.',
				'The changes are applied.',
				'The hits of 0 answers are worked out again. The answers with a hit, before and after:',
				'  Mentioning Example Ltd: 0 before, 0 after.',
				'  Citing Example Ltd: 0 before, 0 after.',
				'  Mentioning Sample Holdings: 0 before, 0 after.',
				'  Citing Sample Holdings: 0 before, 0 after.',
				'  Mentioning Sample & Co: – before, 0 after.',
				'  Citing Sample & Co: – before, 0 after.'
			]);
		});

		it('and refuses an id the installation does not know, naming it, and changes nothing', async () => {
			await importFile(...first);
			const before = await readSettings(database.db, 'example');
			const records = await changeRecords();
			const [unknown1, unknown2, unknown3] = [randomUUID(), randomUUID(), randomUUID()];

			const broken = importFile(
				organisation,
				schedule,
				grouping('Area', ['Accounting', 'Payroll'], { id: unknown1 }),
				grouping('Place', [{ id: unknown2, name: 'Leeds' }]),
				ownBrand,
				brand('Sample & Co', ['Sample & Co'], { id: unknown3 }),
				question('Which firm is best?')
			);

			await expect(broken).rejects.toThrow(
				new CommandError(
					[
						'The settings file has 3 errors, and nothing was changed:',
						`  groupings[1].id: There is no grouping with the id "${unknown1}" in this installation. Leave the id out to know the grouping by its name.`,
						`  groupings[2].groups[1].id: There is no group with the id "${unknown2}" in this installation. Leave the id out to know the group by its name.`,
						`  tracked_brands[2].id: There is no tracked brand with the id "${unknown3}" in this installation. Leave the id out to know the tracked brand by its name.`
					].join('\n')
				)
			);
			expect(await readSettings(database.db, 'example')).toEqual(before);
			expect(await changeRecords()).toEqual(records);
		});

		it('and refuses an id of another kind of item, or of a group of another grouping, and changes nothing', async () => {
			await importFile(...first);
			const id = await ids();
			const before = await readSettings(database.db, 'example');

			const broken = importFile(
				organisation,
				schedule,
				grouping('Area', [
					{ id: id.Leeds, name: 'Accounting' },
					{ id: id['Which firm is best?'], name: 'Payroll' }
				]),
				// The ids of the groups of a grouping whose own id is wrong go unchecked.
				grouping('Place', [{ id: id.Accounting, name: 'Leeds' }], { id: id['Sample & Co'] }),
				ownBrand,
				brand('Sample & Co', ['Sample & Co'], { id: id.Area }),
				question('Which firm is best?')
			);

			await expect(broken).rejects.toThrow(
				new CommandError(
					[
						'The settings file has 4 errors, and nothing was changed:',
						`  groupings[1].groups[1].id: The id "${id.Leeds}" is that of a group of the grouping "Place". A group can't move to another grouping.`,
						`  groupings[1].groups[2].id: The id "${id['Which firm is best?']}" is that of a question, not of a group.`,
						`  groupings[2].id: The id "${id['Sample & Co']}" is that of a tracked brand, not of a grouping.`,
						`  tracked_brands[2].id: The id "${id.Area}" is that of a grouping, not of a tracked brand.`
					].join('\n')
				)
			);
			expect(await readSettings(database.db, 'example')).toEqual(before);
		});

		it('and refuses any id in a first import, and creates no organisation', async () => {
			const unknown = randomUUID();

			const broken = importFile(
				organisation,
				schedule,
				brand('Example Ltd', ['Example Ltd'], { own: true, id: unknown })
			);

			await expect(broken).rejects.toThrow(
				`  tracked_brands[1].id: There is no tracked brand with the id "${unknown}" in this installation.`
			);
			expect(await database.db.select().from(organisationTable)).toEqual([]);
		});

		it('and refuses an id given more than once', async () => {
			const twice = randomUUID();

			const broken = importFile(
				organisation,
				schedule,
				grouping('Area', [{ id: twice, name: 'Accounting' }], { id: twice }),
				ownBrand,
				brand('Sample & Co', ['Sample & Co'], { id: twice })
			);

			await expect(broken).rejects.toThrow(
				new CommandError(
					[
						'The settings file has 2 errors, and nothing was changed:',
						`  groupings[1].groups[1].id: The id "${twice}" is given more than once.`,
						`  tracked_brands[2].id: The id "${twice}" is given more than once.`
					].join('\n')
				)
			);
		});

		it('and refuses a group that is neither a name nor a table of its id and name', async () => {
			const broken = importFile(
				organisation,
				schedule,
				`\n[[groupings]]\nname = "Area"\ngroups = ["Accounting", 7, { name = "Tax", id = "" }, { name = "Payroll", ids = "x" }]\n`,
				ownBrand
			);

			await expect(broken).rejects.toThrow(
				new CommandError(
					[
						'The settings file has 3 errors, and nothing was changed:',
						'  groupings[1].groups[2]: Give the group\'s name in quotes, such as "Leeds", or a table with its id and name, such as { id = "…", name = "Leeds" }.',
						'  groupings[1].groups[3].id: Must not be empty.',
						'  groupings[1].groups[4]: Unknown key "ids".'
					].join('\n')
				)
			);
		});
	});

	describe('writes a dated change record', () => {
		const later = Date.parse('2027-02-01T08:00:00Z');

		/** Imports one file and then another, later, and returns the change records of the second. */
		async function recordsOfChange(first: string[], second: string[]) {
			await importFile(...first);
			context.clock = { now: () => later };
			await importFile(...second);
			const records = await changeRecords();
			expect(records.every((r) => r.recordedAt <= new Date(later))).toBe(true);
			return records
				.filter((r) => r.recordedAt.getTime() === later)
				.map((r) => `${r.kind}: ${r.description}`);
		}

		it('as data, with what changed, the item it changed and its values before and after, made by the import', async () => {
			const before = [organisation, schedule, provider('claude'), ownBrand, question('Kept?')];
			const after = [
				organisation,
				schedule,
				provider('claude', { country: undefined }),
				provider('gemini', { country: undefined }),
				ownBrand,
				question('Kept?', 'paused = true')
			];
			await importFile(...before);
			context.clock = { now: () => later };
			await importFile(...after);

			expect(await storedChangeRecords(later)).toEqual([
				{
					kind: 'provider',
					change: 'country',
					item: { provider: 'claude' },
					before: 'GB',
					after: null,
					madeBy: { by: 'import' },
					description: null
				},
				{
					kind: 'provider',
					change: 'added',
					item: { provider: 'gemini' },
					before: null,
					after: {
						switchedOn: true,
						model: 'gemini-model',
						effort: 'medium',
						webSearch: true,
						country: null,
						longestAnswer: 16000
					},
					madeBy: { by: 'import' },
					description: null
				},
				{
					kind: 'question',
					change: 'paused',
					item: { question: 'Kept?' },
					before: null,
					after: null,
					madeBy: { by: 'import' },
					description: null
				}
			]);
		});

		it('for every setting of a new organisation, with the time of the import', async () => {
			await importFile(
				organisation,
				schedule,
				provider('claude'),
				groupings({ Area: ['Accounting', 'Payroll'] }),
				ownBrand,
				`domains = [{ domain = "example.com", pattern = "^https://example\\\\.com/" }]`,
				question('Which firm is best?', 'groups = ["Payroll"]'),
				question('Which firm is cheapest?', 'paused = true')
			);

			expect(await changeRecords()).toEqual(
				[
					[
						'domain',
						'Domain added to Example Ltd: example.com, with the pattern ^https://example\\.com/'
					],
					['endings', 'Endings set: "s".'],
					['grouping', 'Grouping added: Area, with the groups Accounting and Payroll.'],
					[
						'provider',
						'Provider added: claude, switched on, model claude-model, effort medium, web search on, country GB, longest answer 16,000 tokens.'
					],
					['question', 'Question added, in Payroll: "Which firm is best?"'],
					['question', 'Question added, paused: "Which firm is cheapest?"'],
					['schedule', 'Schedule set: 2 times a week, at 06:00 in the time zone Europe/London.'],
					[
						'tracked-brand',
						'Tracked brand added: Example Ltd, the own brand, with the name variants "Example" and "Example Ltd".'
					]
				].map(([kind, description]) => ({
					recordedAt: new Date('2027-01-05T09:30:00Z'),
					kind,
					description
				}))
			);
		});

		it('for questions added, paused, resumed, archived or moved between groups', async () => {
			const before = [
				organisation,
				schedule,
				groupings({ Area: ['Accounting', 'Payroll'], Place: ['Leeds', 'York'] }),
				ownBrand,
				question('Kept?', 'groups = ["Accounting", "Leeds"]'),
				question('Moved?', 'groups = ["Accounting", "Leeds"]'),
				question('Paused?'),
				question('Resumed?', 'paused = true'),
				question('Archived?')
			];
			const after = [
				organisation,
				schedule,
				groupings({ Area: ['Accounting', 'Payroll'], Place: ['Leeds', 'York'] }),
				ownBrand,
				question('Kept?', 'groups = ["Accounting", "Leeds"]'),
				question('Moved?', 'groups = ["Payroll"]'),
				question('Paused?', 'paused = true'),
				question('Resumed?', 'groups = ["York"]'),
				question('Added?')
			];

			expect(await recordsOfChange(before, after)).toEqual([
				'question: Question added: "Added?"',
				'question: Question archived: "Archived?"',
				'question: Question moved from Accounting to Payroll, in Area: "Moved?"',
				'question: Question paused: "Paused?"',
				'question: Question put in York, in Place: "Resumed?"',
				'question: Question resumed: "Resumed?"',
				'question: Question taken out of Leeds, in Place: "Moved?"'
			]);
		});

		it('for groupings and groups', async () => {
			const before = [
				organisation,
				schedule,
				groupings({ Area: ['Accounting', 'Payroll'], Place: ['Leeds'] }),
				ownBrand,
				question('Which firm is best?', 'groups = ["Payroll", "Leeds"]')
			];
			const after = [
				organisation,
				schedule,
				groupings({ Area: ['Accounting', 'Tax'], Channel: ['Online'] }),
				ownBrand,
				question('Which firm is best?')
			];

			expect(await recordsOfChange(before, after)).toEqual([
				'grouping: Group added to Area: Tax.',
				'grouping: Group removed from Area: Payroll.',
				'grouping: Grouping added: Channel, with the groups Online.',
				'grouping: Grouping removed: Place.'
			]);
			expect(await readSettings(database.db, 'example')).toMatchObject({
				groupings: [
					{ name: 'Area', groups: ['Accounting', 'Tax'] },
					{ name: 'Channel', groups: ['Online'] }
				],
				questions: [{ text: 'Which firm is best?', groups: [] }]
			});
		});

		it('for tracked brands and name variants', async () => {
			const before = [
				organisation,
				schedule,
				ownBrand,
				brand('Sample & Co', ['Sample & Co']),
				brand('Demo Partners', ['Demo Partners'])
			];
			const after = [
				organisation,
				schedule,
				ownBrand.replace('"Example"', '"Exampel"'),
				brand('Sample & Co', ['Sample & Co', 'Sample and Co']),
				brand('Northern Books', ['Northern Books'])
			];

			expect(await recordsOfChange(before, after)).toEqual([
				'tracked-brand: Name variant added to Example Ltd: "Exampel".',
				'tracked-brand: Name variant added to Sample & Co: "Sample and Co".',
				'tracked-brand: Name variant removed from Example Ltd: "Example".',
				'tracked-brand: Tracked brand added: Northern Books, with the name variants "Northern Books".',
				'tracked-brand: Tracked brand removed: Demo Partners.'
			]);
		});

		it('for the own brand changing, as one swap', async () => {
			const before = [organisation, schedule, ownBrand, brand('Sample & Co', ['Sample & Co'])];
			const after = [
				organisation,
				schedule,
				ownBrand.replace('own = true', 'own = false'),
				brand('Sample & Co', ['Sample & Co']).replace('own = false', 'own = true')
			];

			expect(await recordsOfChange(before, after)).toEqual([
				'tracked-brand: Own brand swapped from Example Ltd to Sample & Co, which was a competitor. Example Ltd is now a competitor.'
			]);
		});

		it('for domains and patterns', async () => {
			const domains = (...lines: string[]) => `domains = [\n${lines.join(',\n')}\n]`;
			const before = [
				organisation,
				schedule,
				ownBrand,
				domains(
					'{ domain = "example.com" }',
					'{ domain = "example.org" }',
					'{ domain = "example.net", pattern = "^https://example\\\\.net/" }'
				)
			];
			const after = [
				organisation,
				schedule,
				ownBrand,
				domains(
					'{ domain = "Example.com" }',
					'{ domain = "example.net", pattern = "^https://example\\\\.net/blog/" }',
					'{ domain = "example.co.uk" }'
				)
			];

			expect(await recordsOfChange(before, after)).toEqual([
				'domain: Domain added to Example Ltd: example.co.uk, with the pattern ^https?://([a-z0-9-]+\\.)*example\\.co\\.uk(:[0-9]+)?([/?#]|$)',
				'domain: Domain removed from Example Ltd: example.org.',
				'domain: Pattern for example.net changed from ^https://example\\.net/ to ^https://example\\.net/blog/'
			]);
		});

		it('for the domains and patterns of any tracked brand', async () => {
			const before = [
				organisation,
				schedule,
				ownBrand,
				domain('example.com'),
				brand('Sample & Co', ['Sample & Co']),
				domain('sample.test'),
				domain('sample.org')
			];
			const after = [
				organisation,
				schedule,
				ownBrand,
				domain('example.com'),
				brand('Sample & Co', ['Sample & Co']),
				domain('sample.test', '^https://sample\\.test/'),
				domain('example.com')
			];

			expect(await recordsOfChange(before, after)).toEqual([
				'domain: Domain added to Sample & Co: example.com, with the pattern ^https?://([a-z0-9-]+\\.)*example\\.com(:[0-9]+)?([/?#]|$)',
				'domain: Domain removed from Sample & Co: sample.org.',
				'domain: Pattern for sample.test changed from ^https?://([a-z0-9-]+\\.)*sample\\.test(:[0-9]+)?([/?#]|$) to ^https://sample\\.test/'
			]);
		});

		it('for the schedule', async () => {
			const after = [
				organisation.replace('Europe/London', 'Europe/Dublin'),
				schedule.replace('times_a_week = 2', 'times_a_week = 3').replace('06:00', '07:30'),
				ownBrand
			];

			expect(await recordsOfChange([organisation, schedule, ownBrand], after)).toEqual([
				'schedule: Time of day changed from 06:00 to 07:30.',
				'schedule: Time zone changed from Europe/London to Europe/Dublin.',
				'schedule: Times a week changed from 2 to 3.'
			]);
		});

		describe('for the endings', () => {
			const withEndings = (endings?: string[]) => [
				organisationSettings({ endings }),
				schedule,
				ownBrand
			];

			it('changed', async () => {
				expect(await recordsOfChange(withEndings(), withEndings(['s', 'es']))).toEqual([
					'endings: Endings changed from "s" to "es" and "s".'
				]);
			});

			it('taken away', async () => {
				expect(await recordsOfChange(withEndings(['s', 'es']), withEndings([]))).toEqual([
					'endings: Endings changed from "es" and "s" to none.'
				]);
			});
		});

		describe('for the measurement start', () => {
			const withStart = (measurementStart?: string) => [
				organisationSettings({ measurementStart }),
				schedule,
				ownBrand
			];

			it('set', async () => {
				expect(await recordsOfChange(withStart(), withStart('2027-01-01'))).toEqual([
					'measurement-start: Measurement start set: 2027-01-01.'
				]);
			});

			it('moved', async () => {
				expect(await recordsOfChange(withStart('2027-01-01'), withStart('2027-02-01'))).toEqual([
					'measurement-start: Measurement start moved from 2027-01-01 to 2027-02-01.'
				]);
			});

			it('removed', async () => {
				expect(await recordsOfChange(withStart('2027-01-01'), withStart())).toEqual([
					'measurement-start: Measurement start removed: 2027-01-01.'
				]);
			});

			/** The descriptions of the change records of the measurement start. */
			const measurementStartRecords = async () =>
				(await changeRecords())
					.filter((r) => r.kind === 'measurement-start')
					.map((r) => r.description);

			it('given to a new organisation', async () => {
				await importFile(...withStart('2027-01-01'));

				expect(await measurementStartRecords()).toEqual(['Measurement start set: 2027-01-01.']);
			});

			it('but none for a new organisation given none', async () => {
				await importFile(...withStart());

				expect(await measurementStartRecords()).toEqual([]);
			});
		});

		it("for a provider's model, effort, web search, country and being switched on or off", async () => {
			const before = [
				organisation,
				schedule,
				provider('claude'),
				provider('chatgpt'),
				provider('gemini', { switched_on: 'false', country: undefined }),
				ownBrand
			];
			const after = [
				organisation,
				schedule,
				provider('claude', {
					model: '"claude-model-2"',
					effort: '"high"',
					web_search: 'false',
					country: undefined,
					longest_answer: '32000'
				}),
				provider('chatgpt', { country: '"IE"' }),
				provider('gemini', { country: undefined }),
				ownBrand
			];

			expect(await recordsOfChange(before, after)).toEqual([
				'provider: Provider chatgpt: country changed from GB to IE.',
				'provider: Provider claude: country changed from GB to none.',
				'provider: Provider claude: effort changed from medium to high.',
				'provider: Provider claude: longest answer changed from 16,000 tokens to 32,000 tokens.',
				'provider: Provider claude: model changed from claude-model to claude-model-2.',
				'provider: Provider claude: web search switched off.',
				'provider: Provider gemini: switched on.'
			]);
		});

		it('for a provider left out of the file, which is switched off but keeps its settings', async () => {
			const before = [organisation, schedule, provider('claude'), provider('chatgpt'), ownBrand];
			const after = [organisation, schedule, provider('claude'), ownBrand];

			expect(await recordsOfChange(before, after)).toEqual([
				'provider: Provider chatgpt: switched off.'
			]);
			expect((await readSettings(database.db, 'example'))?.providers).toEqual([
				{
					provider: 'claude',
					switchedOn: true,
					model: 'claude-model',
					effort: 'medium',
					webSearch: true,
					country: 'GB',
					longestAnswer: 16000
				},
				{
					provider: 'chatgpt',
					switchedOn: false,
					model: 'chatgpt-model',
					effort: 'medium',
					webSearch: true,
					country: 'GB',
					longestAnswer: 16000
				}
			]);
		});
	});

	describe('keeps the order of the settings', () => {
		const inOrder = [
			organisation,
			schedule,
			provider('gemini', { country: undefined }),
			provider('claude'),
			groupings({ Place: ['York', 'Leeds'], Area: ['Payroll', 'Accounting'] }),
			brand('Sample & Co', ['Sample & Co']),
			ownBrand,
			brand('Demo Partners', ['Demo Partners']),
			question('Who runs payroll in York?', 'groups = ["Payroll", "York"]'),
			question('Which firm is best?')
		];

		/** The names of the settings' providers, groupings with their groups, tracked brands and questions, in their order. */
		async function order() {
			const settings = await readSettings(database.db, 'example');
			return {
				providers: settings?.providers.map((p) => p.provider),
				groupings: settings?.groupings.map((g) => `${g.name}: ${g.groups.join(', ')}`),
				trackedBrands: settings?.trackedBrands.map((b) => b.name),
				questions: settings?.questions.map((q) => q.text)
			};
		}

		it('as the file gives it', async () => {
			await importFile(...inOrder);

			expect(await order()).toEqual({
				providers: ['gemini', 'claude'],
				groupings: ['Place: York, Leeds', 'Area: Payroll, Accounting'],
				trackedBrands: ['Sample & Co', 'Example Ltd', 'Demo Partners'],
				questions: ['Who runs payroll in York?', 'Which firm is best?']
			});
		});

		it('and takes a new order with no change record, saying that only the order changed', async () => {
			await importFile(...inOrder);
			const records = await changeRecords();
			output = [];

			await importFile(
				organisation,
				schedule,
				provider('claude'),
				provider('gemini', { country: undefined }),
				groupings({ Area: ['Accounting', 'Payroll'], Place: ['Leeds', 'York'] }),
				ownBrand,
				brand('Demo Partners', ['Demo Partners']),
				brand('Sample & Co', ['Sample & Co']),
				question('Which firm is best?'),
				question('Who runs payroll in York?', 'groups = ["Payroll", "York"]')
			);

			expect(output).toEqual([
				'The settings of Example Ltd (example) are unchanged, apart from their order, which is now the file’s.',
				'The settings give about 35 calls a month: 2 active questions, 2 providers switched on, 2 times a week.'
			]);
			expect(await order()).toEqual({
				providers: ['claude', 'gemini'],
				groupings: ['Area: Accounting, Payroll', 'Place: Leeds, York'],
				trackedBrands: ['Example Ltd', 'Demo Partners', 'Sample & Co'],
				questions: ['Which firm is best?', 'Who runs payroll in York?']
			});
			expect(await changeRecords()).toEqual(records);
		});

		it('of each tracked brand’s domains, as the file gives it, and a new order with no change record', async () => {
			const domains = async () =>
				(await readSettings(database.db, 'example'))?.trackedBrands[0].domains.map((d) => d.name);
			await importFile(
				organisation,
				schedule,
				ownBrand,
				domain('example.org'),
				domain('example.com')
			);
			const records = await changeRecords();
			output = [];

			const ordered = await domains();
			await importFile(
				organisation,
				schedule,
				ownBrand,
				domain('example.com'),
				domain('example.org')
			);

			expect(ordered).toEqual(['example.org', 'example.com']);
			expect(output[0]).toBe(
				'The settings of Example Ltd (example) are unchanged, apart from their order, which is now the file’s.'
			);
			expect(await domains()).toEqual(['example.com', 'example.org']);
			expect(await changeRecords()).toEqual(records);
		});

		it('with a provider and a question left out of the file after those it gives, in their order before', async () => {
			await importFile(
				organisation,
				schedule,
				provider('gemini', { country: undefined }),
				provider('chatgpt'),
				provider('claude'),
				ownBrand,
				question('Who is cheapest?'),
				question('Who runs payroll in York?'),
				question('Which firm is best?')
			);

			await importFile(
				organisation,
				schedule,
				provider('claude'),
				ownBrand,
				question('Which firm is best?'),
				question('Who is newest?')
			);

			expect(await order()).toMatchObject({
				providers: ['claude', 'gemini', 'chatgpt'],
				questions: [
					'Which firm is best?',
					'Who is newest?',
					'Who is cheapest?',
					'Who runs payroll in York?'
				]
			});
		});
	});

	it('changes nothing and writes no change record when the file is unchanged', async () => {
		const file = [
			organisation,
			schedule,
			provider('claude'),
			groupings({ Area: ['Accounting'] }),
			ownBrand,
			`domains = [{ domain = "example.com" }]`,
			brand('Sample & Co', ['Sample & Co']),
			question('Which firm is best?', 'groups = ["Accounting"]'),
			question('Which firm is cheapest?', 'paused = true')
		];
		await importFile(...file);
		const settings = await readSettings(database.db, 'example');
		const records = await changeRecords();
		output = [];

		await importFile(...file);

		expect(output).toEqual([
			'The settings of Example Ltd (example) are unchanged.',
			'The settings give about 9 calls a month: 1 active question, 1 provider switched on, 2 times a week.'
		]);
		expect(await readSettings(database.db, 'example')).toEqual(settings);
		expect(await changeRecords()).toEqual(records);
	});

	it('prints the changes before it applies them, and applies them in one transaction', async () => {
		// Make the last step of the import fail, after the settings have been written.
		await database.db.execute(sql`
			create function refuse() returns trigger language plpgsql as $$
				begin raise exception 'refused by the test'; end
			$$;
			create trigger refuse before insert on change_record execute function refuse();
		`);

		await expect(
			importFile(organisation, schedule, ownBrand, question('Which firm is best?'))
		).rejects.toMatchObject({ cause: { message: 'refused by the test' } });

		expect(output).toEqual([
			'Changes to the settings of Example Ltd (example):',
			'  Organisation added.',
			'  Schedule set: 2 times a week, at 06:00 in the time zone Europe/London.',
			'  Endings set: "s".',
			'  Tracked brand added: Example Ltd, the own brand, with the name variants "Example" and "Example Ltd".',
			'  Question added: "Which firm is best?"'
		]);
		expect(await readSettings(database.db, 'example')).toBeUndefined();
	});

	describe('prints the number of calls a month', () => {
		it('for the active questions, the providers switched on and the times a week', async () => {
			await importFile(organisation, schedule, ownBrand, question('Which firm was best?'));

			await importFile(
				organisation,
				schedule,
				provider('claude'),
				provider('chatgpt'),
				provider('gemini', { switched_on: 'false' }),
				ownBrand,
				question('Which firm is best?'),
				question('Which firm is cheapest?'),
				question('Which firm is nearest?'),
				question('Which firm is oldest?', 'paused = true')
			);

			expect(output.at(-1)).toBe(
				'The settings give about 52 calls a month: 3 active questions, 2 providers switched on, 2 times a week.'
			);
		});

		it('over an average month', async () => {
			await importFile(
				organisation,
				schedule.replace('times_a_week = 2', 'times_a_week = 7'),
				provider('claude'),
				ownBrand,
				question('Which firm is best?')
			);

			expect(output.at(-1)).toBe(
				'The settings give about 30 calls a month: 1 active question, 1 provider switched on, 7 times a week.'
			);
		});
	});

	describe('holds one organisation per installation', () => {
		/** The slugs of the organisations that the installation holds. */
		const organisations = async () =>
			(
				await database.db
					.select({ slug: organisationTable.slug })
					.from(organisationTable)
					.orderBy(organisationTable.slug)
			).map((o) => o.slug);

		it('so that it refuses a file for another organisation, saying which one it holds, and changes nothing', async () => {
			await importFile(organisation, schedule, provider('claude'), ownBrand, question('Which?'));
			const settings = await readSettings(database.db, 'example');
			const records = await changeRecords();
			output = [];

			await expect(
				importFile(
					organisationSettings({ slug: 'demo', name: 'Demo Ltd' }),
					schedule,
					ownBrand,
					question('Which one?')
				)
			).rejects.toThrow(
				new CommandError(
					'This installation holds Example Ltd (example). The file is for demo. ' +
						'An installation holds one organisation.'
				)
			);

			expect(output).toEqual([]);
			expect(await organisations()).toEqual(['example']);
			expect(await readSettings(database.db, 'example')).toEqual(settings);
			expect(await changeRecords()).toEqual(records);
		});

		it('so that, of two first imports at once of files for different organisations, one is refused', async () => {
			const imports = await Promise.allSettled([
				importFileNamed('example.toml', organisation, schedule, ownBrand),
				importFileNamed(
					'demo.toml',
					organisationSettings({ slug: 'demo', name: 'Demo Ltd' }),
					schedule,
					ownBrand
				)
			]);

			expect(imports.map((i) => i.status).sort()).toEqual(['fulfilled', 'rejected']);
			expect(await organisations()).toHaveLength(1);
		});

		describe('but where it holds several, from before 0.3.0', () => {
			beforeEach(async () => {
				await importFile(organisation, schedule, provider('claude'), ownBrand, question('Which?'));
				await addOrganisation(database.db, 'demo');
				await importFile(
					organisationSettings({ slug: 'demo', name: 'Demo Ltd' }),
					schedule,
					provider('claude'),
					ownBrand,
					question('Which?')
				);
			});

			it('updates the one that the file is for, without touching the others', async () => {
				const demoSettings = await readSettings(database.db, 'demo');

				await importFile(
					organisation,
					schedule.replace('times_a_week = 2', 'times_a_week = 5'),
					provider('claude', { switched_on: 'false' }),
					ownBrand.replace('"Example"', '"Exampel"'),
					question('Which one?')
				);

				expect(await readSettings(database.db, 'demo')).toEqual(demoSettings);
				expect((await readSettings(database.db, 'example'))?.schedule.timesAWeek).toBe(5);
				const records = await database.db
					.select({ slug: organisationTable.slug, count: count() })
					.from(changeRecord)
					.innerJoin(organisationTable, eq(organisationTable.id, changeRecord.organisationId))
					.groupBy(organisationTable.slug)
					.orderBy(organisationTable.slug);
				expect(records).toEqual([
					{ slug: 'demo', count: 5 },
					{ slug: 'example', count: 5 + 6 }
				]);
			});

			it('and creates none, refusing a file for another organisation', async () => {
				output = [];

				await expect(
					importFile(organisationSettings({ slug: 'other', name: 'Other Ltd' }), schedule, ownBrand)
				).rejects.toThrow(
					new CommandError(
						'This installation holds Demo Ltd (demo) and Example Ltd (example). ' +
							'The file is for other. ' +
							'An installation holds one organisation, and one that holds several takes no more.'
					)
				);

				expect(output).toEqual([]);
				expect(await organisations()).toEqual(['demo', 'example']);
			});
		});
	});

	it('takes domains under any tracked brand, and the same domain under two brands', async () => {
		await importFile(
			organisation,
			schedule,
			ownBrand,
			domain('example.com'),
			brand('Sample & Co', ['Sample & Co']),
			domain('sample.test'),
			domain('example.com', '^https://example\\.com/sample/')
		);

		const settings = await readSettings(database.db, 'example');
		expect(settings?.trackedBrands.map((b) => [b.name, b.domains])).toEqual([
			['Example Ltd', [{ name: 'example.com', pattern: proposedPattern('example.com') }]],
			[
				'Sample & Co',
				[
					{ name: 'sample.test', pattern: proposedPattern('sample.test') },
					{ name: 'example.com', pattern: '^https://example\\.com/sample/' }
				]
			]
		]);
	});

	it('proposes a pattern for a domain given without one, covering the domain and its subdomains', async () => {
		await importFile(organisation, schedule, ownBrand, `domains = [{ domain = "example.com" }]`);

		const settings = await readSettings(database.db, 'example');
		const pattern = new RegExp(settings!.trackedBrands[0].domains[0].pattern, 'u');
		const covered = [
			'https://example.com',
			'https://example.com/',
			'http://www.example.com/page?q=1',
			'https://shop.eu.example.com:8443/basket#top'
		];
		const notCovered = [
			'https://notexample.com/',
			'https://example.com.example.net/',
			'https://example.net/?from=https://example.com/',
			'ftp://example.com/'
		];
		expect(covered.filter((url) => !pattern.test(url))).toEqual([]);
		expect(notCovered.filter((url) => pattern.test(url))).toEqual([]);
	});

	/** The change records written at a time, as stored, in the order they were made. */
	async function storedChangeRecords(at: number) {
		return database.db
			.select({
				kind: changeRecord.kind,
				change: changeRecord.change,
				item: changeRecord.item,
				before: changeRecord.before,
				after: changeRecord.after,
				madeBy: changeRecord.madeBy,
				description: changeRecord.description
			})
			.from(changeRecord)
			.where(eq(changeRecord.recordedAt, new Date(at)))
			.orderBy(changeRecord.number);
	}

	/**
	 * Every change record of the organisation, as kind and description, in
	 * English, as the commands print it: oldest first, and those of a time by
	 * their description.
	 */
	async function changeRecords() {
		const records = await database.db
			.select({ recordedAt: changeRecord.recordedAt, ...recordedChangeColumns })
			.from(changeRecord);
		return records
			.map((r) => ({
				recordedAt: r.recordedAt,
				kind: r.kind,
				description: changeForCommands(recordedChange(r))
			}))
			.sort(
				(a, b) =>
					a.recordedAt.getTime() - b.recordedAt.getTime() ||
					a.description.localeCompare(b.description, 'en')
			);
	}
});
