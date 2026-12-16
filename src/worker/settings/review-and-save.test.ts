import { randomUUID } from 'node:crypto';
import { asc, count, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, inject, it } from 'vitest';
import { storeAnswers } from '#test/answers.ts';
import { addOrganisation, createTestDatabase, type TestDatabase } from '#test/database.ts';
import { FakeProvider, answer as fakeAnswer, failure as fakeFailure } from '#test/fake-provider.ts';
import { changeForCommands, type MadeBy } from '#lib/change-records.ts';
import { recordedChange, recordedChangeColumns } from '#lib/server/change-records.ts';
import { answer, call, changeRecord, providerSetting } from '#lib/server/db/schema.ts';
import { answersWithHits } from '#lib/server/hits.ts';
import { lookUpKey, readKeyStatus, type KeySource } from '../keys.ts';
import type { Edit, ProviderValues } from '#lib/settings/edits.ts';
import { readHeldSettings } from './held.ts';
import { readProviderStatus } from './provider-status.ts';
import { review, save, wereSaved, type Saved } from './review-and-save.ts';
import { readSettings } from './store.ts';
import { saveWithTestCalls } from './test-calls.ts';

// The settings module, seen from the outside: what review says that saving
// edits would do, and what save stores, against a real PostgreSQL.

const ada: MadeBy = { by: 'user', id: 'user-ada', name: 'Ada Lovelace' };
const grace: MadeBy = { by: 'user', id: 'user-grace', name: 'Grace Hopper' };

/** A provider's settings, switched on, as a new card has them. */
const claude: ProviderValues = {
	switchedOn: true,
	model: 'claude-model',
	effort: 'medium',
	webSearch: true,
	country: 'GB',
	longestAnswer: 16000
};

/** The ids of the items of the settings that `setUp` saves. */
const id = {
	area: randomUUID(),
	accounting: randomUUID(),
	payroll: randomUUID(),
	place: randomUUID(),
	leeds: randomUUID(),
	york: randomUUID(),
	example: randomUUID(),
	exampleCom: randomUUID(),
	sample: randomUUID(),
	best: randomUUID(),
	cheapest: randomUUID(),
	bath: randomUUID()
};

/**
 * The settings of most tests: a schedule, Claude, the own brand Example Ltd
 * with a domain and the competitor Sample & Co, the groupings Area and Place,
 * and two questions, one of them paused.
 */
const settings: Edit[] = [
	{ edit: 'schedule', set: { timesAWeek: 2, timeOfDay: '06:00' } },
	{ edit: 'add-provider', provider: 'claude', values: claude },
	{ edit: 'add-grouping', id: id.area, name: 'Area' },
	{ edit: 'add-group', id: id.accounting, grouping: id.area, name: 'Accounting' },
	{ edit: 'add-group', id: id.payroll, grouping: id.area, name: 'Payroll' },
	{ edit: 'add-grouping', id: id.place, name: 'Place' },
	{ edit: 'add-group', id: id.leeds, grouping: id.place, name: 'Leeds' },
	{ edit: 'add-group', id: id.york, grouping: id.place, name: 'York' },
	{ edit: 'add-tracked-brand', id: id.example, name: 'Example Ltd', nameVariants: ['Example Ltd'] },
	{
		edit: 'add-domain',
		id: id.exampleCom,
		trackedBrand: id.example,
		name: 'example.com',
		pattern: '^https://example\\.com/'
	},
	{ edit: 'add-tracked-brand', id: id.sample, name: 'Sample & Co', nameVariants: ['Sample & Co'] },
	{
		edit: 'add-question',
		id: id.best,
		text: 'Which firm is best?',
		status: 'active',
		groups: [id.accounting, id.leeds]
	},
	{
		edit: 'add-question',
		id: id.cheapest,
		text: 'Which firm is cheapest?',
		status: 'paused',
		groups: []
	}
];

