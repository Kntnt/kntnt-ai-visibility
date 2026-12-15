import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { and, eq } from 'drizzle-orm';
import { PgBoss } from 'pg-boss';
import { inject } from 'vitest';
import { organisation, question } from '#lib/server/db/schema.ts';
import { exportFile, type ExportRequest } from '#lib/server/exports.ts';
import { createLog } from '#lib/server/log.ts';
import {
	answersBehind,
	answersCounted,
	dailyCounts,
	workOutMetrics,
	type AnswersBehind,
	type AnswersCounted,
	type AnswersRequest,
	type CountsRequest,
	type DailyCounts,
	type Metrics,
	type MetricsRequest
} from '#lib/server/metrics.ts';
import type { Table } from '#lib/server/writers/table.ts';
import { attemptTimeout } from '../src/worker/calls.ts';
import type { Context } from '../src/worker/command.ts';
import { storeAnswers, storeFailedCalls, type AnswerOptions, type CallOptions } from './answers.ts';
import { importSettingsText } from './collection.ts';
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
	/** Gives the answers behind one of the organisation's figures, 25 to a page unless the request says otherwise. */
	answers(
		request: Omit<AnswersRequest, 'organisationId' | 'perPage'> & { perPage?: number }
	): Promise<AnswersBehind>;
	/** Gives the organisation's daily counts. */
	dailyCounts(request: Omit<CountsRequest, 'organisationId'>): Promise<DailyCounts>;
	/** Gives every answer of the organisation's counted, page after page. */
	answersCounted(request: Omit<CountsRequest, 'organisationId'>): Promise<AnswersCounted>;
	/**
	 * Gives what one of the organisation's files holds, with its columns and
	 * rows, made at the time given, or else at 10:15 UTC on 1 February 2027.
	 */
	exportFile(
		request: Omit<ExportRequest, 'organisationId' | 'madeAt'> & { madeAt?: Date }
	): Promise<Table>;
	/** The id of the organisation's question with this text, which a request names it by. */
	questionId(text: string): Promise<string>;
	/** Drops the database. */
	drop(): Promise<void>;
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
	const database = await createTestDatabase(inject('postgresUrl'));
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
		keys: { env: {}, secret: undefined },
		attemptTimeout,
		allowPrivateDestinations: true,
		log: createLog({ write: () => {} }),
		print: () => {},
		// The import writes no file.
		write: () => Promise.resolve(),
		toTerminal: false
	};

	async function importFile(toml: string, at = '2027-01-05T09:30:00Z') {
		now = Date.parse(at);
		await importSettingsText(context, folder, toml);
	}
	await importFile(settings);
	const [{ organisationId }] = await db
		.select({ organisationId: organisation.id })
		.from(organisation);

	return {
		database,
		organisationId,
		importSettings: importFile,
		store: (...answers) => storeAnswers(db, organisationId, answers),
		storeFailedCalls: (...calls) => storeFailedCalls(db, organisationId, calls),
		metrics: (request) => workOutMetrics(db, { organisationId, ...request }),
		answers: (request) => answersBehind(db, { organisationId, perPage: 25, ...request }),
		dailyCounts: (request) => dailyCounts(db, { organisationId, ...request }),
		answersCounted: (request) => answersCounted(db, { organisationId, ...request }),
		exportFile: (request) =>
			exportFile(db, { organisationId, madeAt: new Date('2027-02-01T10:15:00Z'), ...request }),
		async questionId(text) {
			const [asked] = await db
				.select({ id: question.id })
				.from(question)
				.where(and(eq(question.organisationId, organisationId), eq(question.text, text)));
			if (asked === undefined) throw new Error(`There is no question "${text}".`);
			return asked.id;
		},
		async drop() {
			await database.drop();
			await rm(folder, { recursive: true });
		}
	};
}
