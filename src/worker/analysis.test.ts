import { asc, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { rulesVersion } from '#lib/analysis/index.ts';
import * as tables from '#lib/server/db/schema.ts';
import { startCollection, type Collection } from '#test/collection.ts';
import { answer } from '#test/fake-provider.ts';
import { company, provider, question, settingsFile } from '#test/settings-file.ts';
import { run } from './commands/run.ts';

// Before the time of day of the scheduled run, so that planning starts none.
const start = Date.parse('2027-01-05T05:00:00Z');
const minutes = (n: number) => n * 60_000;

const settings = settingsFile(
	{},
	provider('claude'),
	company('Sample Group', ['Sample Group', 'Sample']),
	question('Which firm is best?')
);

describe('the analysis', () => {
	let collection: Collection;

	beforeEach(async () => {
		collection = await startCollection({ now: new Date(start).toISOString() });
		await collection.importSettings(settings);
	});
	afterEach(() => collection.stop());

	it('finds the mentions in a new answer soon after it is stored, and records the version of the rules', async () => {
		collection.providers.claude.gives(
			'Which firm is best?',
			answer({ text: 'Example Ltd and Sample are good, and so is Sample\nGroup.' })
		);

		await collection.command(run, 'example');
		await collection.work();

		expect(await storedHits()).toEqual([
			{ company: 'Example Ltd', kind: 'mention', nameVariant: 'Example Ltd' },
			{ company: 'Sample Group', kind: 'mention', nameVariant: 'Sample' },
			{ company: 'Sample Group', kind: 'mention', nameVariant: 'Sample Group' }
		]);
		expect(await storedRecords()).toEqual([rulesVersion]);
		expect(collection.logged).toEqual([]);
	});

	describe("counts a name with the organisation's endings", () => {
		const genitive = 'Examples tjänster är bättre än Sample Groups.';
		const withExample = settings.replace(
			'name_variants = ["Example Ltd"]',
			'name_variants = ["Example Ltd", "Example"]'
		);

		it('by default the genitive s', async () => {
			await collection.importSettings(withExample);
			collection.providers.claude.gives('Which firm is best?', answer({ text: genitive }));

			await collection.command(run, 'example');
			await collection.work();

			expect(await storedHits()).toEqual([
				{ company: 'Example Ltd', kind: 'mention', nameVariant: 'Example' },
				{ company: 'Sample Group', kind: 'mention', nameVariant: 'Sample' },
				{ company: 'Sample Group', kind: 'mention', nameVariant: 'Sample Group' }
			]);
		});

		it('or those its settings give', async () => {
			await collection.importSettings(
				withExample.replace('time_zone = "Europe/London"', '$&\nendings = ["n"]')
			);
			collection.providers.claude.gives(
				'Which firm is best?',
				answer({ text: `${genitive} Examplen är störst.` })
			);

			await collection.command(run, 'example');
			await collection.work();

			expect(await storedHits()).toEqual([
				{ company: 'Example Ltd', kind: 'mention', nameVariant: 'Example' },
				{ company: 'Sample Group', kind: 'mention', nameVariant: 'Sample' }
			]);
		});
	});

	it('records the version of the rules also for an answer with no hits', async () => {
		collection.providers.claude.gives('Which firm is best?', answer({ text: 'Nobody.' }));

		await collection.command(run, 'example');
		await collection.work();

		expect(await storedHits()).toEqual([]);
		expect(await storedRecords()).toEqual([rulesVersion]);
	});

	describe('that fails', () => {
		beforeEach(async () => {
			await collection.breakAnalysis();
			collection.providers.claude.gives('Which firm is best?', answer({ text: 'Example Ltd.' }));
			await collection.command(run, 'example');
			await collection.work();
		});

		it('leaves the call done and the answer stored, and is logged', async () => {
			const { answer: stored, call, run: storedRun } = tables;
			const db = collection.database.db;
			expect(
				await db.select({ status: call.status, lastError: call.lastError }).from(call)
			).toEqual([{ status: 'done', lastError: null }]);
			expect(await db.select({ status: storedRun.status }).from(storedRun)).toEqual([
				{ status: 'complete' }
			]);
			expect(await db.select({ text: stored.text }).from(stored)).toEqual([
				{ text: 'Example Ltd.' }
			]);
			expect(await storedHits()).toEqual([]);
			expect(await storedRecords()).toEqual([]);
			expect(collection.logged).toEqual([
				'The analysis of the answers for example failed: refused by the test'
			]);
		});

		it('is tried again within a minute, and succeeds once the fault is mended', async () => {
			await collection.clock.setTime(start + minutes(1));
			await collection.plan();
			await collection.work();
			expect(await storedRecords()).toEqual([]);
			expect(collection.logged).toHaveLength(2);

			await collection.mendAnalysis();
			await collection.clock.setTime(start + minutes(2));
			await collection.plan();
			await collection.work();

			expect(await storedHits()).toEqual([
				{ company: 'Example Ltd', kind: 'mention', nameVariant: 'Example Ltd' }
			]);
			expect(await storedRecords()).toEqual([rulesVersion]);
			expect(collection.logged).toHaveLength(2);
		});
	});

	describe('when the worker starts', () => {
		beforeEach(async () => {
			// The worker has started the analysis already, and has nothing to analyse.
			await collection.work();
		});

		it('analyses the answers with no analysis, as those stored by 0.1.0, also more than one batch of them', async () => {
			await storeAnswersWithNoAnalysis(450, (i) => (i % 3 === 0 ? 'Ask Sample.' : 'Ask anyone.'));
			await collection.work();
			expect(await storedRecords()).toEqual([]);

			await collection.restartWorker();
			await collection.work();

			expect(await storedRecords()).toEqual(Array(450).fill(rulesVersion));
			const hits = await storedHits();
			expect(hits).toHaveLength(150);
			expect(new Set(hits.map((h) => `${h.company}: ${h.nameVariant}`))).toEqual(
				new Set(['Sample Group: Sample'])
			);
			expect(collection.logged).toEqual([]);
		});

		it('analyses again the answers analysed with an older version of the rules', async () => {
			collection.providers.claude.gives('Which firm is best?', answer({ text: 'Example Ltd.' }));
			await collection.command(run, 'example');
			await collection.work();
			// As if an older version of the rules had found nothing.
			await collection.database.db.delete(tables.hit);
			await collection.database.db
				.update(tables.analysisRecord)
				.set({ rulesVersion: rulesVersion - 1 });

			await collection.restartWorker();
			await collection.work();

			expect(await storedHits()).toEqual([
				{ company: 'Example Ltd', kind: 'mention', nameVariant: 'Example Ltd' }
			]);
			expect(await storedRecords()).toEqual([rulesVersion]);
		});
	});

	it('lets a tracked company that an import removes take its hits with it', async () => {
		collection.providers.claude.gives(
			'Which firm is best?',
			answer({ text: 'Example Ltd, or Sample Group.' })
		);
		await collection.command(run, 'example');
		await collection.work();

		await collection.importSettings(
			settingsFile({}, provider('claude'), question('Which firm is best?'))
		);

		expect(await storedHits()).toEqual([
			{ company: 'Example Ltd', kind: 'mention', nameVariant: 'Example Ltd' }
		]);
	});

	/**
	 * Stores answers straight in the database, in a run of their own, as the
	 * collection of 0.1.0 did, with no analysis. Each gets the text given for it.
	 */
	async function storeAnswersWithNoAnalysis(n: number, textOf: (i: number) => string) {
		const { answer: stored, call, organisation, question, run } = tables;
		const db = collection.database.db;
		const [{ organisationId }] = await db
			.select({ organisationId: organisation.id })
			.from(organisation);
		const [{ questionId }] = await db.select({ questionId: question.id }).from(question);
		const at = new Date('2026-12-20T09:00:00Z');
		const [{ runId }] = await db
			.insert(run)
			.values({
				organisationId,
				day: '2026-12-20',
				trigger: 'hand',
				startedAt: at,
				status: 'complete'
			})
			.returning({ runId: run.id });
		const usage = { inputTokens: 10, outputTokens: 100, searches: 0 };
		const calls = await db
			.insert(call)
			.values(
				Array.from({ length: n }, () => ({
					runId,
					questionId,
					provider: 'claude',
					status: 'done' as const,
					attempts: 1,
					...usage
				}))
			)
			.returning({ id: call.id });
		await db.insert(stored).values(
			calls.map((c, i) => ({
				callId: c.id,
				modelAskedFor: 'claude-model',
				modelThatAnswered: 'claude-model',
				effort: 'medium',
				webSearch: true,
				location: 'GB',
				longestAnswer: 16000,
				askedAt: at,
				answeredAt: new Date(at.getTime() + i),
				text: textOf(i),
				sourceReferences: [],
				finishReason: 'stop' as const,
				rawFinishReason: 'end_turn',
				...usage,
				rawResponses: []
			}))
		);
	}

	/** The hits stored, with the name of their tracked company. */
	async function storedHits() {
		const { hit, trackedCompany } = tables;
		return collection.database.db
			.select({ company: trackedCompany.name, kind: hit.kind, nameVariant: hit.nameVariant })
			.from(hit)
			.innerJoin(trackedCompany, eq(trackedCompany.id, hit.trackedCompanyId))
			.orderBy(asc(trackedCompany.name), asc(hit.nameVariant));
	}

	/** The version of the rules of each analysis record. */
	async function storedRecords() {
		const { analysisRecord } = tables;
		const records = await collection.database.db
			.select({ rulesVersion: analysisRecord.rulesVersion })
			.from(analysisRecord);
		return records.map((r) => r.rulesVersion);
	}
});
