import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, inject, it } from 'vitest';
import { createLog } from '#lib/server/log.ts';
import { createTestDatabase, type TestDatabase } from '#test/database.ts';
import { noteWorkerHeartbeat } from './planner.ts';

// It runs straight from the TypeScript sources, with Node and no build step, as the worker does.
const healthCheck = fileURLToPath(new URL('health-check.ts', import.meta.url));

describe('the worker’s health check', () => {
	let database: TestDatabase;

	beforeEach(async () => (database = await createTestDatabase(inject('postgresUrl'))));
	afterEach(() => database.drop());

	/** Lets the planner note the worker's heartbeat this many minutes ago, by the real clock. */
	async function heartbeatAgo(minutes: number) {
		await noteWorkerHeartbeat({
			db: database.db,
			clock: { now: () => Date.now() - minutes * 60_000 },
			log: createLog({ write: () => {} })
		});
	}

	/** Runs the health check, as Compose does, and gives its exit code and what it printed. */
	async function check(databaseUrl = database.url) {
		const checking = spawn(process.execPath, [healthCheck], {
			env: { ...process.env, DATABASE_URL: databaseUrl }
		});
		let output = '';
		checking.stdout.on('data', (chunk) => (output += chunk));
		checking.stderr.on('data', (chunk) => (output += chunk));
		const code = await new Promise<number | null>((resolve) => checking.once('close', resolve));
		return { code, output };
	}

	it('succeeds while the heartbeat is at most 5 minutes old', async () => {
		await heartbeatAgo(4.5);

		const { code, output } = await check();

		expect(output).toMatch(/^info worker: The worker last began to plan at \S+ \S+ UTC\.\n$/);
		expect(code).toBe(0);
	});

	it('fails when the heartbeat is older than 5 minutes', async () => {
		await heartbeatAgo(5.5);

		const { code, output } = await check();

		expect(output).toMatch(
			/^warn worker: The worker last began to plan at \S+ \S+ UTC, more than 5 minutes ago\.\n$/
		);
		expect(code).toBe(1);
	});

	it('fails when the worker has never begun to plan', async () => {
		const { code, output } = await check();

		expect(output).toBe('warn worker: The worker has never begun to plan.\n');
		expect(code).toBe(1);
	});

	it('fails when the database cannot be reached', async () => {
		// Nothing listens on port 1.
		const { code, output } = await check('postgres://postgres:password@127.0.0.1:1/postgres');

		expect(output).toMatch(
			/^error worker: The heartbeat of the worker cannot be read: .*ECONNREFUSED.*\n$/
		);
		expect(code).toBe(1);
	});
});
