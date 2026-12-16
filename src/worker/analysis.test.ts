import { asc, eq, sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rulesVersion } from '#lib/analysis/index.ts';
import { changeInWords } from '#lib/change-records.ts';
import { recordedChange, recordedChangeColumns } from '#lib/server/change-records.ts';
import * as tables from '#lib/server/db/schema.ts';
import { startCollection, type Collection } from '#test/collection.ts';
import { answer } from '#test/fake-provider.ts';
import {
	brand,
	domain,
	groupings,
	organisationSettings,
	provider,
	question,
	scheduleSettings,
	settingsFile
} from '#test/settings-file.ts';
import { metrics } from './commands/metrics.ts';
import { run } from './commands/run.ts';
import { readSettings } from './settings/store.ts';

// Before the time of day of the scheduled run, so that planning starts none.
const start = Date.parse('2027-01-05T05:00:00Z');
const minutes = (n: number) => n * 60_000;

/** The version of the rules for a hit in release 0.2.0. */
const rulesOf020 = 5;

const settings = settingsFile(
	{},
	provider('claude'),
	brand('Sample Group', ['Sample Group', 'Sample']),
	question('Which firm is best?')
);
// The same settings, with "Example" as another name variant of the own brand.
const withExample = settings.replace(
	'name_variants = ["Example Ltd"]',
	'name_variants = ["Example Ltd", "Example"]'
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

		await collection.command(run);
		await collection.work();

		expect(await storedHits()).toEqual([
			{ brand: 'Example Ltd', kind: 'mention', nameVariant: 'Example Ltd' },
			{ brand: 'Sample Group', kind: 'mention', nameVariant: 'Sample' },
			{ brand: 'Sample Group', kind: 'mention', nameVariant: 'Sample Group' }
		]);
		expect(await storedRecords()).toEqual([rulesVersion]);
		expect(collection.logged).toEqual([]);
	});

	describe("counts a name with the organisation's endings", () => {
		const genitive = 'Examples tjänster är bättre än Sample Groups.';

		it('by default the genitive s', async () => {
			await collection.importSettings(withExample);
			collection.providers.claude.gives('Which firm is best?', answer({ text: genitive }));

			await collection.command(run);
			await collection.work();

			expect(await storedHits()).toEqual([
				{ brand: 'Example Ltd', kind: 'mention', nameVariant: 'Example' },
				{ brand: 'Sample Group', kind: 'mention', nameVariant: 'Sample' },
				{ brand: 'Sample Group', kind: 'mention', nameVariant: 'Sample Group' }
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

			await collection.command(run);
			await collection.work();

			expect(await storedHits()).toEqual([
				{ brand: 'Example Ltd', kind: 'mention', nameVariant: 'Example' },
				{ brand: 'Sample Group', kind: 'mention', nameVariant: 'Sample' }
			]);
		});
	});

	it('records the version of the rules also for an answer with no hits', async () => {
		collection.providers.claude.gives('Which firm is best?', answer({ text: 'Nobody.' }));

		await collection.command(run);
		await collection.work();

		expect(await storedHits()).toEqual([]);
		expect(await storedRecords()).toEqual([rulesVersion]);
	});

	describe('that fails', () => {
		beforeEach(async () => {
			await collection.breakAnalysis();
			collection.providers.claude.gives('Which firm is best?', answer({ text: 'Example Ltd.' }));
			await collection.command(run);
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
				'error analysis: The analysis of the answers for example failed: refused by the test'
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
				{ brand: 'Example Ltd', kind: 'mention', nameVariant: 'Example Ltd' }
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
			expect(new Set(hits.map((h) => `${h.brand}: ${h.nameVariant}`))).toEqual(
				new Set(['Sample Group: Sample'])
			);
			expect(collection.logged).toEqual([]);
		});

		it('analyses again the answers analysed with an older version of the rules', async () => {
			collection.providers.claude.gives('Which firm is best?', answer({ text: 'Example Ltd.' }));
			await collection.command(run);
			await collection.work();
			// As if an older version of the rules had found nothing.
			await collection.database.db.delete(tables.hit);
			await collection.database.db
				.update(tables.analysisRecord)
				.set({ rulesVersion: rulesVersion - 1 });

			await collection.restartWorker();
			await collection.work();

			expect(await storedHits()).toEqual([
				{ brand: 'Example Ltd', kind: 'mention', nameVariant: 'Example Ltd' }
			]);
			expect(await storedRecords()).toEqual([rulesVersion]);
		});
	});

	it('analyses again, as it first starts after an upgrade to new rules, every answer analysed by the rules of 0.2.0, which await analysis until then', async () => {
		await collection.importSettings(
			settingsFile(
				{},
				provider('claude'),
				brand('Sample Group', ['Sample Group', 'Sample']),
				domain('sample.test'),
				question('Which firm is best?')
			)
		);
		collection.providers.claude.gives(
			'Which firm is best?',
			answer({ text: 'Sample Group, at https://sample.test/.' })
		);
		await collection.command(run);
		await collection.work();
		// As 0.2.0 left it, whose rules gave a competitor no citation.
		await collection.database.db.delete(tables.hit).where(eq(tables.hit.kind, 'citation'));
		await collection.database.db.update(tables.analysisRecord).set({ rulesVersion: rulesOf020 });
		collection.output.length = 0;

		await collection.command(metrics, '--day', '2027-01-05');
		const awaiting = collection.output.at(-1);
		await collection.restartWorker();
		await collection.work();

		expect(awaiting).toBe('1 answer in the period awaits analysis, and counts in no value yet.');
		expect(await storedCitations()).toEqual(['https://sample.test/']);
		expect(await storedRecords()).toEqual([rulesVersion]);
	});

	describe('when an import changes what counts as a hit', () => {
		it('works out the hits of every stored answer again when a name variant is added, and prints the answers with a hit before and after', async () => {
			await storeAnswers('Example is cheaper than Sample Group.', 'Ask Example Ltd.', 'Nobody.');

			const printed = await collection.importSettings(withExample);

			expect(printed).toEqual([
				'Changes to the settings of Example Ltd (example):',
				'  Name variant added to Example Ltd: "Example".',
				'The changes are applied.',
				'The hits of 3 answers are worked out again. The answers with a hit, before and after:',
				'  Mentioning Example Ltd: 1 before, 2 after.',
				'  Citing Example Ltd: 0 before, 0 after.',
				'  Mentioning Sample Group: 1 before, 1 after.',
				'  Citing Sample Group: 0 before, 0 after.',
				'The settings give about 30 calls a month: 1 active question, 1 provider switched on, 7 times a week.'
			]);
			expect(await storedHits()).toEqual([
				{ brand: 'Example Ltd', kind: 'mention', nameVariant: 'Example' },
				{ brand: 'Example Ltd', kind: 'mention', nameVariant: 'Example' },
				{ brand: 'Example Ltd', kind: 'mention', nameVariant: 'Example Ltd' },
				{ brand: 'Sample Group', kind: 'mention', nameVariant: 'Sample' },
				{ brand: 'Sample Group', kind: 'mention', nameVariant: 'Sample Group' }
			]);
			expect(await storedRecords()).toEqual(Array(3).fill(rulesVersion));
		});

		it('works them out again when a name variant is removed or a tracked brand added, which has no number before', async () => {
			await storeAnswers('Sample is cheaper than Newco.', 'Ask Sample Group or Newco.');

			const printed = await collection.importSettings(
				settingsFile(
					{},
					provider('claude'),
					brand('Sample Group', ['Sample Group']),
					brand('Newco', ['Newco']),
					question('Which firm is best?')
				)
			);

			expect(aboutTheHits(printed)).toEqual([
				'The hits of 2 answers are worked out again. The answers with a hit, before and after:',
				'  Mentioning Example Ltd: 0 before, 0 after.',
				'  Citing Example Ltd: 0 before, 0 after.',
				'  Mentioning Sample Group: 2 before, 1 after.',
				'  Citing Sample Group: 0 before, 0 after.',
				'  Mentioning Newco: – before, 2 after.',
				'  Citing Newco: – before, 0 after.'
			]);
			expect(await storedHits()).toEqual([
				{ brand: 'Newco', kind: 'mention', nameVariant: 'Newco' },
				{ brand: 'Newco', kind: 'mention', nameVariant: 'Newco' },
				{ brand: 'Sample Group', kind: 'mention', nameVariant: 'Sample Group' }
			]);
		});

		it('works them out again when a tracked brand is removed, which takes its hits with it', async () => {
			await storeAnswers('Example Ltd, or Sample Group.');

			const printed = await collection.importSettings(
				settingsFile({}, provider('claude'), question('Which firm is best?'))
			);

			expect(aboutTheHits(printed)).toEqual([
				'The hits of 1 answer are worked out again. The answers with a hit, before and after:',
				'  Mentioning Example Ltd: 1 before, 1 after.',
				'  Citing Example Ltd: 0 before, 0 after.'
			]);
			expect(await storedHits()).toEqual([
				{ brand: 'Example Ltd', kind: 'mention', nameVariant: 'Example Ltd' }
			]);
		});

		it('works them out again when the endings change', async () => {
			await storeAnswers('Example Ltds tjänster.', 'Example Ltden.', 'Example Ltdens.');

			const printed = await collection.importSettings(
				settings.replace('time_zone = "Europe/London"', '$&\nendings = ["en", "ens"]')
			);

			expect(aboutTheHits(printed)).toEqual([
				'The hits of 3 answers are worked out again. The answers with a hit, before and after:',
				'  Mentioning Example Ltd: 1 before, 2 after.',
				'  Citing Example Ltd: 0 before, 0 after.',
				'  Mentioning Sample Group: 0 before, 0 after.',
				'  Citing Sample Group: 0 before, 0 after.'
			]);
			expect(await storedHits()).toEqual([
				{ brand: 'Example Ltd', kind: 'mention', nameVariant: 'Example Ltd' },
				{ brand: 'Example Ltd', kind: 'mention', nameVariant: 'Example Ltd' }
			]);
		});

		it('works out the citations again when a domain is added or its pattern changed', async () => {
			collection.providers.claude.gives(
				'Which firm is best?',
				answer({
					text: 'Example Ltd, as [its site](https://www.example.com/about) says.',
					sourceReferences: [{ title: 'About', url: 'https://example.com/about' }]
				}),
				answer({ text: 'See shop.example.com.' })
			);
			await collection.command(run);
			await collection.command(run);
			await collection.work();

			const withDomain = settings.replace(
				'name_variants = ["Example Ltd"]',
				`$&${domain('example.com')}`
			);
			const added = await collection.importSettings(withDomain);
			const onlyWww = await collection.importSettings(
				settings.replace(
					'name_variants = ["Example Ltd"]',
					`$&${domain('example.com', '^https://www\\.example\\.com/')}`
				)
			);

			expect(aboutTheHits(added)).toEqual([
				'The hits of 2 answers are worked out again. The answers with a hit, before and after:',
				'  Mentioning Example Ltd: 1 before, 1 after.',
				'  Citing Example Ltd: 0 before, 2 after.',
				'  Mentioning Sample Group: 0 before, 0 after.',
				'  Citing Sample Group: 0 before, 0 after.'
			]);
			expect(aboutTheHits(onlyWww)).toEqual([
				'The hits of 2 answers are worked out again. The answers with a hit, before and after:',
				'  Mentioning Example Ltd: 1 before, 1 after.',
				'  Citing Example Ltd: 2 before, 1 after.',
				'  Mentioning Sample Group: 0 before, 0 after.',
				'  Citing Sample Group: 0 before, 0 after.'
			]);
			expect(await storedCitations()).toEqual(['https://www.example.com/about']);
		});

		it('works out a competitor’s citations again when it gets a domain, and prints every tracked brand’s mentions and citations, the own brand first and the others in the order of the settings', async () => {
			collection.providers.claude.gives(
				'Which firm is best?',
				answer({ text: 'Sample Group, at https://sample.test/.' }),
				answer({ text: 'Example Ltd or Newco.' })
			);
			await collection.command(run);
			await collection.command(run);
			await collection.work();

			const printed = await collection.importSettings(
				[
					organisationSettings(),
					scheduleSettings(),
					provider('claude'),
					brand('Sample Group', ['Sample Group', 'Sample']),
					domain('sample.test'),
					brand('Newco', ['Newco']),
					brand('Example Ltd', ['Example Ltd'], { own: true }),
					question('Which firm is best?')
				].join('')
			);

			expect(aboutTheHits(printed)).toEqual([
				'The hits of 2 answers are worked out again. The answers with a hit, before and after:',
				'  Mentioning Example Ltd: 1 before, 1 after.',
				'  Citing Example Ltd: 0 before, 0 after.',
				'  Mentioning Sample Group: 1 before, 1 after.',
				'  Citing Sample Group: 0 before, 1 after.',
				'  Mentioning Newco: – before, 1 after.',
				'  Citing Newco: – before, 0 after.'
			]);
			expect(await storedCitations()).toEqual(['https://sample.test/']);
		});

		it('works out nothing again, and prints no answers, when only the questions, groupings, schedule, providers or measurement start change', async () => {
			await storeAnswers('Example Ltd.');
			// As if an older version of the rules had found it, so that working it out again would show.
			await collection.database.db
				.update(tables.analysisRecord)
				.set({ rulesVersion: rulesVersion - 1 });

			const printed = await collection.importSettings(
				settingsFile(
					{ timesAWeek: 3, measurementStart: '2027-01-01' },
					provider('claude', { switched_on: 'false' }),
					provider('chatgpt'),
					groupings({ Area: ['Accounting'] }),
					brand('Sample Group', ['Sample Group', 'Sample']),
					question('Which firm is best?', 'groups = ["Accounting"]'),
					question('Which firm is cheapest?')
				)
			);

			expect(printed).toContain('The changes are applied.');
			expect(aboutTheHits(printed)).toEqual([]);
			expect(await storedRecords()).toEqual([rulesVersion - 1]);
		});

		it('leaves the settings and the hits as they were when working them out again fails', async () => {
			await storeAnswers('Example is cheaper than Sample Group.');
			const settingsBefore = await readSettings(collection.database.db, 'example');
			const hitsBefore = await storedHits();
			await collection.breakAnalysis();

			await expect(collection.importSettings(withExample)).rejects.toMatchObject({
				cause: { message: 'refused by the test' }
			});

			expect(await readSettings(collection.database.db, 'example')).toEqual(settingsBefore);
			expect(await storedHits()).toEqual(hitsBefore);
			expect(hitsBefore).toHaveLength(2);
		});

		it('works out again the hits of more answers than a batch holds, also those awaiting analysis', async () => {
			await storeAnswersWithNoAnalysis(450, (i) => (i % 3 === 0 ? 'Ask Example.' : 'Ask Sample.'));

			const printed = await collection.importSettings(withExample);

			expect(aboutTheHits(printed)).toEqual([
				'The hits of 450 answers are worked out again. The answers with a hit, before and after:',
				'  Mentioning Example Ltd: 0 before, 150 after.',
				'  Citing Example Ltd: 0 before, 0 after.',
				'  Mentioning Sample Group: 0 before, 300 after.',
				'  Citing Sample Group: 0 before, 0 after.'
			]);
			expect(await storedRecords()).toEqual(Array(450).fill(rulesVersion));
		});

		it('makes an analysis that starts meanwhile wait for the import, and then go by the settings it wrote', async () => {
			await storeAnswersWithNoAnalysis(1, () => 'Example is cheaper than Sample Group.');
			const openGate = await holdImports();
			const importing = collection.importSettings(withExample);
			await vi.waitFor(async () => expect(await importsAtTheGate()).toBe(1));

			await collection.plan();
			const analysing = collection.work();
			await vi.waitFor(async () => expect(await sessionsWaitingForARow()).toBe(1), {
				timeout: 5000
			});
			await openGate();
			await importing;
			await analysing;

			expect(await storedHits()).toEqual([
				{ brand: 'Example Ltd', kind: 'mention', nameVariant: 'Example' },
				{ brand: 'Sample Group', kind: 'mention', nameVariant: 'Sample' },
				{ brand: 'Sample Group', kind: 'mention', nameVariant: 'Sample Group' }
			]);
			expect(await storedRecords()).toEqual([rulesVersion]);
			expect(collection.logged).toEqual([]);
		});

		it('makes another import of the organisation wait for it, and then start from the settings it wrote', async () => {
			const openGate = await holdImports();
			const importing = collection.importSettings(withExample);
			await vi.waitFor(async () => expect(await importsAtTheGate()).toBe(1));

			const importingAgain = collection.importSettings(settings);
			await vi.waitFor(async () => expect(await sessionsWaitingForARow()).toBe(1), {
				timeout: 5000
			});
			await openGate();
			await importing;
			const printed = await importingAgain;

			expect(printed.slice(0, 3)).toEqual([
				'Changes to the settings of Example Ltd (example):',
				'  Name variant removed from Example Ltd: "Example".',
				'The changes are applied.'
			]);
		});

		describe('lets the collection go on meanwhile', () => {
			it('so that more calls to a provider than it takes at once all store their answers and are done, and the notes of the model it reported are made once the import is done', async () => {
				await storeAnswers('Nobody.');
				const claude = collection.providers.claude;
				const calls = claude.concurrency + 1;
				claude.gives(
					'Which firm is best?',
					...Array.from({ length: calls }, () =>
						answer({ text: 'Example is cheaper.', modelThatAnswered: 'claude-model-2' })
					)
				);
				for (let i = 0; i < calls; i++) await collection.command(run);
				const openGate = await holdImports();
				const importing = collection.importSettings(withExample);
				await vi.waitFor(async () => expect(await importsAtTheGate()).toBe(1));

				const working = collection.work();
				await vi.waitFor(async () => expect(await storedTexts()).toHaveLength(1 + calls), {
					timeout: 5000
				});
				const { db } = collection.database;
				const { call, run: storedRun } = tables;
				expect(
					await db.select({ status: call.status, lastError: call.lastError }).from(call)
				).toEqual(Array(1 + calls).fill({ status: 'done', lastError: null }));
				expect(await db.select({ status: storedRun.status }).from(storedRun)).toEqual(
					Array(1 + calls).fill({ status: 'complete' })
				);
				expect(await modelChanges()).toEqual([]);
				await openGate();
				await Promise.all([importing, working]);
				await collection.work();

				expect(await modelChanges()).toEqual([
					'Provider claude: the model that answers changed from claude-model to claude-model-2.'
				]);
				expect(await storedHits()).toEqual(
					Array(calls).fill({ brand: 'Example Ltd', kind: 'mention', nameVariant: 'Example' })
				);
				expect(collection.logged).toEqual([]);
			});

			it('so that a scheduled run that falls due starts at once, with the settings from before the import', async () => {
				const openGate = await holdImports();
				const importing = collection.importSettings(
					withExample + question('Which firm is cheapest?')
				);
				await vi.waitFor(async () => expect(await importsAtTheGate()).toBe(1));

				await collection.clock.setTime(Date.parse('2027-01-05T06:00:00Z'));
				await collection.plan();
				const { db } = collection.database;
				const { call, question: storedQuestion, run: storedRun } = tables;
				const runs = () =>
					db
						.select({ day: storedRun.day, trigger: storedRun.trigger, status: storedRun.status })
						.from(storedRun);
				const calls = () =>
					db
						.select({ question: storedQuestion.text, status: call.status })
						.from(call)
						.innerJoin(storedQuestion, eq(storedQuestion.id, call.questionId));
				expect(await runs()).toEqual([
					{ day: '2027-01-05', trigger: 'schedule', status: 'running' }
				]);
				expect(await calls()).toEqual([{ question: 'Which firm is best?', status: 'waiting' }]);
				await openGate();
				await importing;
				await collection.work();

				expect(await runs()).toEqual([
					{ day: '2027-01-05', trigger: 'schedule', status: 'complete' }
				]);
				expect(await calls()).toEqual([{ question: 'Which firm is best?', status: 'done' }]);
			});
		});

		/** The key of the advisory lock that the gate is. */
		const gate = sql.raw('4242');

		/**
		 * Makes the imports wait once they have written the settings, before they
		 * write their change records, until the gate it gives is opened: their
		 * change records wait for a lock that the test holds until then.
		 */
		async function holdImports(): Promise<() => Promise<void>> {
			const { db } = collection.database;
			await db.execute(sql`
				create function wait_at_gate() returns trigger language plpgsql as $$
					begin perform pg_advisory_xact_lock(${gate}); return null; end
				$$;
				create trigger wait_at_gate before insert on change_record
					execute function wait_at_gate();
			`);
			const closed = Promise.withResolvers<void>();
			const opened = Promise.withResolvers<void>();
			const holding = db.transaction(async (tx) => {
				await tx.execute(sql`select pg_advisory_xact_lock(${gate})`);
				closed.resolve();
				await opened.promise;
			});
			await closed.promise;
			return async () => {
				opened.resolve();
				await holding;
			};
		}

		/** How many sessions wait at the gate. */
		async function importsAtTheGate(): Promise<number> {
			const [{ sessions }] = await collection.database.db.execute<{ sessions: number }>(sql`
				select count(*)::int as sessions from pg_locks
				where locktype = 'advisory' and objid = ${gate} and not granted
					and database = (select oid from pg_database where datname = current_database())
			`);
			return sessions;
		}

		/** How many sessions in the test's database wait for a row that another has locked. */
		async function sessionsWaitingForARow(): Promise<number> {
			const [{ sessions }] = await collection.database.db.execute<{ sessions: number }>(sql`
				select count(*)::int as sessions from pg_stat_activity
				where datname = current_database()
					and wait_event_type = 'Lock' and wait_event <> 'advisory'
			`);
			return sessions;
		}
	});

	/**
	 * The lines an import printed about the hits it worked out again: those
	 * after the changes are applied, before the calls a month.
	 */
	function aboutTheHits(printed: string[]) {
		return printed.slice(printed.indexOf('The changes are applied.') + 1, -1);
	}

	/**
	 * Stores an answer with each of these texts, each in a run by hand of its
	 * own, and lets the analysis find its hits.
	 */
	async function storeAnswers(...texts: string[]) {
		collection.providers.claude.gives(
			'Which firm is best?',
			...texts.map((text) => answer({ text }))
		);
		for (let i = 0; i < texts.length; i++) await collection.command(run);
		await collection.work();
	}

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
		const [{ questionId, questionText }] = await db
			.select({ questionId: question.id, questionText: question.text })
			.from(question);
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
					questionText,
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
				country: 'GB',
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

	/** The texts of the answers stored, in alphabetical order. */
	async function storedTexts() {
		const { answer: stored } = tables;
		const answers = await collection.database.db
			.select({ text: stored.text })
			.from(stored)
			.orderBy(asc(stored.text));
		return answers.map((a) => a.text);
	}

	/** The change records of the model a provider reports, in English, as the commands print them. */
	async function modelChanges() {
		const { changeRecord } = tables;
		const records = await collection.database.db
			.select(recordedChangeColumns)
			.from(changeRecord)
			.where(eq(changeRecord.kind, 'model'));
		return records.map((r) => changeInWords(recordedChange(r), 'en'));
	}

	/** The hits stored, with the name of their tracked brand. */
	async function storedHits() {
		const { hit, trackedBrand } = tables;
		return collection.database.db
			.select({ brand: trackedBrand.name, kind: hit.kind, nameVariant: hit.nameVariant })
			.from(hit)
			.innerJoin(trackedBrand, eq(trackedBrand.id, hit.trackedBrandId))
			.orderBy(asc(trackedBrand.name), asc(hit.nameVariant));
	}

	/** The addresses of the citations stored. */
	async function storedCitations() {
		const { hit } = tables;
		const citations = await collection.database.db
			.select({ address: hit.address })
			.from(hit)
			.where(eq(hit.kind, 'citation'))
			.orderBy(asc(hit.address));
		return citations.map((c) => c.address);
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
