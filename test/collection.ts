import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { TestClock, type PgBoss } from 'pg-boss';
import { inject } from 'vitest';
import { health } from '#lib/server/health.ts';
import { createLog } from '#lib/server/log.ts';
import { attemptTimeout as defaultAttemptTimeout } from '../src/worker/calls.ts';
import type { Command, Context } from '../src/worker/command.ts';
import { importSettings } from '../src/worker/commands/import.ts';
import { startWorker } from '../src/worker/jobs.ts';
import { keySourceFrom } from '../src/worker/keys.ts';
import { analysisQueue, plannerQueue, startBoss } from '../src/worker/queue.ts';
import { createTestDatabase, type TestDatabase } from './database.ts';
import { FakeProvider } from './fake-provider.ts';

/**
 * The collection as a whole, for tests at its seam: a database of the test's
 * own, the job queue in it on a clock that the test sets, the worker's jobs
 * started in the test's process, and fake providers in place of the real ones.
 */
export interface Collection {
	database: TestDatabase;
	clock: TestClock;
	boss: PgBoss;
	providers: Record<string, FakeProvider>;
	/** The lines the commands have printed. */
	output: string[];
	/** What the commands have written to standard output as files, chunk by chunk. */
	written: Buffer[];
	/** The lines the worker, the app and the commands have logged, on the test's clock. */
	logged: string[];
	context: Context;
	/** Runs a command, as the CLI would. */
	command(command: Command, ...args: string[]): Promise<void>;
	/**
	 * Imports a settings file with this text, and gives the lines the import
	 * printed, which go to no output.
	 */
	importSettings(toml: string): Promise<string[]>;
	/**
	 * Lets the worker plan the scheduled runs at the clock's time, as it does
	 * every minute, and leaves their calls waiting for `work()`.
	 */
	plan(): Promise<void>;
	/** Lets the worker make every call that is due, and returns when none is left. */
	work(): Promise<void>;
	/**
	 * Asks the app's `/health` at the clock's time, as a monitor would, with
	 * these environment variables, and gives its status and text.
	 */
	health(env?: Record<string, string | undefined>): Promise<{ status: number; text: string }>;
	/**
	 * Stops the worker, giving calls still being made a second to end, and starts
	 * it again, as a deploy or a restart of the server would.
	 */
	restartWorker(): Promise<void>;
	/**
	 * Makes every analysis fail, as when the database refuses what it writes,
	 * with the error `refused by the test`, until `mendAnalysis()`.
	 */
	breakAnalysis(): Promise<void>;
	/** Lets the analysis succeed again after `breakAnalysis()`. */
	mendAnalysis(): Promise<void>;
	/** Stops the job queue and drops the database. */
	stop(): Promise<void>;
}

export interface CollectionOptions {
	/** The time to start the clock at, such as `2027-01-05T06:00:00Z`. */
	now: string;
	/** The providers, by name; by default fake ones named claude, chatgpt and gemini. */
	providers?: Record<string, FakeProvider>;
	/** How long an attempt of a call may take, in real milliseconds; by default as long as in the worker. */
	attemptTimeout?: number;
	/**
	 * The database, such as one with the schema of an earlier release that the
	 * test has migrated; by default a fresh one. It is dropped when the collection stops.
	 */
	database?: TestDatabase;
	/**
	 * The environment that the API keys come from, as `.env` gives it: the
	 * providers' keys and the key secret; by default none of them.
	 */
	env?: Record<string, string | undefined>;
	/**
	 * Whether the worker asks GitHub for the latest release, and `status`
	 * tells of a newer one; by default not.
	 */
	checkForReleases?: boolean;
	/**
	 * The GitHub that the worker asks, as a fetch; by default one that fails
	 * the test, since no test reaches GitHub.
	 */
	gitHubFetch?: typeof fetch;
	/** How long GitHub has to answer, in real milliseconds; by default as long as in the worker. */
	releaseTimeout?: number;
}

