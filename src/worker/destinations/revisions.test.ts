import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import * as tables from '#lib/server/db/schema.ts';
import { changeDestination } from '#lib/server/destinations.ts';
import { startCollection, type Collection } from '#test/collection.ts';
import { connectDestination } from '#test/deliveries.ts';
import { answer } from '#test/fake-provider.ts';
import { startReceiver, type Receiver } from '#test/receiver.ts';
import { brand, domain, provider, question, settingsFile } from '#test/settings-file.ts';

// The revisions, as a receiver at a destination gets them: a day delivered
// already, sent again once its daily counts, or the hits of its answers where
// the destination gets them, have changed, with what caused it. The worker
// runs in the test's process on the test's clock, with fake providers, and
// fake receivers stand in for the receivers.

const keySecret = 'a key secret of at least 32 characters, for the revisions';

// The rules for a hit, which a test can make those of an older release, as
// the worker ran before an upgrade: of the version before the current one,
// and finding no citations.
const rules = vi.hoisted(() => ({ older: false }));
vi.mock(import('#lib/analysis/index.ts'), async (importOriginal) => {
	const actual = await importOriginal();
	return {
		...actual,
		get rulesVersion() {
			// Typed as the current version, which it stands for.
			return (
				rules.older ? actual.rulesVersion - 1 : actual.rulesVersion
			) as typeof actual.rulesVersion;
		},
		analyse(answer, settings) {
			const found = actual.analyse(answer, settings);
			return rules.older ? { ...found, citations: [] } : found;
		}
	};
});

let collection: Collection;

beforeEach(async () => {
	// A Monday, before the day's run in London, which is on UTC in winter.
	collection = await startCollection({
		now: '2027-01-04T05:00:00Z',
		env: { AI_VISIBILITY_KEY_SECRET: keySecret }
	});
});
afterEach(() => collection.stop());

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

/** A destination at a fake receiver of its own, once connected. */
interface Connected {
	id: string;
	receiver: Receiver;
	secret: string;
	/** Why each delivery the receiver took was sent, and its day, each checked against the secret. */
	deliveredDays(): string[];
	/** The bodies of the deliveries the receiver took, each checked against the secret. */
	bodies(): Record<string, unknown>[];
	/** The bodies of the revisions the receiver took. */
	revisions(): Record<string, unknown>[];
}

/** Connects a destination at a fake receiver of its own. */
async function connect(
	name: string,
	{ getsAnswers = true, getsRevisions = true } = {}
): Promise<Connected> {
	const receiver = await startReceiver();
	const { id, secret } = await connectDestination(collection, keySecret, {
		name,
		firstDay: '2027-01-03',
		getsAnswers,
		getsRevisions,
		at: receiver
	});
	const bodies = () =>
		receiver.deliveries(secret).map(({ body }) => body as Record<string, unknown>);
	return {
		id,
		receiver,
		secret,
		bodies,
		deliveredDays: () => bodies().map(({ kind, day }) => `${String(kind)} ${String(day)}`),
		revisions: () => bodies().filter(({ kind }) => kind === 'revision')
	};
}

/** The id the tool gave the tracked brand of the name. */
async function trackedBrandId(name: string): Promise<string> {
	const [{ id }] = await collection.database.db
		.select({ id: tables.trackedBrand.id })
		.from(tables.trackedBrand)
		.where(eq(tables.trackedBrand.name, name));
	return id;
}

const samplePattern = '^https://sample\\.example/';

/**
 * The settings: the own brand with the name variants given, and a domain if
 * one is given, and the competitor of the name and id given, with its domain
 * unless it is left out, or none.
 */
function held({
	example = ['Example Ltd'],
	exampleDomain,
	sample = { name: 'Sample Group' },
	sampleDomain = true,
	measurementStart
}: {
	example?: string[];
	exampleDomain?: string;
	sample?: { name: string; id?: string } | null;
	sampleDomain?: boolean;
	measurementStart?: string;
} = {}): string {
	return settingsFile(
		{ measurementStart },
		provider('claude'),
		question('Which firm is best?'),
		sample ? brand(sample.name, ['Sample Group'], { id: sample.id }) : '',
		sample && sampleDomain ? domain('sample.example', samplePattern) : ''
	).replace(
		'name_variants = ["Example Ltd"]\n',
		`name_variants = ${JSON.stringify(example)}\n${exampleDomain ? domain(exampleDomain) : ''}`
	);
}

