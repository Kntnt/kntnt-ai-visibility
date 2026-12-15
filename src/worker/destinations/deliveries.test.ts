import { and, eq, sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, onTestFinished } from 'vitest';
import type { ChangeData, ChangeKind, Changes } from '#lib/change-records.ts';
import { recordChanges } from '#lib/server/change-records.ts';
import * as tables from '#lib/server/db/schema.ts';
import { listDestinations, sendEverythingAgain } from '#lib/server/destinations.ts';
import { exportFile } from '#lib/server/exports.ts';
import { startCollection, type Collection } from '#test/collection.ts';
import { connectDestination, type Connecting } from '#test/deliveries.ts';
import { answer, failure } from '#test/fake-provider.ts';
import { startReceiver, type Receiver } from '#test/receiver.ts';
import { brand, domain, grouping, provider, question, settingsFile } from '#test/settings-file.ts';
import { run } from '../commands/run.ts';
import { send } from './send.ts';

// The deliveries, as a receiver at a destination gets them: each complete day
// from the destination's first day, in order, signed with its secret. The
// worker runs in the test's process on the test's clock, with fake providers,
// and the fake receiver stands in for the receiver, on the machine's own
// loopback address, which the tests' workers allow.

const keySecret = 'a key secret of at least 32 characters, for the deliveries';

let collection: Collection;
let receiver: Receiver;

beforeEach(async () => {
	// A Monday, before the day's run in London, which is on UTC in winter.
	collection = await startCollection({
		now: '2027-01-04T05:00:00Z',
		env: { AI_VISIBILITY_KEY_SECRET: keySecret }
	});
	receiver = await startReceiver();
});
// The worker first, so that it sends nothing more, and then the receiver,
// which fails the test where a body it took doesn't match the JSON Schema of
// a delivery.
afterEach(async () => {
	await collection.stop();
	await receiver.stop();
});

/** Connects a destination at a fake receiver, the test's own unless given, as Destinations adds one, and gives its id and secret. */
function connect(connecting: Omit<Connecting, 'at'> & { at?: Receiver }) {
	return connectDestination(collection, keySecret, { at: receiver, ...connecting });
}

/** Lets the worker plan, as it does every minute, and work every job that is due. */
async function aMinutePasses(): Promise<void> {
	await collection.plan();
	await collection.work();
}

/** Sets the clock to the time, given in UTC, and lets a minute pass. */
async function at(time: string): Promise<void> {
	await collection.clock.setTime(time);
	await aMinutePasses();
}

/** The bodies of the deliveries a receiver has taken, the test's own unless given, each checked against the secret. */
function bodies(secret: string, at = receiver): Record<string, unknown>[] {
	return at.deliveries(secret).map(({ body }) => body as Record<string, unknown>);
}

/** The days of the deliveries a receiver has taken, the test's own unless given, each checked against the secret, with why each was sent. */
function deliveredDays(secret: string, at = receiver): string[] {
	return at.deliveries(secret).map(({ body }) => {
		const { kind, day } = body as { kind: string; day: string };
		return `${kind} ${day}`;
	});
}

