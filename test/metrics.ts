import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { and, eq, inArray } from 'drizzle-orm';
import { PgBoss } from 'pg-boss';
import { rulesVersion, type SourceReference } from '#lib/analysis/index.ts';
import type { FinishReason } from '#lib/server/db/collection.schema.ts';
import {
	analysisRecord,
	answer,
	call,
	organisation,
	question,
	run
} from '#lib/server/db/schema.ts';
import { analyseAnswers, readAnalysisSettings } from '#lib/server/hits.ts';
import { workOutMetrics, type Metrics, type MetricsRequest } from '#lib/server/metrics.ts';
import { attemptTimeout } from '../src/worker/calls.ts';
import type { Context } from '../src/worker/command.ts';
import { importSettings } from '../src/worker/commands/import.ts';
import { createTestDatabase, type TestDatabase } from './database.ts';
import { FakeProvider } from './fake-provider.ts';

/**
 * An organisation's stored answers, for tests at the metrics' seam: a database
 * of the test's own, with the organisation's settings imported by the real
 * import, and answers stored in it under real runs and calls, and analysed by
 * the real analysis, on the days, from the providers and to the questions the
 * test chooses.
 */
export interface MetricsTest {
	database: TestDatabase;
	/** The id of the organisation, `example` unless its settings name another. */
	organisationId: string;
	/**
	 * Imports a settings file with this text for the organisation, printing
	 * nothing, at this time, by default 2027-01-05T09:30:00Z, which its change
	 * records then hold.
	 */
	importSettings(toml: string, at?: string): Promise<void>;
	/**
	 * Stores the answers, each in a call of its own, in the run of its day:
	 * the day's scheduled run, or for an answer said to be from a run by hand,
	 * a run by hand of its own day. Then it analyses them, unless they are
	 * said to await analysis.
	 */
	store(...answers: AnswerOptions[]): Promise<void>;
	/** Stores calls that failed, and so gave no answer, in the runs of their days. */
	storeFailedCalls(...calls: CallOptions[]): Promise<void>;
	/** Works out the organisation's metrics. */
	metrics(request: Omit<MetricsRequest, 'organisationId'>): Promise<Metrics>;
	/** Drops the database. */
	drop(): Promise<void>;
}

/** A call, as a test chooses it. */
export interface CallOptions {
	/** The day of its run, as `YYYY-MM-DD`, in the organisation's time zone. */
	day: string;
	/** The provider asked; claude unless given. */
	provider?: string;
	/** The question's text; by default the first of the organisation's questions, in the order of their texts. */
	question?: string;
	/** How its run started; by the schedule unless given. */
	trigger?: 'schedule' | 'hand';
}

/** An answer, as a test chooses it. */
export interface AnswerOptions extends CallOptions {
	/** `Nobody.` unless given. */
	text?: string;
	/** None unless given. */
	sourceReferences?: SourceReference[];
	/** `stop` unless given. */
	finishReason?: FinishReason;
	/** When the provider answered, such as `2027-01-11T00:20:00+01:00`; by default a minute after its run started, at noon UTC on its day. */
	answeredAt?: string;
	/**
	 * Its analysis: current unless given; none, as an answer just stored has;
	 * or outdated, made by an older version of the rules.
	 */
	analysis?: 'current' | 'none' | 'outdated';
}

/**
 * Starts a test at the metrics' seam with an organisation that has these
 * settings. Use it like this:
 *
 *     let test: MetricsTest;
 *     beforeEach(async () => (test = await startMetricsTest(settingsFile(...))));
 *     afterEach(() => test.drop());
 */