let warehouse: Connected;
let countsOnly: Connected;
let kept: Connected;

/**
 * Connects three destinations: one that gets everything, one that gets no
 * answers, and one that keeps what was delivered, each from Sunday 3
 * January, which has no run. On Monday the answer mentions the own brand by
 * its full name, on Tuesday by a shorter one, beside a competitor that it
 * also cites, and on Wednesday neither. Each day is delivered as it is
 * complete, the last on Thursday.
 */
async function deliverTheDays(): Promise<void> {
	await collection.importSettings(held());
	warehouse = await connect('Warehouse');
	countsOnly = await connect('Counts only', { getsAnswers: false });
	kept = await connect('Kept', { getsRevisions: false });
	// Each receiver stops, even where another fails a body it took.
	onTestFinished(async () => {
		await Promise.all([warehouse, countsOnly, kept].map(({ receiver }) => receiver.stop()));
	});
	collection.providers.claude.gives(
		'Which firm is best?',
		answer({ text: 'Example Ltd is best.' }),
		answer({
			text: 'Example is best, and then Sample Group.',
			sourceReferences: [{ title: null, url: 'https://sample.example/advice' }]
		}),
		answer({ text: 'Nobody.' })
	);
	await at('2027-01-04T06:00:00Z');
	await at('2027-01-05T06:00:00Z');
	await at('2027-01-06T06:00:00Z');
	await at('2027-01-07T00:30:00Z');
}