describe('a destination switched on', () => {
	beforeEach(() =>
		collection.importSettings(settingsFile({}, provider('claude'), question('Which firm is best?')))
	);

	it('gets each complete day from its first day, in order, also those with no answers, and not today', async () => {
		const { secret } = await connect({ firstDay: '2027-01-01' });

		// Wednesday, after the day's run has started.
		await at('2027-01-06T10:00:00Z');

		expect(deliveredDays(secret)).toEqual([
			'day 2027-01-01',
			'day 2027-01-02',
			'day 2027-01-03',
			'day 2027-01-04',
			'day 2027-01-05'
		]);
	});

	it('takes turns with the other destinations catching up, so that none waits for another to catch up', async () => {
		// More destinations than the worker delivers to at once, each three days behind.
		const receivers = await Promise.all(Array.from({ length: 5 }, () => startReceiver()));
		onTestFinished(async () => {
			await Promise.all(receivers.map((r) => r.stop()));
		});
		for (const [i, at] of receivers.entries()) {
			await connect({ name: `Warehouse ${i + 1}`, firstDay: '2027-01-01', at });
		}
		// Each destination's job delivers a day, and then gives way to those waiting.
		collection.context.deliveryTurn = 0;

		await at('2027-01-04T10:00:00Z');

		const places = receivers.map((r) => r.received.map(({ place }) => place));
		expect(places.map((p) => p.length)).toEqual([3, 3, 3, 3, 3]);
		const firsts = places.map(([first]) => first);
		const thirds = places.map(([, , third]) => third);
		expect(Math.max(...firsts)).toBeLessThan(Math.min(...thirds));
	});

	it('gets its day even when the runs cannot be planned', async () => {
		const { secret } = await connect({ firstDay: '2027-01-04' });
		await at('2027-01-04T06:00:00Z');
		await collection.database.db.execute(sql`
			create function refuse_run() returns trigger language plpgsql as $$
				begin raise exception 'refused by the test'; end
			$$;
			create trigger refuse_run before insert on run execute function refuse_run();
		`);

		// The day's run is due, and fails to start.
		await at('2027-01-05T10:00:00Z');

		expect(deliveredDays(secret)).toEqual(['day 2027-01-04']);
	});

	it('gets a day once it has passed in the organisation’s time zone', async () => {
		const { secret } = await connect({ firstDay: '2027-01-04' });
		await at('2027-01-04T06:00:00Z');
		await collection.work();

		await at('2027-01-04T23:59:00Z');
		expect(deliveredDays(secret)).toEqual([]);

		await at('2027-01-05T00:00:00Z');
		expect(deliveredDays(secret)).toEqual(['day 2027-01-04']);
	});

	it('gets a day only once all its runs have ended', async () => {
		const { secret } = await connect({ firstDay: '2027-01-04' });
		collection.providers.claude.gives('Which firm is best?', failure('busy', { retryable: true }));
		await at('2027-01-04T06:00:00Z');

		// The call is tried again once the worker plans, after midnight, and
		// its run ends; the day goes when it next plans.
		await at('2027-01-05T00:30:00Z');
		expect(deliveredDays(secret)).toEqual([]);

		await aMinutePasses();
		expect(deliveredDays(secret)).toEqual(['day 2027-01-04']);
		expect(bodies(secret)[0].answers).toHaveLength(1);
	});

	it('gets a day only once all its answers are analysed', async () => {
		const { secret } = await connect({ firstDay: '2027-01-04' });
		await collection.breakAnalysis();
		await at('2027-01-04T06:00:00Z');

		await at('2027-01-05T00:30:00Z');
		expect(deliveredDays(secret)).toEqual([]);

		// The planner starts the analysis, and the day goes when it next plans.
		await collection.mendAnalysis();
		await aMinutePasses();
		expect(deliveredDays(secret)).toEqual([]);
		await aMinutePasses();
		expect(deliveredDays(secret)).toEqual(['day 2027-01-04']);
	});

	it('gets nothing while it is switched off, and goes on where it stopped when switched on', async () => {
		const { id, secret } = await connect({ firstDay: '2027-01-01' });
		await at('2027-01-03T10:00:00Z');
		const switched = (on: boolean) =>
			collection.database.db
				.update(tables.destination)
				.set({ switchedOn: on })
				.where(eq(tables.destination.id, id));

		await switched(false);
		await at('2027-01-06T10:00:00Z');
		expect(deliveredDays(secret)).toEqual(['day 2027-01-01', 'day 2027-01-02']);

		await switched(true);
		await aMinutePasses();
		expect(deliveredDays(secret)).toEqual([
			'day 2027-01-01',
			'day 2027-01-02',
			'day 2027-01-03',
			'day 2027-01-04',
			'day 2027-01-05'
		]);
	});

	it('gets the same delivery, with the same id, again after its receiver refused it, while another destination waits for none', async () => {
		const { secret } = await connect({ firstDay: '2027-01-03' });
		const another = await startReceiver();
		onTestFinished(() => another.stop());
		const working = await connect({ name: 'Archive', firstDay: '2027-01-03', at: another });
		receiver.answerWith({ status: 500 });

		await at('2027-01-06T10:00:00Z');
		expect(deliveredDays(secret)).toEqual(['day 2027-01-03']);
		expect(deliveredDays(working.secret, another)).toEqual([
			'day 2027-01-03',
			'day 2027-01-04',
			'day 2027-01-05'
		]);

		// Tried again once the pause after its first attempt, a minute, has passed.
		receiver.answerWith({ status: 204 });
		await at('2027-01-06T10:01:00Z');
		const deliveries = receiver.deliveries(secret);
		expect(deliveredDays(secret)).toEqual([
			'day 2027-01-03',
			'day 2027-01-03',
			'day 2027-01-04',
			'day 2027-01-05'
		]);
		const ids = deliveries.map(({ id }) => id);
		expect(ids[1]).toBe(ids[0]);
		expect(new Set(ids).size).toBe(3);
		// Each destination's deliveries have ids of their own.
		const others = another.deliveries(working.secret).map(({ id }) => id);
		expect(others.filter((id) => ids.includes(id))).toEqual([]);
	});
});