export async function startMetricsTest(settings: string): Promise<MetricsTest> {
	const database = await createTestDatabase();
	const { db } = database;
	const folder = await mkdtemp(join(tmpdir(), 'metrics-'));
	let now = Date.parse('2027-01-05T09:30:00Z');
	const context: Context = {
		db,
		// The import sends no jobs, so the job queue is never started.
		boss: new PgBoss(database.url),
		clock: { now: () => now },
		providers: {
			claude: new FakeProvider(),
			chatgpt: new FakeProvider(),
			gemini: new FakeProvider()
		},
		attemptTimeout,
		log: () => {},
		print: () => {}
	};

	async function importFile(toml: string, at = '2027-01-05T09:30:00Z') {
		now = Date.parse(at);
		const file = join(folder, 'settings.toml');
		await writeFile(file, toml);
		await importSettings(context, [file]);
	}
	await importFile(settings);
	const [{ organisationId }] = await db
		.select({ organisationId: organisation.id })
		.from(organisation);

	/** Stores the calls, each in the run of its day, and gives their ids in the same order. */
	async function storeCalls(calls: CallOptions[], status: 'done' | 'failed'): Promise<string[]> {
		const questions = await db
			.select({ id: question.id, text: question.text })
			.from(question)
			.where(eq(question.organisationId, organisationId))
			.orderBy(question.text);
		const runs = new Map<string, string>();
		const values = [];
		for (const c of calls) {
			const trigger = c.trigger ?? 'schedule';
			const key = `${c.day} ${trigger}`;
			if (!runs.has(key)) runs.set(key, await runOf(c.day, trigger));
			const asked =
				c.question === undefined ? questions[0] : questions.find((q) => q.text === c.question);
			if (!asked) throw new Error(`There is no question "${c.question}".`);
			values.push({
				runId: runs.get(key)!,
				questionId: asked.id,
				provider: c.provider ?? 'claude',
				status,
				attempts: 1,
				lastError: status === 'failed' ? 'Overloaded.' : null,
				inputTokens: 10,
				outputTokens: 100,
				searches: 0
			});
		}
		if (values.length === 0) return [];
		const stored = await db.insert(call).values(values).returning({ id: call.id });
		return stored.map((c) => c.id);
	}

	/** The day's scheduled run, or a new run by hand on the day. */
	async function runOf(day: string, trigger: 'schedule' | 'hand'): Promise<string> {
		if (trigger === 'schedule') {
			const [scheduled] = await db
				.select({ id: run.id })
				.from(run)
				.where(
					and(eq(run.organisationId, organisationId), eq(run.day, day), eq(run.trigger, trigger))
				);
			if (scheduled) return scheduled.id;
		}
		const [started] = await db
			.insert(run)
			.values({ organisationId, day, trigger, startedAt: startOf(day), status: 'complete' })
			.returning({ id: run.id });
		return started.id;
	}

	return {
		database,
		organisationId,
		importSettings: importFile,
		async store(...answers) {
			const callIds = await storeCalls(answers, 'done');
			if (callIds.length === 0) return;
			const stored = await db
				.insert(answer)
				.values(
					answers.map((a, i) => {
						const provider = a.provider ?? 'claude';
						const askedAt = startOf(a.day);
						return {
							callId: callIds[i],
							modelAskedFor: `${provider}-model`,
							modelThatAnswered: `${provider}-model`,
							effort: 'medium',
							webSearch: true,
							location: 'GB',
							longestAnswer: 16000,
							askedAt,
							answeredAt: a.answeredAt
								? new Date(a.answeredAt)
								: new Date(askedAt.getTime() + 60_000),
							text: a.text ?? 'Nobody.',
							sourceReferences: a.sourceReferences ?? [],
							finishReason: a.finishReason ?? 'stop',
							rawFinishReason: null,
							inputTokens: 10,
							outputTokens: 100,
							searches: 0,
							rawResponses: []
						};
					})
				)
				.returning({ id: answer.id, text: answer.text, sourceReferences: answer.sourceReferences });

			const analysed = stored.filter((_, i) => (answers[i].analysis ?? 'current') !== 'none');
			await db.transaction(async (tx) =>
				analyseAnswers(tx, analysed, await readAnalysisSettings(tx, organisationId))
			);
			const outdated = stored.filter((_, i) => answers[i].analysis === 'outdated');
			if (outdated.length > 0) {
				await db
					.update(analysisRecord)
					.set({ rulesVersion: rulesVersion - 1 })
					.where(
						inArray(
							analysisRecord.answerId,
							outdated.map((a) => a.id)
						)
					);
			}
		},
		async storeFailedCalls(...calls) {
			await storeCalls(calls, 'failed');
		},
		metrics: (request) => workOutMetrics(db, { organisationId, ...request }),
		async drop() {
			await database.drop();
			await rm(folder, { recursive: true });
		}
	};
}

/** When a run of the day starts: at noon UTC, which is on the same day in nearly every time zone. */
function startOf(day: string): Date {
	return new Date(`${day}T12:00:00Z`);
}