describe('a day delivered already', () => {
	beforeEach(deliverTheDays);

	/** Adds the name variant `Example` to the own brand, in an import on Thursday morning. */
	async function addExample(): Promise<void> {
		await collection.clock.setTime('2027-01-07T09:00:00Z');
		await collection.importSettings(held({ example: ['Example Ltd', 'Example'] }));
	}

	it('goes again as a revision, with its causes, oldest first, once a new name variant changed its hits or counts', async () => {
		expect(warehouse.deliveredDays()).toEqual([
			'day 2027-01-03',
			'day 2027-01-04',
			'day 2027-01-05',
			'day 2027-01-06'
		]);
		const sample = await trackedBrandId('Sample Group');

		// The competitor is renamed in the same import, which causes nothing.
		await collection.clock.setTime('2027-01-07T09:00:00Z');
		await collection.importSettings(
			held({
				example: ['Example Ltd', 'Example'],
				sample: { name: 'Sample & Co', id: sample }
			})
		);
		await aMinutePasses();

		expect(warehouse.deliveredDays().slice(4)).toEqual([
			'revision 2027-01-04',
			'revision 2027-01-05'
		]);
		const [monday, tuesday] = warehouse.revisions();
		const causes = {
			changeRecords: [
				{
					recordedAt: '2027-01-07T09:00:00.000Z',
					madeBy: { by: 'import' },
					kind: 'tracked-brand',
					change: 'name-variant-added',
					item: { trackedBrand: 'Example Ltd' },
					before: null,
					after: 'Example',
					words: 'Name variant added to Example Ltd: "Example".'
				}
			],
			rulesChanged: false
		};
		expect(monday).toMatchObject({ version: 1, kind: 'revision', day: '2027-01-04', causes });
		expect(tuesday).toMatchObject({ version: 1, kind: 'revision', day: '2027-01-05', causes });

		// As it is now, with the new hits and counts, and the competitor's new name.
		const example = await trackedBrandId('Example Ltd');
		expect(tuesday.dailyCounts).toContainEqual(
			expect.objectContaining({ trackedBrandId: example, mentions: 1, exposures: 1 })
		);
		const [{ hits }] = tuesday.answers as { hits: unknown[] }[];
		expect(hits).toContainEqual({
			kind: 'mention',
			trackedBrandId: example,
			nameVariant: 'Example'
		});
		const { trackedBrands } = tuesday.settings as { trackedBrands: { name: string }[] };
		expect(trackedBrands.map(({ name }) => name)).toEqual(['Example Ltd', 'Sample & Co']);

		// Once sent, it goes no more.
		await aMinutePasses();
		expect(warehouse.deliveredDays()).toHaveLength(6);
	});

	it('goes to a destination without the answers only where its counts changed', async () => {
		await addExample();
		await aMinutePasses();

		expect(countsOnly.deliveredDays()).toEqual([
			'day 2027-01-03',
			'day 2027-01-04',
			'day 2027-01-05',
			'day 2027-01-06',
			'revision 2027-01-05'
		]);
		const [revision] = countsOnly.revisions();
		expect(revision).not.toHaveProperty('answers');
		expect(warehouse.deliveredDays().slice(4)).toEqual([
			'revision 2027-01-04',
			'revision 2027-01-05'
		]);
	});

	it('goes no more to a destination that keeps what was delivered', async () => {
		await addExample();
		await aMinutePasses();
		await aMinutePasses();

		expect(kept.deliveredDays()).toEqual([
			'day 2027-01-03',
			'day 2027-01-04',
			'day 2027-01-05',
			'day 2027-01-06'
		]);
		expect(warehouse.revisions()).toHaveLength(2);
	});

	it('goes again as a revision, with its causes, once a removed tracked brand left its counts', async () => {
		const sample = await trackedBrandId('Sample Group');
		await collection.clock.setTime('2027-01-07T09:00:00Z');
		await collection.importSettings(held({ sample: null }));
		await aMinutePasses();

		// The days with answers, whose counts each held a row of the brand, but not Sunday.
		expect(warehouse.deliveredDays().slice(4)).toEqual([
			'revision 2027-01-04',
			'revision 2027-01-05',
			'revision 2027-01-06'
		]);
		for (const revision of warehouse.revisions()) {
			expect(revision.causes).toEqual({
				changeRecords: [expect.objectContaining({ kind: 'tracked-brand', change: 'removed' })],
				rulesChanged: false
			});
			const counts = revision.dailyCounts as { trackedBrandId: string }[];
			expect(counts.map(({ trackedBrandId }) => trackedBrandId)).not.toContain(sample);
		}
		expect(countsOnly.deliveredDays().slice(4)).toEqual([
			'revision 2027-01-04',
			'revision 2027-01-05',
			'revision 2027-01-06'
		]);
	});

	it('goes again as a revision, with its causes, once a removed domain took a citation from its answers', async () => {
		await collection.clock.setTime('2027-01-07T09:00:00Z');
		await collection.importSettings(held({ sampleDomain: false }));
		await aMinutePasses();

		// Only Tuesday's answer cited it.
		expect(warehouse.deliveredDays().slice(4)).toEqual(['revision 2027-01-05']);
		expect(countsOnly.deliveredDays().slice(4)).toEqual(['revision 2027-01-05']);
		const [revision] = warehouse.revisions();
		expect(revision.causes).toEqual({
			changeRecords: [expect.objectContaining({ kind: 'domain', change: 'removed' })],
			rulesChanged: false
		});
		const [{ hits }] = revision.answers as { hits: unknown[] }[];
		expect(hits).toEqual([
			{
				kind: 'mention',
				trackedBrandId: await trackedBrandId('Sample Group'),
				nameVariant: 'Sample Group'
			}
		]);
	});

	it('goes again as a revision, with its causes, once the measurement start moved past it', async () => {
		await collection.clock.setTime('2027-01-07T09:00:00Z');
		await collection.importSettings(held({ measurementStart: '2027-01-06' }));
		await aMinutePasses();

		expect(warehouse.deliveredDays().slice(4)).toEqual([
			'revision 2027-01-04',
			'revision 2027-01-05'
		]);
		const set = {
			recordedAt: '2027-01-07T09:00:00.000Z',
			madeBy: { by: 'import' },
			kind: 'measurement-start',
			change: 'set',
			item: null,
			before: null,
			after: '2027-01-06',
			words: expect.any(String) as string
		};
		for (const revision of warehouse.revisions()) {
			expect(revision.causes).toEqual({ changeRecords: [set], rulesChanged: false });
			expect(revision.dailyCounts).toEqual([]);
			const answers = revision.answers as { counts: boolean }[];
			expect(answers.map(({ counts }) => counts)).toEqual([false]);
		}
		expect(countsOnly.deliveredDays().slice(4)).toEqual([
			'revision 2027-01-04',
			'revision 2027-01-05'
		]);

		// Moved back a day, which only Tuesday is between.
		await collection.clock.setTime('2027-01-07T10:00:00Z');
		await collection.importSettings(held({ measurementStart: '2027-01-05' }));
		await aMinutePasses();

		expect(warehouse.deliveredDays().slice(6)).toEqual(['revision 2027-01-05']);
		const [tuesday] = warehouse.revisions().slice(2);
		expect(tuesday.causes).toEqual({
			changeRecords: [
				expect.objectContaining({
					kind: 'measurement-start',
					change: 'moved',
					before: '2027-01-06',
					after: '2027-01-05'
				})
			],
			rulesChanged: false
		});
		expect(tuesday.dailyCounts).not.toEqual([]);
	});

	it('goes no more after a rename, though the hits are worked out again, and the next day carries the new name', async () => {
		const sample = await trackedBrandId('Sample Group');

		// A domain for the own brand, which no answer cites, has the hits worked out again.
		await collection.clock.setTime('2027-01-07T09:00:00Z');
		const printed = await collection.importSettings(
			held({ exampleDomain: 'example.com', sample: { name: 'Sample & Co', id: sample } })
		);
		expect(printed).toContainEqual(
			expect.stringMatching(/^The hits of 3 answers are worked out again/)
		);
		await aMinutePasses();
		await at('2027-01-08T00:30:00Z');

		expect(warehouse.deliveredDays().slice(4)).toEqual(['day 2027-01-07']);
		expect(countsOnly.deliveredDays().slice(4)).toEqual(['day 2027-01-07']);
		const [thursday] = warehouse.bodies().slice(4);
		const { trackedBrands } = thursday.settings as {
			trackedBrands: { id: string; name: string }[];
		};
		expect(trackedBrands).toContainEqual(
			expect.objectContaining({ id: sample, name: 'Sample & Co' })
		);
	});

	it('goes again after the complete days not yet sent', async () => {
		await at('2027-01-07T06:00:00Z');
		await collection.clock.setTime('2027-01-07T23:00:00Z');
		await collection.importSettings(held({ example: ['Example Ltd', 'Example'] }));

		await at('2027-01-08T00:30:00Z');

		expect(warehouse.deliveredDays().slice(4)).toEqual([
			'day 2027-01-07',
			'revision 2027-01-04',
			'revision 2027-01-05'
		]);
	});

	it('goes again, with the same id, after its receiver refused it, and nothing else goes meanwhile', async () => {
		warehouse.receiver.answerWith({ status: 500 });
		await addExample();
		await aMinutePasses();
		// Not again until the pause after its first attempt has passed.
		await aMinutePasses();
		await at('2027-01-07T09:01:00Z');

		// Thursday is complete, but the revision being made goes first.
		warehouse.receiver.answerWith({ status: 204 });
		await at('2027-01-08T00:30:00Z');

		expect(warehouse.deliveredDays().slice(4)).toEqual([
			'revision 2027-01-04',
			'revision 2027-01-04',
			'revision 2027-01-04',
			'day 2027-01-07',
			'revision 2027-01-05'
		]);
		const ids = warehouse.receiver.deliveries(warehouse.secret).map(({ id }) => id);
		expect(new Set(ids.slice(4, 7)).size).toBe(1);
		expect(new Set(ids).size).toBe(7);
	});

	it('goes again, refused, as it was first sent, and a change made meanwhile follows as a revision', async () => {
		const sample = await trackedBrandId('Sample Group');
		// Thursday's answer mentions the own brand by its shorter name.
		collection.providers.claude.gives('Which firm is best?', answer({ text: 'Example is best.' }));
		await at('2027-01-07T06:00:00Z');
		warehouse.receiver.answerWith({ status: 500 });
		await at('2027-01-08T00:30:00Z');

		// Meanwhile the shorter name becomes a name variant, and the competitor is renamed.
		await collection.clock.setTime('2027-01-08T00:30:30Z');
		await collection.importSettings(
			held({ example: ['Example Ltd', 'Example'], sample: { name: 'Sample & Co', id: sample } })
		);
		warehouse.receiver.answerWith({ status: 204 });
		await at('2027-01-08T00:31:00Z');

		const [refused, taken] = warehouse.receiver.received.slice(4);
		expect(taken.headers['webhook-id']).toBe(refused.headers['webhook-id']);
		expect(taken.body).toBe(refused.body);
		expect(warehouse.deliveredDays().slice(4)).toEqual([
			'day 2027-01-07',
			'day 2027-01-07',
			'revision 2027-01-04',
			'revision 2027-01-05',
			'revision 2027-01-07'
		]);
		const [thursday] = warehouse.revisions().slice(2);
		const example = await trackedBrandId('Example Ltd');
		expect(thursday.dailyCounts).toContainEqual(
			expect.objectContaining({ trackedBrandId: example, mentions: 1 })
		);
	});

	it('goes no more, once refused, after its destination came to keep what was delivered', async () => {
		warehouse.receiver.answerWith({ status: 500 });
		await addExample();
		await aMinutePasses();
		expect(warehouse.deliveredDays().slice(4)).toEqual(['revision 2027-01-04']);

		const [{ organisationId }] = await collection.database.db
			.select({ organisationId: tables.destination.organisationId })
			.from(tables.destination)
			.where(eq(tables.destination.id, warehouse.id));
		await changeDestination(collection.database.db, {
			organisationId,
			by: { id: 'user', name: 'Ada Lovelace' },
			at: new Date(collection.clock.now()),
			id: warehouse.id,
			values: {
				name: 'Warehouse',
				address: `${warehouse.receiver.url}/deliveries`,
				getsAnswers: true,
				getsRevisions: false
			}
		});
		warehouse.receiver.answerWith({ status: 204 });
		await at('2027-01-08T00:30:00Z');

		expect(warehouse.deliveredDays().slice(4)).toEqual(['revision 2027-01-04', 'day 2027-01-07']);
	});
});