describe('everything sent again from a day', () => {
	/** The id of the organisation, Example Ltd. */
	async function organisationId(): Promise<string> {
		const [{ id }] = await collection.database.db
			.select({ id: tables.organisation.id })
			.from(tables.organisation)
			.where(eq(tables.organisation.slug, 'example'));
		return id;
	}

	/** Sends everything to the destination again from the day, as Destinations does, and gives what came of it. */
	async function sendAgain(id: string, from: string) {
		return sendEverythingAgain(collection.database.db, {
			organisationId: await organisationId(),
			by: { id: 'user', name: 'Grace Hopper' },
			at: new Date(collection.clock.now()),
			id,
			from
		});
	}

	/** The deliveries the receiver has taken, each checked against the secret, with why each was sent, its day and its id. */
	function deliveries(secret: string): { delivered: string; id: string }[] {
		return receiver.deliveries(secret).map(({ id, body }) => {
			const { kind, day } = body as { kind: string; day: string };
			return { delivered: `${kind} ${day}`, id };
		});
	}

	// Answers on Monday and Tuesday, and a destination from Tuesday, which has
	// got Tuesday by Wednesday morning.
	let destination: { id: string; secret: string };
	beforeEach(async () => {
		await collection.importSettings(
			settingsFile({}, provider('claude'), question('Which firm is best?'))
		);
		await at('2027-01-04T06:00:00Z');
		destination = await connect({ firstDay: '2027-01-05' });
		await at('2027-01-05T06:00:00Z');
		await at('2027-01-06T05:00:00Z');
		expect(deliveredDays(destination.secret)).toEqual(['day 2027-01-05']);
	});

	it('sends each day from the day chosen, as again where it was sent before and as day where not, each with an id of its own', async () => {
		const { id, secret } = destination;
		await collection.clock.setTime('2027-01-06T09:00:00Z');

		expect(await sendAgain(id, '2027-01-04')).toEqual({ status: 'set back' });
		const [shown] = await listDestinations(
			collection.database.db,
			await organisationId(),
			keySecret,
			new Date(collection.clock.now())
		);
		expect(shown).toMatchObject({
			firstDay: '2027-01-05',
			lastDay: null,
			daysWaiting: 2,
			changedBy: 'Grace Hopper'
		});
		await aMinutePasses();

		expect(deliveredDays(secret)).toEqual(['day 2027-01-05', 'day 2027-01-04', 'again 2027-01-05']);
		expect(new Set(deliveries(secret).map(({ id }) => id)).size).toBe(3);
		const [again] = bodies(secret).slice(2);
		expect((again.answers as unknown[]).length).toBe(1);
		await aMinutePasses();
		expect(deliveredDays(secret)).toHaveLength(3);
	});

	it('is refused from a day before the first day with an answer, or after the next day to deliver', async () => {
		const { id, secret } = destination;

		expect(await sendAgain(id, '2027-01-03')).toEqual({
			status: 'too early',
			earliest: '2027-01-04'
		});
		expect(await sendAgain(id, '2027-01-07')).toEqual({
			status: 'too late',
			latest: '2027-01-06'
		});
		expect(await sendAgain('7f1c1d4e-0000-4000-8000-000000000000', '2027-01-05')).toEqual({
			status: 'gone'
		});
		await aMinutePasses();
		expect(deliveredDays(secret)).toEqual(['day 2027-01-05']);

		// From the next day itself, nothing is sent again, and nothing is skipped.
		await collection.clock.setTime('2027-01-07T00:30:00Z');
		expect(await sendAgain(id, '2027-01-06')).toEqual({ status: 'set back' });
		await aMinutePasses();
		expect(deliveredDays(secret)).toEqual(['day 2027-01-05', 'day 2027-01-06']);
	});

	it('while a delivery fails, sets it aside, and sends at once a delivery of its own', async () => {
		const { id, secret } = destination;
		receiver.answerWith({ status: 500 });
		await at('2027-01-07T00:30:00Z');
		const [failed] = deliveries(secret).slice(1);
		expect(failed.delivered).toBe('day 2027-01-06');

		receiver.answerWith({ status: 204 });
		await collection.clock.setTime('2027-01-07T00:30:20Z');
		expect(await sendAgain(id, '2027-01-05')).toEqual({ status: 'set back' });
		await aMinutePasses();

		const sent = deliveries(secret).slice(2);
		expect(sent.map(({ delivered }) => delivered)).toEqual(['again 2027-01-05', 'day 2027-01-06']);
		expect(sent.map(({ id }) => id)).not.toContain(failed.id);
	});
});

