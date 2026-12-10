import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TestClock, type PgBoss } from 'pg-boss';
import type { Command, Context } from '../src/worker/command.ts';
import { importSettings } from '../src/worker/commands/import.ts';
import { startWorker } from '../src/worker/jobs.ts';
import { plannerQueue, startBoss } from '../src/worker/queue.ts';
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
	context: Context;
	/** Runs a command, as the CLI would. */
	command(command: Command, ...args: string[]): Promise<void>;
	/** Imports a settings file with this text, printing nothing. */
	importSettings(toml: string): Promise<void>;
	/**
	 * Lets the worker plan the scheduled runs at the clock's time, as it does
	 * every few minutes, and leaves their calls waiting for `work()`.
	 */
	plan(): Promise<void>;
	/** Lets the worker make every call that is due, and returns when none is left. */
	work(): Promise<void>;
	/** Stops the job queue and drops the database. */
	stop(): Promise<void>;
}

export interface CollectionOptions {
	/** The time to start the clock at, such as `2027-01-05T06:00:00Z`. */
	now: string;
	/** The providers, by name; by default fake ones named claude, chatgpt and gemini. */
	providers?: Record<string, FakeProvider>;
}

/**
 * Starts the collection for a test. Use it like this:
 *
 *     let collection: Collection;
 *     beforeEach(async () => (collection = await startCollection({ now: '2027-01-05T06:00:00Z' })));
 *     afterEach(() => collection.stop());
 */
export async function startCollection({ now, providers }: CollectionOptions): Promise<Collection> {
	providers ??= {
		claude: new FakeProvider(),
		chatgpt: new FakeProvider(),
		gemini: new FakeProvider()
	};
	const database = await createTestDatabase();
	const clock = new TestClock(now);
	const boss = await startBoss(database.url, providers, { clock, worker: true });
	const output: string[] = [];
	const context: Context = {
		db: database.db,
		boss,
		clock,
		providers,
		print: (line) => output.push(line)
	};
	await startWorker(context);
	const folder = await mkdtemp(join(tmpdir(), 'collection-'));

	return {
		database,
		clock,
		boss,
		providers,
		output,
		context,
		command: (command, ...args) => command(context, args),
		async importSettings(toml) {
			const file = join(folder, 'settings.toml');
			await writeFile(file, toml);
			await importSettings({ ...context, print: () => {} }, [file]);
		},
		async plan() {
			await boss.send(plannerQueue);
			await boss.drain(plannerQueue);
		},
		async work() {
			await boss.drain();
		},
		async stop() {
			await boss.stop({ graceful: true, timeout: 2000 });
			await database.drop();
			await rm(folder, { recursive: true });
		}
	};
}