describe('a day delivered by the rules of an older release', () => {
	beforeEach(async () => {
		rules.older = true;
		onTestFinished(() => {
			rules.older = false;
		});
		await deliverTheDays();
	});

	it('goes again as a revision, saying that the rules changed, once the new rules changed its hits', async () => {
		const sample = await trackedBrandId('Sample Group');
		const [, tuesday] = warehouse.bodies().slice(1);
		expect(tuesday).toMatchObject({ day: '2027-01-05' });
		expect(tuesday.dailyCounts).toContainEqual(
			expect.objectContaining({ trackedBrandId: sample, citations: 0 })
		);

		// The upgrade: the worker starts with the new rules, and analyses every answer again.
		rules.older = false;
		await collection.clock.setTime('2027-01-07T09:00:00Z');
		await collection.restartWorker();
		await collection.work();
		await aMinutePasses();

		expect(warehouse.deliveredDays().slice(4)).toEqual(['revision 2027-01-05']);
		const [revision] = warehouse.revisions();
		expect(revision.causes).toEqual({ changeRecords: [], rulesChanged: true });
		expect(revision.dailyCounts).toContainEqual(
			expect.objectContaining({ trackedBrandId: sample, citations: 1 })
		);
		expect(countsOnly.deliveredDays().slice(4)).toEqual(['revision 2027-01-05']);
		expect(kept.deliveredDays()).toHaveLength(4);
	});
});