/**
 * Starts the collection for a test. Use it like this:
 *
 *     let collection: Collection;
 *     beforeEach(async () => (collection = await startCollection({ now: '2027-01-05T06:00:00Z' })));
 *     afterEach(() => collection.stop());
 */
export async function startCollection({
	now,
	providers,
	attemptTimeout = defaultAttemptTimeout,
	database: given,
	env = {},
	checkForReleases = false,
	gitHubFetch = () => {
		throw new Error('No test reaches GitHub: give the collection a gitHubFetch of its own.');
	},
	releaseTimeout
}: CollectionOptions): Promise<Collection> {
	providers ??= {
		claude: new FakeProvider(),
		chatgpt: new FakeProvider(),
		gemini: new FakeProvider()
	};
	const database = given ?? (await createTestDatabase(inject('postgresUrl')));
	const clock = new TestClock(now);
	const output: string[] = [];
	const written: Buffer[] = [];
	const logged: string[] = [];
	const log = createLog({ clock, write: (line) => logged.push(line) });
	const startWorkerBoss = () => startBoss(database.url, providers, { clock, worker: true, log });
	const context: Context = {
		db: database.db,
		boss: await startWorkerBoss(),
		clock,
		providers,
		keys: keySourceFrom(env),
		attemptTimeout,
		// The tests' workers allow private destinations, so that they reach the fake receiver.
		allowPrivateDestinations: true,
		// The tests' workers look for a job every 15 seconds of the clock, not
		// every 2. The looks fire only while a test ticks the clock, one after
		// another, each waiting for the database, so a test that ticks for
		// minutes, as the schedule's do, would take longer the slower the
		// database is. The planner's job, which pg-boss sends within 30 seconds
		// of its minute, is still taken within that minute.
		pollingInterval: 15_000,
		checkForReleases,
		gitHubFetch,
		releaseTimeout,
		log,
		print: (line) => output.push(line),
		async write(file) {
			for await (const chunk of file) {
				written.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string));
			}
		},
		// What the commands write goes to the test, as to a pipe, unless a test says otherwise.
		toTerminal: false,
		publicAddress: 'https://visibility.example.com'
	};
	let worker = await startWorker(context);
	// The worker starts the analysis when it starts. Once that has run, with
	// nothing to analyse, no analysis is under way that the test did not start.
	await context.boss.drain(analysisQueue);
	const folder = await mkdtemp(join(tmpdir(), 'collection-'));

	return {
		database,
		clock,
		get boss() {
			return context.boss;
		},
		providers,
		output,
		written,
		logged,
		context,
		command: (command, ...args) => command(context, args),
		async importSettings(toml) {
			const printed: string[] = [];
			await importSettingsText({ ...context, print: (line) => printed.push(line) }, folder, toml);
			return printed;
		},
		async plan() {
			await context.boss.send(plannerQueue);
			await context.boss.drain(plannerQueue);
		},
		async work() {
			await context.boss.drain();
		},
		async health(env = {}) {
			const response = await health({ db: database.db, clock, env, log: context.log });
			return { status: response.status, text: await response.text() };
		},
		async restartWorker() {
			await worker.stop(1000);
			context.boss = await startWorkerBoss();
			worker = await startWorker(context);
		},
		async breakAnalysis() {
			await database.db.execute(sql`
				create function refuse_analysis() returns trigger language plpgsql as $$
					begin raise exception 'refused by the test'; end
				$$;
				create trigger refuse_analysis before insert on analysis_record
					execute function refuse_analysis();
			`);
		},
		async mendAnalysis() {
			await database.db.execute(sql`
				drop trigger refuse_analysis on analysis_record;
				drop function refuse_analysis();
			`);
		},
		async stop() {
			await worker.stop(2000);
			await database.drop();
			await rm(folder, { recursive: true });
		}
	};
}

/**
 * Imports a settings file with this text, as `import <file>` does: from a file
 * that it writes in the folder, and replaces there the next time.
 */
export async function importSettingsText(context: Context, folder: string, toml: string) {
	const file = join(folder, 'settings.toml');
	await writeFile(file, toml);
	await importSettings(context, [file]);
}