describe('a day’s delivery', () => {
	const examplePattern = '^https://(www\\.)?example\\.com/';
	const samplePattern = '^https://sample\\.example/';

	/** The settings, with the competitor of the name given, by the id given, which renames it. */
	const held = (sample: { name: string; id?: string } = { name: 'Sample Group' }) =>
		settingsFile(
			{},
			domain('example.com', examplePattern),
			provider('claude'),
			provider('chatgpt'),
			grouping('Area', ['Law', 'Tax']),
			brand(sample.name, ['Sample Group', 'Sample'], { id: sample.id }),
			domain('sample.example', samplePattern),
			question('Which firm is best?', 'groups = ["Law"]'),
			question('Who is cheapest?', 'paused = true\ngroups = ["Tax"]')
		);

	/** The ids that the tool gave the settings' items, each by its name or text. */
	async function storedIds() {
		const { db } = collection.database;
		const byName = (rows: { id: string; name: string }[]) =>
			Object.fromEntries(rows.map(({ name, id }) => [name, id]));
		const questions = await db
			.select({ id: tables.question.id, name: tables.question.text })
			.from(tables.question);
		return {
			trackedBrand: byName(
				await db
					.select({ id: tables.trackedBrand.id, name: tables.trackedBrand.name })
					.from(tables.trackedBrand)
			),
			domain: byName(
				await db.select({ id: tables.domain.id, name: tables.domain.name }).from(tables.domain)
			),
			grouping: byName(
				await db
					.select({ id: tables.grouping.id, name: tables.grouping.name })
					.from(tables.grouping)
			),
			group: byName(
				await db.select({ id: tables.group.id, name: tables.group.name }).from(tables.group)
			),
			question: byName(questions)
		};
	}

	let secret: string;

	// Monday 4 January: the scheduled run at 06:00, where ChatGPT's call fails,
	// and a run by hand at 07:00.
	beforeEach(async () => {
		await collection.importSettings(held());
		({ secret } = await connect({ firstDay: '2027-01-04' }));
		collection.providers.claude.gives(
			'Which firm is best?',
			answer({
				text: 'Example Ltd is best, and then Sample.',
				sourceReferences: [
					{
						title: 'Advice',
						url: 'https://search.example/redirect/1',
						redirect: { followed: true, finalUrl: 'https://sample.example/advice' }
					}
				],
				rawResponses: [{ said: 'a raw response' }]
			})
		);
		collection.providers.chatgpt.gives(
			'Which firm is best?',
			failure('refused'),
			answer({
				text: 'Example Ltd.',
				sourceReferences: [{ title: null, url: 'https://www.example.com/' }]
			})
		);
		await at('2027-01-04T06:00:00Z');
		await collection.work();
		await collection.clock.setTime('2027-01-04T07:00:00Z');
		await collection.command(run);
		await collection.work();
	});

	it('gives the organisation, the day, and the settings as they are when it is sent', async () => {
		// Renamed the day after, before the day is delivered.
		const stored = await storedIds();
		await collection.clock.setTime('2027-01-05T00:10:00Z');
		await collection.importSettings(
			held({ name: 'Sample & Co', id: stored.trackedBrand['Sample Group'] })
		);

		await at('2027-01-05T00:30:00Z');

		const [delivered] = bodies(secret);
		expect(delivered).toMatchObject({
			version: 1,
			kind: 'day',
			organisation: {
				slug: 'example',
				name: 'Example Ltd',
				timeZone: 'Europe/London',
				measurementStart: null
			},
			day: '2027-01-04'
		});
		expect(delivered.settings).toEqual({
			trackedBrands: [
				{
					id: stored.trackedBrand['Example Ltd'],
					name: 'Example Ltd',
					own: true,
					nameVariants: ['Example Ltd'],
					domains: [
						{
							id: stored.domain['example.com'],
							name: 'example.com',
							pattern: examplePattern
						}
					]
				},
				{
					id: stored.trackedBrand['Sample Group'],
					name: 'Sample & Co',
					own: false,
					nameVariants: ['Sample', 'Sample Group'],
					domains: [
						{
							id: stored.domain['sample.example'],
							name: 'sample.example',
							pattern: samplePattern
						}
					]
				}
			],
			groupings: [
				{
					id: stored.grouping.Area,
					name: 'Area',
					groups: [
						{ id: stored.group.Law, name: 'Law' },
						{ id: stored.group.Tax, name: 'Tax' }
					]
				}
			],
			questions: [
				{
					id: stored.question['Which firm is best?'],
					text: 'Which firm is best?',
					status: 'active',
					groups: [stored.group.Law]
				},
				{
					id: stored.question['Who is cheapest?'],
					text: 'Who is cheapest?',
					status: 'paused',
					groups: [stored.group.Tax]
				}
			]
		});
	});

	it('gives the day’s daily counts, which equal those of the daily counts file for the day', async () => {
		await at('2027-01-05T00:30:00Z');

		const stored = await storedIds();
		const question = stored.question['Which firm is best?'];
		const [example, sample] = [
			stored.trackedBrand['Example Ltd'],
			stored.trackedBrand['Sample Group']
		];
		const [delivered] = bodies(secret);
		expect(delivered.dailyCounts).toEqual([
			{
				provider: 'claude',
				questionId: question,
				trackedBrandId: example,
				answers: 2,
				mentions: 1,
				citations: 0,
				exposures: 1
			},
			{
				provider: 'claude',
				questionId: question,
				trackedBrandId: sample,
				answers: 2,
				mentions: 1,
				citations: 1,
				exposures: 1
			},
			{
				provider: 'chatgpt',
				questionId: question,
				trackedBrandId: example,
				answers: 1,
				mentions: 1,
				citations: 1,
				exposures: 1
			},
			{
				provider: 'chatgpt',
				questionId: question,
				trackedBrandId: sample,
				answers: 1,
				mentions: 0,
				citations: 0,
				exposures: 0
			}
		]);

		const [{ id: organisationId }] = await collection.database.db
			.select({ id: tables.organisation.id })
			.from(tables.organisation);
		const file = await exportFile(collection.database.db, {
			organisationId,
			period: { first: '2027-01-04', last: '2027-01-04' },
			file: 'daily-counts',
			madeAt: new Date(collection.clock.now())
		});
		const headings = file.columns.map(({ heading }) => heading);
		const rows: Record<string, unknown>[] = [];
		for await (const page of file.pages) {
			for (const cells of page) {
				const row = Object.fromEntries(headings.map((heading, i) => [heading, cells[i]]));
				rows.push({
					provider: row.provider,
					questionId: row['question id'],
					trackedBrandId: row['tracked brand id'],
					answers: row.answers,
					mentions: row.mentions,
					citations: row.citations,
					exposures: row.exposures
				});
			}
		}
		expect(delivered.dailyCounts).toEqual(rows);
	});

	it('gives the day’s change records, with who made them and when, their data and their words in English', async () => {
		await collection.clock.setTime('2027-01-05T09:00:00Z');
		await collection.importSettings(
			held().replace(
				'name_variants = ["Example Ltd"]',
				'name_variants = ["Example Ltd", "Example"]'
			)
		);

		await at('2027-01-06T00:30:00Z');

		const [monday, tuesday] = bodies(secret);
		expect(tuesday).toMatchObject({ day: '2027-01-05' });
		expect(tuesday.changeRecords).toEqual([
			{
				recordedAt: '2027-01-05T09:00:00.000Z',
				madeBy: { by: 'import' },
				kind: 'tracked-brand',
				change: 'name-variant-added',
				item: { trackedBrand: 'Example Ltd' },
				before: null,
				after: 'Example',
				words: 'Name variant added to Example Ltd: "Example".'
			}
		]);
		// The first import's, made on the Monday.
		const records = monday.changeRecords as Record<string, unknown>[];
		expect(records.length).toBeGreaterThan(1);
		expect(new Set(records.map(({ recordedAt }) => recordedAt))).toEqual(
			new Set(['2027-01-04T05:00:00.000Z'])
		);
		expect(records).toContainEqual({
			recordedAt: '2027-01-04T05:00:00.000Z',
			madeBy: { by: 'import' },
			kind: 'question',
			change: 'added',
			item: { question: 'Which firm is best?' },
			before: null,
			after: { status: 'active', groups: ['Law'] },
			words: expect.stringContaining('Which firm is best?') as string
		});
	});

	/** The ids of the answer of the provider in the run started so, and of its call. */
	async function answerOf(provider: string, trigger: 'schedule' | 'hand') {
		const [found] = await collection.database.db
			.select({ id: tables.answer.id, callId: tables.call.id })
			.from(tables.answer)
			.innerJoin(tables.call, eq(tables.call.id, tables.answer.callId))
			.innerJoin(tables.run, eq(tables.run.id, tables.call.runId))
			.where(and(eq(tables.call.provider, provider), eq(tables.run.trigger, trigger)));
		return found;
	}

	it('gives every answer of the day, with its hits, and never a raw response or a failed call', async () => {
		await at('2027-01-05T00:30:00Z');

		const stored = await storedIds();
		const [example, sample] = [
			stored.trackedBrand['Example Ltd'],
			stored.trackedBrand['Sample Group']
		];
		const asked = {
			questionId: stored.question['Which firm is best?'],
			finishReason: 'stop',
			askedAs: 'Which firm is best?',
			counts: true
		};
		const settings = { effort: 'medium', webSearch: true, country: 'GB', longestAnswer: 16000 };
		const [delivered] = bodies(secret);
		const answers = delivered.answers as { askedAt: string }[];
		expect(answers).toHaveLength(3);
		expect(answers.map(({ askedAt }) => askedAt)).toEqual([
			'2027-01-04T06:00:00.000Z',
			'2027-01-04T07:00:00.000Z',
			'2027-01-04T07:00:00.000Z'
		]);
		expect(answers).toEqual(
			expect.arrayContaining([
				{
					...(await answerOf('claude', 'schedule')),
					...asked,
					trigger: 'schedule',
					askedAt: '2027-01-04T06:00:00.000Z',
					provider: 'claude',
					modelAskedFor: 'claude-model',
					modelThatAnswered: 'claude-model',
					settings,
					text: 'Example Ltd is best, and then Sample.',
					sourceReferences: [
						{
							title: 'Advice',
							url: 'https://search.example/redirect/1',
							redirect: { followed: true, finalUrl: 'https://sample.example/advice' }
						}
					],
					hits: [
						{ kind: 'mention', trackedBrandId: example, nameVariant: 'Example Ltd' },
						{ kind: 'mention', trackedBrandId: sample, nameVariant: 'Sample' },
						{
							kind: 'citation',
							trackedBrandId: sample,
							domainId: stored.domain['sample.example'],
							address: 'https://sample.example/advice'
						}
					]
				},
				{
					...(await answerOf('claude', 'hand')),
					...asked,
					trigger: 'hand',
					askedAt: '2027-01-04T07:00:00.000Z',
					provider: 'claude',
					modelAskedFor: 'claude-model',
					modelThatAnswered: 'claude-model',
					settings,
					text: 'An answer to "Which firm is best?".',
					sourceReferences: [],
					hits: []
				},
				{
					...(await answerOf('chatgpt', 'hand')),
					...asked,
					trigger: 'hand',
					askedAt: '2027-01-04T07:00:00.000Z',
					provider: 'chatgpt',
					modelAskedFor: 'chatgpt-model',
					modelThatAnswered: 'chatgpt-model',
					settings,
					text: 'Example Ltd.',
					sourceReferences: [{ title: null, url: 'https://www.example.com/' }],
					hits: [
						{ kind: 'mention', trackedBrandId: example, nameVariant: 'Example Ltd' },
						{
							kind: 'citation',
							trackedBrandId: example,
							domainId: stored.domain['example.com'],
							address: 'https://www.example.com/'
						}
					]
				}
			])
		);
		expect(receiver.received[0].body).not.toContain('a raw response');
		expect(receiver.received[0].body).not.toContain('refused');
	});

	it('leaves the answers out where the destination doesn’t get them', async () => {
		const another = await startReceiver();
		onTestFinished(() => another.stop());
		const countsOnly = await connect({
			name: 'Counts only',
			firstDay: '2027-01-04',
			getsAnswers: false,
			at: another
		});

		await at('2027-01-05T00:30:00Z');

		const [delivered] = bodies(countsOnly.secret, another);
		expect(delivered).toMatchObject({ day: '2027-01-04' });
		expect(delivered.dailyCounts).toHaveLength(4);
		expect(delivered).not.toHaveProperty('answers');
		expect(another.received[0].body).not.toContain('Example Ltd is best');
		expect(bodies(secret)[0].answers).toHaveLength(3);
	});

	it('says that an answer before the measurement start doesn’t count, and counts none of them', async () => {
		await collection.clock.setTime('2027-01-04T12:00:00Z');
		await collection.importSettings(
			held().replace(
				'time_zone = "Europe/London"',
				'time_zone = "Europe/London"\nmeasurement_start = "2027-01-05"'
			)
		);

		await at('2027-01-05T00:30:00Z');

		const [delivered] = bodies(secret);
		expect(delivered.organisation).toMatchObject({ measurementStart: '2027-01-05' });
		expect(delivered.dailyCounts).toEqual([]);
		const answers = delivered.answers as { counts: boolean }[];
		expect(answers.map(({ counts }) => counts)).toEqual([false, false, false]);
	});
});

