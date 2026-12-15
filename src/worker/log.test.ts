import { sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startCollection, type Collection } from '#test/collection.ts';
import { failure } from '#test/fake-provider.ts';
import { provider, question, settingsFile } from '#test/settings-file.ts';
import { run } from './commands/run.ts';

// The worker's log, at the collection's seam: the failures that it logs, one
// line each, and what it never logs. The worker runs in the test's process on
// the test's clock, with fake providers.

describe('the worker’s log', () => {
	let collection: Collection;

	// A Monday, at the time of day of the organisation's run, in London, which is on UTC in winter.
	beforeEach(async () => {
		collection = await startCollection({
			now: '2027-01-04T06:00:00Z',
			env: { AI_VISIBILITY_CLAUDE_API_KEY: 'sk-the-key-that-is-never-logged' }
		});
		await collection.importSettings(
			settingsFile({}, provider('claude'), question('Which firm is best?'))
		);
	});
	afterEach(() => collection.stop());

	/** Makes the database refuse what is written to the table, with the error `refused by the test`. */
	async function refuse(table: 'run' | 'call') {
		await collection.database.db.execute(
			sql.raw(`
				create function refuse_${table}() returns trigger language plpgsql as $$
					begin raise exception 'refused by the test'; end
				$$;
				create trigger refuse_${table} before insert or update on ${table}
					for each row execute function refuse_${table}();
			`)
		);
	}

	it('logs a failure to plan the runs in one line, by the database’s reason, without the query', async () => {
		await refuse('run');

		await collection.plan();

		expect(collection.logged).toEqual([
			'error planner: The runs could not be planned: refused by the test'
		]);
	});

	it('logs a failure to plan the deliveries in one line', async () => {
		await collection.database.db.execute(sql`alter table destination rename to destination_gone`);

		await collection.plan();

		expect(collection.logged).toEqual([
			'error planner: The deliveries could not be planned: relation "destination" does not exist'
		]);
	});

	it('logs a job that fails in its queue in one line, by the database’s reason, without the query', async () => {
		await collection.command(run);
		await refuse('call');

		await collection.work();

		expect(collection.logged).toEqual([
			expect.stringMatching(
				/^error calls: The job [\w-]+ of the queue call\.claude failed: refused by the test$/
			)
		]);
	});

	it('logs a warning of the job queue in one line', async () => {
		// pg-boss warns when the database holds a later version of its schema than its own.
		await collection.database.db.execute(sql`update pgboss.version set version = version + 1`);

		await collection.restartWorker();

		expect(collection.logged).toEqual([
			expect.stringMatching(/^warn queue: The database has pg-boss schema version \d+, newer than/)
		]);
	});

	it('logs a call that fails, never with its API key', async () => {
		collection.providers.claude.gives('Which firm is best?', failure('Invalid API key.'));

		await collection.plan();
		await collection.work();

		expect(collection.providers.claude.asked.map((asked) => asked.apiKey)).toEqual([
			'sk-the-key-that-is-never-logged'
		]);
		expect(collection.logged).toEqual([
			'error calls: The call of "Which firm is best?" to claude for example failed after 1 attempt: Invalid API key.'
		]);
	});
});