describe('the settings module', () => {
	let database: TestDatabase;
	let organisationId: string;
	const providers = {
		claude: new FakeProvider(),
		chatgpt: new FakeProvider(),
		gemini: new FakeProvider({
			checkSettings: (s) =>
				s.country === null ? [] : [{ problem: 'takes-no-country', provider: 'Gemini' }]
		})
	};

	beforeEach(async () => {
		database = await createTestDatabase(inject('postgresUrl'));
		// As `link` makes it: an organisation, and no other settings.
		organisationId = await addOrganisation(database.db, 'example');
	});
	afterEach(() => database.drop());

	const at = new Date('2027-01-05T09:30:00Z');
	const later = new Date('2027-02-01T08:00:00Z');

	/** What saving the edits would do. */
	function reviewOf(...edits: Edit[]) {
		return review(database.db, { organisationId, edits, providers });
	}

	/** Reviews the edits, and saves them as the review was confirmed. */
	async function saveAsReviewed(edits: Edit[], madeBy = ada, when = later): Promise<Saved> {
		const { fingerprint } = await reviewOf(...edits);
		return save(database.db, { organisationId, edits, providers, madeBy, at: when, fingerprint });
	}

	/** Saves the settings of most tests, earlier, as Grace. */
	async function setUp() {
		const saved = await saveAsReviewed(settings, grace, at);
		expect(saved.saved).toBe(true);
	}

	/** The change records saved at a time, in English, as the commands print them. */
	async function recordsAt(when = later) {
		const records = await database.db
			.select(recordedChangeColumns)
			.from(changeRecord)
			.where(eq(changeRecord.recordedAt, when))
			.orderBy(asc(changeRecord.number));
		return records.map((r) => changeForCommands(recordedChange(r)));
	}

	/** The change records that `review` gives, in English, as the commands print them. */
	const inWords = (reviewed: { records: Parameters<typeof changeForCommands>[0][] }) =>
		reviewed.records.map((r) => changeForCommands(r));

	const held = () => readHeldSettings(database.db, organisationId);

	describe('builds the settings from an installation with only an organisation', () => {
		it('in any order, with no settings to run until the schedule is saved', async () => {
			const steps: Edit[][] = [
				[{ edit: 'add-provider', provider: 'claude', values: claude }],
				[
					{
						edit: 'add-question',
						id: id.best,
						text: 'Which firm is best?',
						status: 'active',
						groups: []
					}
				],
				[
					{
						edit: 'add-tracked-brand',
						id: id.example,
						name: 'Example Ltd',
						nameVariants: ['Example Ltd']
					}
				],
				[{ edit: 'schedule', set: { timesAWeek: 2, timeOfDay: '06:00' } }]
			];
			const printed = [];
			for (const [i, edits] of steps.entries()) {
				const when = new Date(at.getTime() + i * 60_000);
				const saved = await saveAsReviewed(edits, ada, when);
				expect(saved.saved).toBe(true);
				printed.push(await recordsAt(when));
				if (i < steps.length - 1)
					expect(await readSettings(database.db, 'example')).toBeUndefined();
			}

			expect(printed).toEqual([
				[
					'Provider added: claude, switched on, model claude-model, effort medium, web search on, country GB, longest answer 16,000 tokens.'
				],
				['Question added: "Which firm is best?"'],
				['Tracked brand added: Example Ltd, the own brand, with the name variants "Example Ltd".'],
				['Schedule set: 2 times a week, at 06:00 in the time zone UTC.', 'Endings set: "s".']
			]);
			expect(await readSettings(database.db, 'example')).toMatchObject({
				schedule: { timesAWeek: 2, timeOfDay: '06:00' },
				providers: [{ provider: 'claude', switchedOn: true }],
				trackedBrands: [{ name: 'Example Ltd', own: true }],
				questions: [{ text: 'Which firm is best?', status: 'active' }]
			});
			expect((await held()).questions[0].days).toHaveLength(2);
		});

		it('with the calls a month that the schedule makes', async () => {
			await saveAsReviewed(settings.filter((e) => e.edit !== 'schedule'));

			const reviewed = await reviewOf({
				edit: 'schedule',
				set: { timesAWeek: 2, timeOfDay: '06:00' }
			});

			expect(reviewed.callsAMonth).toEqual({
				before: { activeQuestions: 1, providersSwitchedOn: 1, timesAWeek: 0, calls: 0 },
				after: { activeQuestions: 1, providersSwitchedOn: 1, timesAWeek: 2, calls: 9 }
			});
		});

		it('but needs both the times a week and the time of day of a new schedule', async () => {
			const reviewed = await reviewOf({ edit: 'schedule', set: { timesAWeek: 2 } });

			expect(reviewed.errors).toEqual([
				{ at: { item: 'schedule' }, field: 'timeOfDay', problem: { problem: 'missing' } }
			]);
		});
	});

	describe('writes only the fields that the edits change', () => {
		it('keeping a change made meanwhile to another field or item', async () => {
			await setUp();
			const mine: Edit[] = [
				{ edit: 'schedule', set: { timesAWeek: 3 } },
				{ edit: 'provider', provider: 'claude', set: { model: 'claude-model-2' } }
			];
			const { fingerprint } = await reviewOf(...mine);
			// Meanwhile, Grace changes the time of day and the effort, and adds a question.
			await saveAsReviewed(
				[
					{ edit: 'schedule', set: { timeOfDay: '07:30' } },
					{ edit: 'provider', provider: 'claude', set: { effort: 'high' } },
					{
						edit: 'add-question',
						id: randomUUID(),
						text: 'Who is new?',
						status: 'active',
						groups: []
					}
				],
				grace,
				at
			);

			const saved = await save(database.db, {
				organisationId,
				edits: mine,
				providers,
				madeBy: ada,
				at: later,
				fingerprint
			});

			expect(saved.saved).toBe(true);
			expect(await readSettings(database.db, 'example')).toMatchObject({
				schedule: { timesAWeek: 3, timeOfDay: '07:30' },
				providers: [{ provider: 'claude', model: 'claude-model-2', effort: 'high' }],
				questions: [
					{ text: 'Which firm is best?' },
					{ text: 'Which firm is cheapest?' },
					{ text: 'Who is new?' }
				]
			});
		});

		it('keeping a name variant and an ending added meanwhile, since they are added and removed one by one', async () => {
			await setUp();
			const mine: Edit[] = [
				{ edit: 'add-name-variant', trackedBrand: id.sample, nameVariant: 'Sample and Co' },
				{ edit: 'add-ending', ending: 'ns' }
			];
			const reviewed = await reviewOf(...mine);
			// Meanwhile, Grace adds a name variant and an ending of her own.
			await saveAsReviewed(
				[
					{ edit: 'add-name-variant', trackedBrand: id.sample, nameVariant: 'Sample Group' },
					{ edit: 'add-ending', ending: 'es' }
				],
				grace,
				at
			);

			const refused = await save(database.db, {
				organisationId,
				edits: mine,
				providers,
				madeBy: ada,
				at: later,
				fingerprint: reviewed.fingerprint
			});
			const saved = await saveAsReviewed(mine);

			// The endings' change record names them all, so the review confirmed is no longer the one there would be.
			expect(refused).toMatchObject({ saved: false, because: 'changed' });
			expect(saved.saved).toBe(true);
			const settings = await held();
			expect(settings.trackedBrands[1].nameVariants).toEqual([
				'Sample & Co',
				'Sample Group',
				'Sample and Co'
			]);
			expect(settings.organisation.endings).toEqual(['es', 'ns', 's']);
			expect(await recordsAt()).toEqual([
				'Endings changed from "es" and "s" to "es", "ns" and "s".',
				'Name variant added to Sample & Co: "Sample and Co".'
			]);
		});

		it('and nothing at all when they change nothing', async () => {
			await setUp();

			const reviewed = await reviewOf(
				{ edit: 'schedule', set: { timesAWeek: 2 } },
				{ edit: 'tracked-brand', id: id.sample, set: { name: 'Sample & Co' } }
			);

			expect(reviewed).toMatchObject({ records: [], unrecorded: [], recalculation: null });
		});
	});

	describe('makes a change record of every kind of edit, made by who saves it', () => {
		it('with who made it', async () => {
			await setUp();

			await saveAsReviewed([{ edit: 'question', id: id.best, set: { status: 'paused' } }]);

			const stored = await database.db
				.select({
					kind: changeRecord.kind,
					change: changeRecord.change,
					madeBy: changeRecord.madeBy
				})
				.from(changeRecord)
				.where(eq(changeRecord.recordedAt, later));
			expect(stored).toEqual([{ kind: 'question', change: 'paused', madeBy: ada }]);
		});

		it('of the organisation and the schedule', async () => {
			await setUp();

			await saveAsReviewed([
				{
					edit: 'organisation',
					set: {
						name: 'Example Group',
						timeZone: 'Europe/London',
						measurementStart: '2027-02-01'
					}
				},
				{ edit: 'add-ending', ending: 'es' },
				{ edit: 'schedule', set: { timesAWeek: 3, timeOfDay: '07:30' } }
			]);

			expect(await recordsAt()).toEqual([
				'Times a week changed from 2 to 3.',
				'Time of day changed from 06:00 to 07:30.',
				'Time zone changed from UTC to Europe/London.',
				'Endings changed from "s" to "es" and "s".',
				'Measurement start set: 2027-02-01.'
			]);
			expect((await held()).organisation).toMatchObject({
				name: 'Example Group',
				endings: ['es', 's']
			});
		});

		it('of the providers', async () => {
			await setUp();

			await saveAsReviewed([
				{ edit: 'provider', provider: 'claude', set: { switchedOn: false, longestAnswer: 8000 } },
				{ edit: 'add-provider', provider: 'gemini', values: { ...claude, country: null } }
			]);

			expect(await recordsAt()).toEqual([
				'Provider claude: switched off.',
				'Provider claude: longest answer changed from 16,000 tokens to 8,000 tokens.',
				'Provider added: gemini, switched on, model claude-model, effort medium, web search on, no country, longest answer 16,000 tokens.'
			]);
		});

		it('of the groupings and groups, a rename as one', async () => {
			await setUp();
			const channel = randomUUID();

			await saveAsReviewed([
				{ edit: 'grouping', id: id.area, set: { name: 'Field' } },
				{ edit: 'group', id: id.leeds, set: { name: 'Leeds City' } },
				{ edit: 'remove-group', id: id.york },
				{ edit: 'add-group', id: randomUUID(), grouping: id.place, name: 'Bath' },
				{ edit: 'add-grouping', id: channel, name: 'Channel' },
				{ edit: 'add-group', id: randomUUID(), grouping: channel, name: 'Online' }
			]);

			expect(await recordsAt()).toEqual([
				'Grouping added: Channel, with the groups Online.',
				'Grouping renamed from Area to Field.',
				'Group added to Place: Bath.',
				'Group in Place renamed from Leeds to Leeds City.',
				'Group removed from Place: York.'
			]);
			expect((await readSettings(database.db, 'example'))?.questions[0].groups).toEqual([
				'Accounting',
				'Leeds City'
			]);
		});

		it('of a grouping removed, which takes its questions out of it', async () => {
			await setUp();

			await saveAsReviewed([{ edit: 'remove-grouping', id: id.place }]);

			expect(await recordsAt()).toEqual(['Grouping removed: Place.']);
			expect((await readSettings(database.db, 'example'))?.questions[0].groups).toEqual([
				'Accounting'
			]);
		});

		it('of the tracked brands and their domains', async () => {
			await setUp();
			const demo = randomUUID();

			await saveAsReviewed([
				{ edit: 'tracked-brand', id: id.sample, set: { name: 'Sample and Co' } },
				{ edit: 'add-name-variant', trackedBrand: id.example, nameVariant: 'Example' },
				{ edit: 'domain', id: id.exampleCom, set: { pattern: '^https://example\\.com/shop/' } },
				{
					edit: 'add-domain',
					id: randomUUID(),
					trackedBrand: id.sample,
					name: 'Sample.test',
					pattern: '^https://sample\\.test/'
				},
				{ edit: 'add-tracked-brand', id: demo, name: 'Demo Partners', nameVariants: ['Demo'] }
			]);
			await saveAsReviewed(
				[{ edit: 'remove-tracked-brand', id: demo }],
				ada,
				new Date(later.getTime() + 1)
			);
			await saveAsReviewed([{ edit: 'remove-domain', id: id.exampleCom }], ada, at);

			expect(await recordsAt()).toEqual([
				'Tracked brand added: Demo Partners, with the name variants "Demo".',
				'Name variant added to Example Ltd: "Example".',
				'Pattern for example.com changed from ^https://example\\.com/ to ^https://example\\.com/shop/',
				'Tracked brand renamed from Sample & Co to Sample and Co.',
				'Domain added to Sample and Co: sample.test, with the pattern ^https://sample\\.test/'
			]);
			expect(await recordsAt(new Date(later.getTime() + 1))).toEqual([
				'Tracked brand removed: Demo Partners.'
			]);
			expect(await recordsAt(at)).toContain('Domain removed from Example Ltd: example.com.');
		});

		it('of the questions', async () => {
			await setUp();

			await saveAsReviewed([
				{
					edit: 'question',
					id: id.best,
					set: { groups: { [id.area]: id.payroll, [id.place]: null } }
				},
				{
					edit: 'question',
					id: id.cheapest,
					set: { status: 'active', groups: { [id.place]: id.york } }
				},
				{
					edit: 'add-question',
					id: randomUUID(),
					text: 'Who is new?',
					status: 'paused',
					groups: [id.leeds]
				}
			]);
			await saveAsReviewed(
				[{ edit: 'question', id: id.best, set: { status: 'paused' } }],
				ada,
				new Date(later.getTime() + 1)
			);

			expect(await recordsAt()).toEqual([
				'Question moved from Accounting to Payroll, in Area: "Which firm is best?"',
				'Question taken out of Leeds, in Place: "Which firm is best?"',
				'Question resumed: "Which firm is cheapest?"',
				'Question put in York, in Place: "Which firm is cheapest?"',
				'Question added, paused, in Leeds: "Who is new?"'
			]);
			expect(await recordsAt(new Date(later.getTime() + 1))).toEqual([
				'Question paused: "Which firm is best?"'
			]);
		});
	});

	describe('renames by id', () => {
		it('keeping a tracked brand’s hits, with nothing worked out again', async () => {
			await setUp();
			await storeAnswers(database.db, organisationId, [
				{ day: '2027-01-10', text: 'Ask Sample & Co.' },
				{ day: '2027-01-11', text: 'Sample & Co or Example Ltd.' }
			]);
			const hitsBefore = await answersWithHits(database.db, organisationId);
			const edits: Edit[] = [
				{ edit: 'tracked-brand', id: id.sample, set: { name: 'Sample and Co' } }
			];

			const reviewed = await reviewOf(...edits);
			const saved = await saveAsReviewed(edits);

			expect(reviewed.recalculation).toBeNull();
			expect(saved).toMatchObject({ saved: true, hits: null });
			expect(await answersWithHits(database.db, organisationId)).toEqual(hitsBefore);
			expect(hitsBefore.get(id.sample)).toEqual({ mentioning: 2, citing: 0 });
		});

		it('so that two items can swap their names in one save', async () => {
			await setUp();

			const saved = await saveAsReviewed([
				{ edit: 'tracked-brand', id: id.example, set: { name: 'Sample & Co' } },
				{ edit: 'tracked-brand', id: id.sample, set: { name: 'Example Ltd' } },
				{ edit: 'group', id: id.leeds, set: { name: 'York' } },
				{ edit: 'group', id: id.york, set: { name: 'Leeds' } }
			]);

			expect(saved.saved).toBe(true);
			const settings = await held();
			expect(settings.trackedBrands.map((b) => [b.id, b.name])).toEqual([
				[id.example, 'Sample & Co'],
				[id.sample, 'Example Ltd']
			]);
			expect(settings.groupings[1].groups.map((g) => [g.id, g.name])).toEqual([
				[id.leeds, 'York'],
				[id.york, 'Leeds']
			]);
		});
	});

	describe('keeps the order of the settings', () => {
		it('with a new domain last among its tracked brand’s, whatever its name', async () => {
			await setUp();

			await saveAsReviewed([
				{
					edit: 'add-domain',
					id: randomUUID(),
					trackedBrand: id.example,
					name: 'example.co.uk',
					pattern: '^https://example\\.co\\.uk/'
				}
			]);

			const [example] = (await held()).trackedBrands;
			expect(example.domains.map((d) => d.name)).toEqual(['example.com', 'example.co.uk']);
		});
	});

	describe('changes a question’s text', () => {
		/** The answers to a question, by its id. */
		async function answersTo(questionId: string) {
			const [{ answers }] = await database.db
				.select({ answers: count() })
				.from(answer)
				.innerJoin(call, eq(call.id, answer.callId))
				.where(eq(call.questionId, questionId));
			return answers;
		}

		it('as a correction, which keeps the question, its answers and its days', async () => {
			await setUp();
			await storeAnswers(database.db, organisationId, [
				{ day: '2027-01-10', question: 'Which firm is best?' }
			]);
			const days = (await held()).questions[0].days;

			await saveAsReviewed([
				{
					edit: 'correct-question',
					id: id.best,
					text: 'Which firm is the best?',
					moreThanACorrection: true
				}
			]);

			expect(await recordsAt()).toEqual([
				'Question corrected from "Which firm is best?" to "Which firm is the best?"'
			]);
			const [best] = (await held()).questions;
			expect(best).toMatchObject({
				id: id.best,
				text: 'Which firm is the best?',
				status: 'active',
				days
			});
			expect(await answersTo(id.best)).toBe(1);
		});

		it('only where the administrator knows that a change outside the correction rule is more than a correction', async () => {
			await setUp();
			const outside: Edit = {
				edit: 'correct-question',
				id: id.best,
				text: 'Which firm is the best?'
			};

			const refused = await reviewOf(outside);
			const saved = await saveAsReviewed([outside]);
			const known = await reviewOf({ ...outside, moreThanACorrection: true });
			const within = await reviewOf({
				edit: 'correct-question',
				id: id.best,
				text: 'Which firms is best?'
			});
			const punctuation = await reviewOf({
				edit: 'correct-question',
				id: id.best,
				text: 'which firm is best'
			});

			expect(refused.errors).toEqual([
				{
					at: { item: 'question', id: id.best },
					field: 'moreThanACorrection',
					problem: { problem: 'more-than-a-correction' }
				}
			]);
			expect(saved).toMatchObject({ saved: false, because: 'errors' });
			expect(known.errors).toEqual([]);
			expect(within.errors).toEqual([]);
			expect(punctuation.errors).toEqual([]);
		});

		it('as a new question, which takes the old one’s place, groups and status, with new days and the id given it, and archives it', async () => {
			await setUp();
			await storeAnswers(database.db, organisationId, [
				{ day: '2027-01-10', question: 'Which firm is best?' }
			]);
			await saveAsReviewed(
				[{ edit: 'question', id: id.best, set: { status: 'paused' } }],
				grace,
				at
			);
			const reworded = randomUUID();
			const edits: Edit[] = [
				{ edit: 'reword-question', id: id.best, newId: reworded, text: 'Which firm costs least?' }
			];

			const reviewed = await reviewOf(...edits);
			await saveAsReviewed(edits);

			// The order of the questions asked is the same, so it isn't said to change.
			expect(reviewed.unrecorded).toEqual([]);
			expect(await recordsAt()).toEqual([
				'Question added, paused, in Accounting and Leeds: "Which firm costs least?"',
				'Question archived: "Which firm is best?"'
			]);
			const questions = (await held()).questions;
			expect(questions.map((q) => [q.id, q.text, q.status])).toEqual([
				[reworded, 'Which firm costs least?', 'paused'],
				[id.best, 'Which firm is best?', 'archived'],
				[id.cheapest, 'Which firm is cheapest?', 'paused']
			]);
			expect(questions[0].groups).toEqual({ [id.area]: id.accounting, [id.place]: id.leeds });
			expect(questions[0].days).toHaveLength(2);
			expect(questions[1].days).toBeNull();
			expect(await answersTo(id.best)).toBe(1);
			expect(await answersTo(reworded)).toBe(0);
		});

		it('but not to the text of another question, archived or not', async () => {
			await setUp();
			await saveAsReviewed([{ edit: 'archive-question', id: id.cheapest }]);
			const added = randomUUID();

			const corrected = await reviewOf({
				edit: 'correct-question',
				id: id.best,
				text: 'Which firm is cheapest?',
				moreThanACorrection: true
			});
			const reworded = await reviewOf({
				edit: 'reword-question',
				id: id.best,
				newId: randomUUID(),
				text: 'Which firm is cheapest?'
			});
			const new_ = await reviewOf({
				edit: 'add-question',
				id: added,
				text: ' Which firm is best? ',
				status: 'active',
				groups: []
			});

			expect(corrected.errors).toEqual([
				{
					at: { item: 'question', id: id.best },
					field: 'text',
					problem: { problem: 'archived-question-taken' }
				}
			]);
			expect(reworded.errors.map((e) => e.problem)).toEqual([
				{ problem: 'archived-question-taken' }
			]);
			expect(new_.errors).toEqual([
				{
					at: { item: 'question', id: added },
					field: 'text',
					problem: { problem: 'question-taken' }
				}
			]);
		});
	});

	it('archives a question and brings it back, as the same question with new days', async () => {
		await setUp();
		await saveAsReviewed([{ edit: 'archive-question', id: id.best }], ada, at);
		expect((await held()).questions[0]).toMatchObject({ status: 'archived', days: null });

		await saveAsReviewed([{ edit: 'bring-back-question', id: id.best }]);

		expect(await recordsAt(at)).toContain('Question archived: "Which firm is best?"');
		expect(await recordsAt()).toEqual([
			'Question brought back, in Accounting and Leeds: "Which firm is best?"'
		]);
		const [best] = (await held()).questions;
		expect(best).toMatchObject({ id: id.best, status: 'active' });
		expect(best.days).toHaveLength(2);
	});

	describe('keeps one own brand', () => {
		it('the first tracked brand added', async () => {
			await setUp();

			expect((await held()).trackedBrands.map((b) => [b.name, b.own])).toEqual([
				['Example Ltd', true],
				['Sample & Co', false]
			]);
		});

		it('which can’t be removed', async () => {
			await setUp();
			const edits: Edit[] = [{ edit: 'remove-tracked-brand', id: id.example }];

			const reviewed = await reviewOf(...edits);
			const saved = await saveAsReviewed(edits);

			expect(reviewed.errors).toEqual([
				{ at: { item: 'tracked-brand', id: id.example }, problem: { problem: 'own-brand-removed' } }
			]);
			expect(saved).toMatchObject({ saved: false, because: 'errors' });
			expect((await held()).trackedBrands).toHaveLength(2);
		});

		it('and swaps with a competitor made the own brand, in one change record, with nothing worked out again', async () => {
			await setUp();
			await storeAnswers(database.db, organisationId, [
				{ day: '2027-01-10', text: 'Sample & Co.' }
			]);
			const edits: Edit[] = [{ edit: 'make-own-brand', id: id.sample }];

			const reviewed = await reviewOf(...edits);
			const saved = await saveAsReviewed(edits);

			expect(inWords(reviewed)).toEqual([
				'Own brand swapped from Example Ltd to Sample & Co, which was a competitor. Example Ltd is now a competitor.'
			]);
			expect(reviewed.recalculation).toBeNull();
			expect(saved).toMatchObject({ saved: true, hits: null });
			expect((await held()).trackedBrands.map((b) => [b.name, b.own])).toEqual([
				['Example Ltd', false],
				['Sample & Co', true]
			]);
		});
	});

	describe('leaves out the edits that can no longer be made', () => {
		it('to an item removed or a question archived meanwhile, and saves the others', async () => {
			await setUp();
			const edits: Edit[] = [
				{ edit: 'add-name-variant', trackedBrand: id.sample, nameVariant: 'Sample' },
				{
					edit: 'add-domain',
					id: randomUUID(),
					trackedBrand: id.sample,
					name: 'sample.test',
					pattern: '^https://sample\\.test/'
				},
				{ edit: 'question', id: id.best, set: { status: 'paused' } },
				{
					edit: 'correct-question',
					id: id.cheapest,
					text: 'Which firm is the cheapest?',
					moreThanACorrection: true
				},
				{ edit: 'bring-back-question', id: id.cheapest },
				{ edit: 'schedule', set: { timesAWeek: 3 } }
			];
			await saveAsReviewed(
				[
					{ edit: 'remove-tracked-brand', id: id.sample },
					{ edit: 'archive-question', id: id.best }
				],
				grace,
				at
			);

			const reviewed = await reviewOf(...edits);
			const saved = await saveAsReviewed(edits);

			expect(reviewed.notMade).toEqual([
				{ edit: edits[0], because: 'removed' },
				{ edit: edits[1], because: 'removed' },
				{ edit: edits[2], because: 'archived' },
				{ edit: edits[4], because: 'not-archived' }
			]);
			expect(saved.saved).toBe(true);
			expect(await recordsAt()).toEqual([
				'Times a week changed from 2 to 3.',
				'Question corrected from "Which firm is cheapest?" to "Which firm is the cheapest?"'
			]);
			const settings = await held();
			expect(settings.trackedBrands.map((b) => b.name)).toEqual(['Example Ltd']);
			expect(settings.questions[0]).toMatchObject({ id: id.best, status: 'archived' });
		});
	});

	describe('confirms what was reviewed', () => {
		it('refusing a save whose change records are no longer those reviewed, with the new review', async () => {
			await setUp();
			const edits: Edit[] = [
				{ edit: 'tracked-brand', id: id.sample, set: { name: 'Sample and Co' } }
			];
			const { fingerprint } = await reviewOf(...edits);
			// Meanwhile, Grace renames it too.
			await saveAsReviewed(
				[{ edit: 'tracked-brand', id: id.sample, set: { name: 'Sample Group' } }],
				grace,
				at
			);

			const saved = await save(database.db, {
				organisationId,
				edits,
				providers,
				madeBy: ada,
				at: later,
				fingerprint
			});

			expect(saved).toMatchObject({ saved: false, because: 'changed' });
			expect(inWords(saved.review)).toEqual([
				'Tracked brand renamed from Sample Group to Sample and Co.'
			]);
			expect(await recordsAt()).toEqual([]);
			expect((await held()).trackedBrands[1].name).toBe('Sample Group');
		});
	});

	describe('works out the hits again', () => {
		it('once, after every edit that affects them, with the answers with a hit before and after', async () => {
			await setUp();
			await storeAnswers(database.db, organisationId, [
				{ day: '2027-01-10', text: 'Examples abound at https://example.com/shop/.' },
				{ day: '2027-01-11', text: 'Example is good.' },
				{ day: '2027-01-12', text: 'Sample is cheaper: https://sample.test/' }
			]);
			const edits: Edit[] = [
				{ edit: 'add-name-variant', trackedBrand: id.example, nameVariant: 'Example' },
				{ edit: 'add-name-variant', trackedBrand: id.sample, nameVariant: 'Sample' },
				{
					edit: 'add-domain',
					id: randomUUID(),
					trackedBrand: id.sample,
					name: 'sample.test',
					pattern: '^https://sample\\.test/'
				},
				{ edit: 'remove-ending', ending: 's' }
			];

			const reviewed = await reviewOf(...edits);
			const saved = await saveAsReviewed(edits);

			expect(reviewed.recalculation).toEqual({ answers: 3 });
			expect(saved).toMatchObject({
				saved: true,
				hits: {
					answers: 3,
					trackedBrands: [
						{
							id: id.example,
							name: 'Example Ltd',
							own: true,
							before: { mentioning: 0, citing: 1 },
							// Examples no longer counts, with no endings.
							after: { mentioning: 1, citing: 1 }
						},
						{
							id: id.sample,
							name: 'Sample & Co',
							own: false,
							before: { mentioning: 0, citing: 0 },
							after: { mentioning: 1, citing: 1 }
						}
					]
				}
			});
		});

		it('with no number before for a brand new in the save', async () => {
			await setUp();
			await storeAnswers(database.db, organisationId, [{ day: '2027-01-10', text: 'Demo.' }]);

			const saved = await saveAsReviewed([
				{
					edit: 'add-tracked-brand',
					id: randomUUID(),
					name: 'Demo Partners',
					nameVariants: ['Demo']
				}
			]);

			expect(saved.saved && saved.hits?.trackedBrands.at(-1)).toMatchObject({
				name: 'Demo Partners',
				before: null,
				after: { mentioning: 1, citing: 0 }
			});
		});
	});

	describe('says what else a save does', () => {
		it('the providers switched on whose settings change, which get a test call', async () => {
			await setUp();
			await saveAsReviewed(
				[
					{ edit: 'add-provider', provider: 'chatgpt', values: { ...claude, switchedOn: false } },
					{ edit: 'add-provider', provider: 'gemini', values: { ...claude, country: null } }
				],
				grace,
				at
			);

			const reviewed = await reviewOf(
				{ edit: 'provider', provider: 'claude', set: { effort: 'high' } },
				{ edit: 'provider', provider: 'chatgpt', set: { model: 'chatgpt-model-2' } },
				{ edit: 'provider', provider: 'gemini', set: { switchedOn: false } }
			);

			// With the settings to test, those after the save.
			expect(reviewed.testCalls).toEqual([{ provider: 'claude', ...claude, effort: 'high' }]);
		});

		it('stores when the providers a test call tested were tested, and the model that answered, and leaves the model they reported', async () => {
			await setUp();
			await database.db
				.update(providerSetting)
				.set({ reportedModel: 'claude-model-20261201' })
				.where(eq(providerSetting.organisationId, organisationId));
			const edits: Edit[] = [
				{ edit: 'provider', provider: 'claude', set: { model: 'claude-model-2' } },
				{ edit: 'add-provider', provider: 'chatgpt', values: { ...claude, switchedOn: false } }
			];
			const { fingerprint } = await reviewOf(...edits);

			const saved = await save(database.db, {
				organisationId,
				edits,
				providers,
				madeBy: ada,
				at: later,
				fingerprint,
				tested: [{ provider: 'claude', modelThatAnswered: 'claude-model-2-20270201' }]
			});

			expect(saved.saved).toBe(true);
			expect(await readProviderStatus(database.db, organisationId)).toEqual({
				claude: {
					reportedModel: 'claude-model-20261201',
					tested: { at: later, modelThatAnswered: 'claude-model-2-20270201' }
				},
				chatgpt: { reportedModel: null, tested: null }
			});
		});

		it('the calls a month before and after', async () => {
			await setUp();

			const reviewed = await reviewOf(
				{ edit: 'schedule', set: { timesAWeek: 4 } },
				{ edit: 'question', id: id.cheapest, set: { status: 'active' } },
				{ edit: 'add-provider', provider: 'gemini', values: { ...claude, country: null } }
			);

			expect(reviewed.callsAMonth).toEqual({
				before: { activeQuestions: 1, providersSwitchedOn: 1, timesAWeek: 2, calls: 9 },
				after: { activeQuestions: 2, providersSwitchedOn: 2, timesAWeek: 4, calls: 69 }
			});
		});
	});

	describe('saves as Settings does, after a test call to each provider switched on whose settings or key change', () => {
		const secret = 'a key secret of at least 32 characters';
		const keys: KeySource = { env: {}, secret };
		/** The question a fake provider's check asks. */
		const checkQuestion = 'What is the capital of the United Kingdom?';

		/** Reviews the edits, and saves them as Settings does, as the review was confirmed. */
		async function saveInSettings(
			edits: Edit[],
			called: Record<string, FakeProvider>,
			{ source = keys, confirmed = undefined as string | undefined } = {}
		) {
			const asked = { organisationId, edits, providers: called, keys: source };
			const fingerprint = confirmed ?? (await review(database.db, asked)).fingerprint;
			return saveWithTestCalls(database.db, { ...asked, madeBy: ada, at: later, fingerprint });
		}

		/** Saves the settings of most tests, and ChatGPT, switched off, with a key entered in Settings. */
		async function setUpWithChatgpt() {
			await setUp();
			const saved = await saveInSettings(
				[
					{ edit: 'add-provider', provider: 'chatgpt', values: { ...claude, switchedOn: false } },
					{ edit: 'api-key', provider: 'chatgpt', key: 'sk-proj-entered-earlier-1234' }
				],
				{ claude: new FakeProvider(), chatgpt: new FakeProvider() }
			);
			expect(saved.saved).toBe(true);
		}

		it('with the key entered in the draft, or else the key the provider has, and stores the model that answered', async () => {
			await setUpWithChatgpt();
			const called = { claude: new FakeProvider(), chatgpt: new FakeProvider() };
			called.claude.gives(
				checkQuestion,
				fakeAnswer({ modelThatAnswered: 'claude-model-20270201' })
			);

			const saved = await saveInSettings(
				[
					{ edit: 'api-key', provider: 'claude', key: 'sk-ant-entered-now-7f3a' },
					{ edit: 'provider', provider: 'chatgpt', set: { switchedOn: true } }
				],
				called
			);

			expect(saved.saved).toBe(true);
			expect(called.claude.asked.map((a) => a.apiKey)).toEqual(['sk-ant-entered-now-7f3a']);
			expect(called.chatgpt.asked.map((a) => a.apiKey)).toEqual(['sk-proj-entered-earlier-1234']);
			expect(await readProviderStatus(database.db, organisationId)).toEqual({
				claude: {
					reportedModel: null,
					tested: { at: later, modelThatAnswered: 'claude-model-20270201' }
				},
				chatgpt: { reportedModel: null, tested: { at: later, modelThatAnswered: 'claude-model' } }
			});
		});

		it('saving nothing where a test call fails, and giving the provider’s error, or the tool’s own failure as data', async () => {
			await setUpWithChatgpt();
			const called = { claude: new FakeProvider(), chatgpt: new FakeProvider() };
			called.claude.gives(checkQuestion, fakeFailure('HTTP 529: Overloaded', { retryable: true }));
			const edits: Edit[] = [
				{ edit: 'provider', provider: 'claude', set: { effort: 'high' } },
				{ edit: 'provider', provider: 'chatgpt', set: { switchedOn: true } }
			];

			// ChatGPT's key, sealed with the key secret before it changed, can't be read.
			const changed = { env: {}, secret: 'the key secret after it was changed, long enough' };
			const saved = await saveInSettings(edits, called, { source: changed });

			expect(saved).toMatchObject({
				saved: false,
				because: 'test-calls',
				failed: [
					{ provider: 'claude', ok: false, error: 'HTTP 529: Overloaded', retryable: true },
					{
						provider: 'chatgpt',
						ok: false,
						error:
							'The API key saved in Settings can’t be read, since the key secret has changed or is missing. Enter the key again in Settings.',
						own: { failure: 'unreadable-key' },
						retryable: false
					}
				]
			});
			expect(called.chatgpt.asked).toEqual([]);
			expect((await held()).providers.map((p) => [p.provider, p.effort, p.switchedOn])).toEqual([
				['claude', 'medium', true],
				['chatgpt', 'medium', false]
			]);
		});

		it('making no test call where the settings changed since the review, or the edits break a rule', async () => {
			await setUp();
			const called = { claude: new FakeProvider() };
			const edits: Edit[] = [{ edit: 'provider', provider: 'claude', set: { effort: 'high' } }];
			const { fingerprint } = await review(database.db, {
				organisationId,
				edits,
				providers: called
			});
			// Grace changes the effort meanwhile, so the change is no longer the one reviewed.
			await saveAsReviewed(
				[{ edit: 'provider', provider: 'claude', set: { effort: 'low' } }],
				grace
			);

			const outdated = await saveInSettings(edits, called, { confirmed: fingerprint });
			const breaking = await saveInSettings(
				[{ edit: 'provider', provider: 'claude', set: { model: '' } }],
				called
			);

			expect(outdated).toMatchObject({ saved: false, because: 'changed' });
			expect(breaking).toMatchObject({ saved: false, because: 'errors' });
			expect(called.claude.asked).toEqual([]);
		});
	});

	describe('takes an API key entered for a provider', () => {
		const secret = 'a key secret of at least 32 characters';
		const keys: KeySource = { env: {}, secret };
		const key = 'sk-ant-api03-entered-in-settings-7f3a';

		/** Reviews the edits, and saves them as the review was confirmed, with the keys' source. */
		async function saveWithKeys(edits: Edit[], source = keys): Promise<Saved> {
			const asked = { organisationId, edits, providers, keys: source };
			const { fingerprint } = await review(database.db, asked);
			return save(database.db, { ...asked, madeBy: ada, at: later, fingerprint });
		}

		it('sealed with the key secret, never in the settings, with no change record, and tested with a call', async () => {
			await setUp();
			const edits: Edit[] = [{ edit: 'api-key', provider: 'claude', key: ` ${key}\n` }];

			const reviewed = await review(database.db, { organisationId, edits, providers, keys });
			const saved = await saveWithKeys(edits);

			expect(reviewed.unrecorded).toEqual([
				{ change: 'api-key', provider: 'claude', lastFour: '7f3a' }
			]);
			expect(reviewed.records).toEqual([]);
			expect(reviewed.testCalls).toEqual([{ provider: 'claude', ...claude }]);
			expect(reviewed.errors).toEqual([]);
			expect(JSON.stringify(reviewed)).not.toContain(key);
			expect(saved.saved).toBe(true);
			expect(JSON.stringify(saved)).not.toContain(key);
			expect(JSON.stringify(await held())).not.toContain('7f3a');
			expect(await recordsAt()).toEqual([]);
			expect(await readKeyStatus(database.db, organisationId, keys, ['claude', 'chatgpt'])).toEqual(
				{
					claude: { from: 'settings', lastFour: '7f3a', savedAt: later, readable: true },
					chatgpt: { from: 'none' }
				}
			);
			expect(await lookUpKey(database.db, organisationId, 'claude', keys)).toEqual({
				ok: true,
				apiKey: key
			});
			const [{ sealedApiKey }] = await database.db
				.select({ sealedApiKey: providerSetting.sealedApiKey })
				.from(providerSetting)
				.where(eq(providerSetting.organisationId, organisationId));
			expect(sealedApiKey).not.toContain(key.slice(-8));
		});

		it('for a provider added with it, which is tested only where it is switched on', async () => {
			await setUp();
			const edits: Edit[] = [
				{ edit: 'add-provider', provider: 'chatgpt', values: { ...claude, switchedOn: false } },
				{ edit: 'api-key', provider: 'chatgpt', key: 'sk-proj-chatgpt-1234' }
			];

			const reviewed = await review(database.db, { organisationId, edits, providers, keys });
			const saved = await saveWithKeys(edits);

			expect(reviewed.testCalls).toEqual([]);
			expect(reviewed.unrecorded).toEqual([
				{ change: 'api-key', provider: 'chatgpt', lastFour: '1234' }
			]);
			expect(saved.saved).toBe(true);
			expect(await lookUpKey(database.db, organisationId, 'chatgpt', keys)).toEqual({
				ok: true,
				apiKey: 'sk-proj-chatgpt-1234'
			});
		});

		it('refusing an empty key, a key where `.env` has one, and any key with no key secret', async () => {
			await setUp();
			await saveAsReviewed(
				[{ edit: 'add-provider', provider: 'chatgpt', values: claude }],
				grace,
				at
			);
			const env = { AI_VISIBILITY_CHATGPT_API_KEY: 'sk-proj-in-env' };
			const edits: Edit[] = [
				{ edit: 'api-key', provider: 'claude', key: ' ' },
				{ edit: 'api-key', provider: 'chatgpt', key }
			];

			const withSecret = await saveWithKeys(edits, { env, secret });
			const withNone = await saveWithKeys([{ edit: 'api-key', provider: 'claude', key }], {
				env: {},
				secret: undefined
			});

			expect(withSecret).toMatchObject({ saved: false, because: 'errors' });
			expect(withSecret.review.errors).toEqual([
				{
					at: { item: 'provider', provider: 'claude' },
					field: 'apiKey',
					problem: { problem: 'empty' }
				},
				{
					at: { item: 'provider', provider: 'chatgpt' },
					field: 'apiKey',
					problem: { problem: 'key-in-env', variable: 'AI_VISIBILITY_CHATGPT_API_KEY' }
				}
			]);
			expect(withNone).toMatchObject({ saved: false, because: 'errors' });
			expect(withNone.review.errors).toEqual([
				{
					at: { item: 'provider', provider: 'claude' },
					field: 'apiKey',
					problem: { problem: 'no-key-secret' }
				}
			]);
			expect(await readKeyStatus(database.db, organisationId, keys, ['claude'])).toEqual({
				claude: { from: 'none' }
			});
		});
	});

	describe('tells whether edits were saved, as after a save whose answer was lost', () => {
		const secret = 'a key secret of at least 32 characters';
		const keys: KeySource = { env: {}, secret };

		/** Edits of every kind that a save can make again, or finds made: those it adds, changes, removes and archives, and a key. */
		const edits = (): Edit[] => [
			{ edit: 'organisation', set: { name: 'Example Group' } },
			{ edit: 'add-ending', ending: 's' },
			{ edit: 'schedule', set: { timesAWeek: 4 } },
			{ edit: 'add-provider', provider: 'chatgpt', values: { ...claude, switchedOn: false } },
			{ edit: 'api-key', provider: 'claude', key: 'sk-ant-api03-entered-in-settings-7f3a' },
			{ edit: 'add-group', id: randomUUID(), grouping: id.place, name: 'Bath' },
			{ edit: 'remove-group', id: id.york },
			{ edit: 'tracked-brand', id: id.sample, set: { name: 'Sample and Co' } },
			{
				edit: 'add-question',
				id: randomUUID(),
				text: 'Which firm answers quickest?',
				status: 'active',
				groups: []
			},
			{
				edit: 'reword-question',
				id: id.cheapest,
				newId: randomUUID(),
				text: 'Which firm in York is cheapest?'
			},
			{ edit: 'order', trackedBrands: [id.sample, id.example] }
		];

		/** Whether the edits were saved, with the keys' source. */
		const whetherSaved = (asked: Edit[], source = keys) =>
			wereSaved(database.db, { organisationId, edits: asked, providers, keys: source });

		/** Saves the edits as Settings does, with the keys' source. */
		async function saveWithKeys(asked: Edit[], source = keys): Promise<void> {
			const request = { organisationId, edits: asked, providers, keys: source };
			const { fingerprint } = await review(database.db, request);
			const saved = await save(database.db, { ...request, madeBy: ada, at: later, fingerprint });
			expect(saved.saved).toBe(true);
		}

		it('where the review finds none of their changes left to make', async () => {
			await setUp();
			const asked = edits();

			const before = await whetherSaved(asked);
			await saveWithKeys(asked);
			const after = await whetherSaved(asked);

			expect(before.saved).toBe(false);
			expect(before).toMatchObject({
				review: { unrecorded: expect.arrayContaining([{ change: 'order' }]) }
			});
			expect(after).toEqual({ saved: true });
		});

		it('but not where any is left, as where another change was saved meanwhile', async () => {
			await setUp();
			const asked = edits();
			await saveWithKeys(asked);
			await saveWithKeys([{ edit: 'schedule', set: { timesAWeek: 3 } }]);

			const found = await whetherSaved(asked);

			expect(found.saved).toBe(false);
			expect(found).toMatchObject({
				review: { records: [{ kind: 'schedule', change: 'times-a-week', before: 3, after: 4 }] }
			});
		});

		it('with a key entered left to make unless it is the key stored', async () => {
			await setUp();
			const entered: Edit[] = [{ edit: 'api-key', provider: 'claude', key: ' sk-ant-first-1234\n' }];
			const another: Edit[] = [{ edit: 'api-key', provider: 'claude', key: 'sk-ant-second-1234' }];
			await saveWithKeys(entered);

			expect(await whetherSaved(entered)).toEqual({ saved: true });
			expect((await whetherSaved(another)).saved).toBe(false);
			// A key stored that can't be read, since the key secret has changed, is not the key entered.
			const changed = { env: {}, secret: 'the key secret after it was changed, long enough' };
			expect((await whetherSaved(entered, changed)).saved).toBe(false);
		});
	});

	describe('checks the settings by the import’s rules', () => {
		it('giving each error at its item and field, and saving nothing', async () => {
			await setUp();
			id.bath = randomUUID();
			const edits: Edit[] = [
				{
					edit: 'organisation',
					set: {
						name: ' ',
						timeZone: 'Europe/Gothenburg',
						measurementStart: '2027-02-30'
					}
				},
				{ edit: 'add-ending', ending: 'S' },
				{ edit: 'add-ending', ending: "'s" },
				{ edit: 'schedule', set: { timesAWeek: 8, timeOfDay: '6am' } },
				{ edit: 'add-provider', provider: 'eliza', values: claude },
				{ edit: 'add-provider', provider: 'claude', values: claude },
				{
					edit: 'add-provider',
					provider: 'gemini',
					values: { ...claude, model: '', longestAnswer: 0 }
				},
				{ edit: 'add-grouping', id: id.area, name: 'Channel' },
				{ edit: 'grouping', id: id.place, set: { name: 'Area' } },
				{ edit: 'add-group', id: id.bath, grouping: id.place, name: 'Accounting' },
				{ edit: 'tracked-brand', id: id.sample, set: { name: 'Example Ltd' } },
				{ edit: 'remove-name-variant', trackedBrand: id.sample, nameVariant: 'Sample & Co' },
				{ edit: 'add-domain', id: id.exampleCom, trackedBrand: id.sample, name: 'x', pattern: '' },
				{ edit: 'domain', id: id.exampleCom, set: { pattern: '(' } },
				{ edit: 'question', id: id.best, set: { groups: { [id.area]: id.leeds } } },
				{ edit: 'add-question', id: 'not-an-id', text: 'Who?', status: 'active', groups: [] },
				{ edit: 'reword-question', id: id.cheapest, newId: id.best, text: 'Who is cheap?' }
			];

			const reviewed = await reviewOf(...edits);
			const saved = await saveAsReviewed(edits);

			expect(reviewed.errors).toEqual([
				{
					at: { item: 'provider', provider: 'eliza' },
					field: 'provider',
					problem: {
						problem: 'unknown-provider',
						provider: 'eliza',
						providers: ['claude', 'chatgpt', 'gemini']
					}
				},
				{
					at: { item: 'provider', provider: 'claude' },
					field: 'provider',
					problem: { problem: 'provider-added', provider: 'claude' }
				},
				{ at: { item: 'grouping', id: id.area }, field: 'id', problem: { problem: 'id' } },
				{ at: { item: 'domain', id: id.exampleCom }, field: 'id', problem: { problem: 'id' } },
				{
					at: { item: 'question', id: id.best },
					field: 'groups',
					problem: { problem: 'group-of-another-grouping' }
				},
				{ at: { item: 'question', id: 'not-an-id' }, field: 'id', problem: { problem: 'id' } },
				{ at: { item: 'question', id: id.best }, field: 'id', problem: { problem: 'id' } },
				{ at: { item: 'organisation' }, field: 'name', problem: { problem: 'empty' } },
				{ at: { item: 'organisation' }, field: 'timeZone', problem: { problem: 'time-zone' } },
				{
					at: { item: 'organisation' },
					field: 'endings',
					problem: { problem: 'ending', ending: "'s" }
				},
				{
					at: { item: 'organisation' },
					field: 'endings',
					problem: { problem: 'ending-twice', ending: 's' }
				},
				{ at: { item: 'organisation' }, field: 'measurementStart', problem: { problem: 'day' } },
				{ at: { item: 'schedule' }, field: 'timesAWeek', problem: { problem: 'times-a-week' } },
				{ at: { item: 'schedule' }, field: 'timeOfDay', problem: { problem: 'time-of-day' } },
				{
					at: { item: 'provider', provider: 'gemini' },
					field: 'model',
					problem: { problem: 'empty' }
				},
				{
					at: { item: 'provider', provider: 'gemini' },
					field: 'longestAnswer',
					problem: { problem: 'longest-answer' }
				},
				{
					at: { item: 'provider', provider: 'gemini' },
					problem: { problem: 'takes-no-country', provider: 'Gemini' }
				},
				{
					at: { item: 'grouping', id: id.place },
					field: 'name',
					problem: { problem: 'name-taken', name: 'Area' }
				},
				{
					at: { item: 'group', id: id.bath },
					field: 'name',
					problem: { problem: 'name-taken', name: 'Accounting' }
				},
				{
					at: { item: 'domain', id: id.exampleCom },
					field: 'pattern',
					problem: {
						problem: 'pattern',
						reason: 'Invalid regular expression: /(/u: Unterminated group'
					}
				},
				{
					at: { item: 'tracked-brand', id: id.sample },
					field: 'name',
					problem: { problem: 'name-taken', name: 'Example Ltd' }
				},
				{
					at: { item: 'tracked-brand', id: id.sample },
					field: 'nameVariants',
					problem: { problem: 'no-name-variants' }
				}
			]);
			expect(saved).toMatchObject({ saved: false, because: 'errors' });
			expect(await recordsAt()).toEqual([]);
		});

		it('of names unique among the groups of all groupings, and groupings with a group', async () => {
			await setUp();

			const reviewed = await reviewOf(
				{ edit: 'add-group', id: randomUUID(), grouping: id.place, name: 'Accounting' },
				{ edit: 'remove-group', id: id.accounting },
				{ edit: 'remove-group', id: id.payroll },
				{
					edit: 'add-domain',
					id: randomUUID(),
					trackedBrand: id.example,
					name: 'https://example.org/',
					pattern: '^'
				}
			);

			expect(reviewed.errors.map((e) => [e.at.item, e.field, e.problem.problem])).toEqual([
				['grouping', 'groups', 'no-groups'],
				['domain', 'name', 'domain']
			]);
		});
	});
});