// The JSON Schema of a delivery, docs/delivery.schema.json, against which the
// fake receiver checks every body it takes, so that every test of the
// deliveries fails where a body and the schema disagree.
describe('the JSON Schema of a delivery', () => {
	beforeEach(() =>
		collection.importSettings(settingsFile({}, provider('claude'), question('Which firm is best?')))
	);

	const item = {
		provider: { provider: 'claude' },
		grouping: { grouping: 'Area' },
		group: { grouping: 'Area', group: 'Law' },
		trackedBrand: { trackedBrand: 'Sample Group' },
		domain: { trackedBrand: 'Sample Group', domain: 'sample.example' },
		question: { question: 'Which firm is best?' },
		questionInGrouping: { question: 'Which firm is best?', grouping: 'Area' }
	};

	/**
	 * A change of every kind, as the code stores it, by what changed. The
	 * table is typed so that a kind of change missing here fails the type
	 * check, and a kind of change that the schema lacks fails the test.
	 */
	const everyChange: { [K in ChangeKind]: { [C in keyof Changes[K]]: Changes[K][C] } } = {
		schedule: {
			set: { after: { timesAWeek: 2, timeOfDay: '06:00', timeZone: 'Europe/London' } },
			'times-a-week': { before: 2, after: 3 },
			'time-of-day': { before: '06:00', after: '07:30' },
			'time-zone': { before: 'Europe/London', after: 'Europe/Dublin' }
		},
		endings: {
			set: { after: [] },
			changed: { before: ['s'], after: ['es', 's'] }
		},
		'measurement-start': {
			set: { after: '2027-01-01' },
			moved: { before: '2027-01-01', after: '2027-01-04' },
			removed: { before: '2027-01-04' }
		},
		provider: {
			added: {
				item: { provider: 'chatgpt' },
				after: {
					switchedOn: true,
					model: 'chatgpt-model',
					effort: 'medium',
					webSearch: true,
					country: null,
					longestAnswer: 16000
				}
			},
			'switched-on': { item: item.provider, before: true, after: false },
			model: { item: item.provider, before: 'claude-model', after: 'claude-model-2' },
			effort: { item: item.provider, before: 'medium', after: 'high' },
			'web-search': { item: item.provider, before: true, after: false },
			country: { item: item.provider, before: null, after: 'GB' },
			'longest-answer': { item: item.provider, before: 16000, after: 8000 }
		},
		model: {
			reported: { item: item.provider, before: 'claude-model', after: 'claude-model-0105' }
		},
		grouping: {
			added: { item: item.grouping, after: ['Law', 'Tax'] },
			'group-added': { item: item.group },
			'group-removed': { item: item.group },
			removed: { item: { grouping: 'Place' } },
			renamed: { item: item.grouping, before: 'Area', after: 'Field' },
			'group-renamed': { item: item.group, before: 'Law', after: 'Legal' }
		},
		'tracked-brand': {
			added: { item: item.trackedBrand, after: { own: false, nameVariants: ['Sample Group'] } },
			own: { item: item.trackedBrand, before: false, after: true },
			'name-variant-added': { item: item.trackedBrand, after: 'Sample' },
			'name-variant-removed': { item: item.trackedBrand, before: 'Sample' },
			removed: { item: item.trackedBrand },
			renamed: { item: item.trackedBrand, before: 'Sample Group', after: 'Sample plc' },
			'own-swapped': { before: 'Example Ltd', after: 'Sample Group' }
		},
		domain: {
			added: { item: item.domain, after: '^https://sample\\.example/' },
			pattern: { item: item.domain, before: '^https://sample\\.example/', after: '^https?://' },
			removed: { item: item.domain }
		},
		question: {
			added: { item: item.question, after: { status: 'active', groups: ['Law'] } },
			'brought-back': { item: item.question, after: { status: 'paused', groups: [] } },
			corrected: {
				item: { question: 'Which firm is bset?' },
				before: 'Which firm is bset?',
				after: 'Which firm is best?'
			},
			paused: { item: item.question },
			resumed: { item: item.question },
			moved: { item: item.questionInGrouping, before: 'Law', after: 'Tax' },
			'put-in': { item: item.questionInGrouping, after: 'Law' },
			'taken-out': { item: item.questionInGrouping, before: 'Law' },
			archived: { item: item.question }
		}
	};

	it('takes a day with a change record of every kind that the code makes, and one from before 0.4.0', async () => {
		const { db } = collection.database;
		const [{ id: organisationId }] = await db
			.select({ id: tables.organisation.id })
			.from(tables.organisation)
			.where(eq(tables.organisation.slug, 'example'));
		const changes = Object.entries(everyChange).flatMap(([kind, changes]) =>
			Object.entries(changes).map(([change, data]) => ({ kind, change, ...data }) as ChangeData)
		);
		await collection.clock.setTime('2027-01-05T09:00:00Z');
		await db.insert(tables.changeRecord).values({
			organisationId,
			recordedAt: new Date('2027-01-05T08:00:00Z'),
			kind: 'question',
			description: 'Question deleted: "Are there others?"'
		});
		await recordChanges(
			db,
			{
				organisationId,
				recordedAt: new Date(collection.clock.now()),
				madeBy: { by: 'user', id: 'user', name: 'Ada Lovelace' }
			},
			changes
		);
		const { secret } = await connect({ firstDay: '2027-01-05' });

		await at('2027-01-06T00:30:00Z');

		const [delivered] = bodies(secret);
		const records = delivered.changeRecords as { kind: string; change?: string }[];
		expect(records.map(({ kind, change }) => `${kind} ${change ?? '(described)'}`)).toEqual([
			'question (described)',
			...changes.map(({ kind, change }) => `${kind} ${change}`)
		]);
		await expect(receiver.stop()).resolves.toBeUndefined();
	});

	it.for([
		['a kind it lacks', { kind: 'destination', change: 'added', item: { destination: 'Archive' } }],
		[
			'a change of a kind that it lacks',
			{ kind: 'question', change: 'deleted', item: { question: 'Which firm is best?' } }
		]
	] as const)('fails a body with a change record of %s', async ([, made]) => {
		const { secret } = await connect({ firstDay: '2027-01-04' });
		await at('2027-01-05T00:30:00Z');
		const [{ id, body }] = receiver.deliveries(secret);
		const day = body as { changeRecords: unknown[] };
		const record = {
			recordedAt: '2027-01-04T09:00:00.000Z',
			madeBy: { by: 'import' },
			...made,
			before: null,
			after: null,
			words: 'Something changed.'
		};

		const another = await startReceiver();
		await send(
			{ address: another.url, secret },
			{ id, body: JSON.stringify({ ...day, changeRecords: [...day.changeRecords, record] }) },
			{ allowPrivate: true }
		);

		await expect(another.stop()).rejects.toThrow(`/changeRecords/${day.changeRecords.length}`);
	});
});
