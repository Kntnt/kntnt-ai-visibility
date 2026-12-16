import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer, type AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, inject, it } from 'vitest';
import {
	createTestDatabase,
	createTestDatabaseAt,
	lastMigrationBut,
	type TestDatabase
} from '#test/database.ts';
import packageJson from '../../package.json' with { type: 'json' };

// The worker runs straight from the TypeScript sources, with Node and no build step.
const main = fileURLToPath(new URL('main.ts', import.meta.url));

describe('the worker', () => {
	let database: TestDatabase;

	beforeEach(async () => (database = await createTestDatabase(inject('postgresUrl'))));
	afterEach(() => database.drop());

	it('starts from the sources, reaches the database, names its release and stops when told to', async () => {
		const worker = spawn(process.execPath, [main], {
			// Asking GitHub for no release, since no test reaches GitHub.
			env: { ...process.env, DATABASE_URL: database.url, AI_VISIBILITY_CHECK_FOR_RELEASES: 'false' }
		});
		let output = '';
		worker.stderr.on('data', (chunk) => (output += chunk));
		const started = new Promise<void>((resolve) =>
			worker.stdout.on('data', (chunk) => {
				output += chunk;
				if (output.includes('started')) resolve();
			})
		);
		// Once its output is read to the end, too.
		const exited = new Promise<number | null>((resolve) => worker.once('close', resolve));

		await Promise.race([started, exited]);
		worker.kill('SIGTERM');
		const code = await exited;

		expect(output).toBe(
			`info worker: Konzilo AI Visibility ${packageJson.version} started\n` +
				'info worker: The worker has stopped.\n'
		);
		expect(code).toBe(0);
	});

	it('refuses to start with a key secret shorter than 32 characters, in one line', async () => {
		const { output, code } = await runWorker({
			DATABASE_URL: database.url,
			AI_VISIBILITY_KEY_SECRET: 'too short'
		});

		expect(output).toBe(
			'error worker: AI_VISIBILITY_KEY_SECRET has 9 characters; it needs at least 32. Make one with openssl rand -base64 32.\n'
		);
		expect(code).toBe(1);
	});

	it('names every mistake in the environment at once, a line each, and refuses to start', async () => {
		const { output, code } = await runWorker({
			AI_VISIBILITY_ADDRESS: 'https://visibility.example.com',
			AI_VISIBILITY_HTTPS_PORT: '127.0.0.1:https',
			AI_VISIBILITY_KEY_SECRET: 'too short',
			AI_VISIBILITY_ALLOW_PRIVATE_DESTINATIONS: 'maybe'
		});

		expect(output).toBe(
			"error worker: DATABASE_URL is not set. Set it to the database's address, such as postgres://postgres:password@localhost:5432/postgres.\n" +
				'error worker: AI_VISIBILITY_ADDRESS is "https://visibility.example.com"; it needs the host name alone, such as visibility.example.com.\n' +
				'error worker: AI_VISIBILITY_HTTPS_PORT is "127.0.0.1:https"; it needs a port, such as 443, or 127.0.0.1:8443 to keep it to the machine.\n' +
				'error worker: AI_VISIBILITY_KEY_SECRET has 9 characters; it needs at least 32. Make one with openssl rand -base64 32.\n' +
				'error worker: AI_VISIBILITY_ALLOW_PRIVATE_DESTINATIONS is "maybe", which it doesn\'t take. Set it to true, 1 or yes to allow private destinations, or leave it out.\n'
		);
		expect(code).toBe(1);
	});

	it("refuses to start, in one line without its password, where the database can't be reached", async () => {
		const { output, code } = await runWorker({
			DATABASE_URL: 'postgres://postgres:never-shown@127.0.0.1:1/postgres'
		});

		expect(output).toBe(
			"error worker: The database at 127.0.0.1:1 can't be reached: connect ECONNREFUSED 127.0.0.1:1.\n"
		);
		expect(code).toBe(1);
	});

	it('refuses to start on a database that lacks the latest migration', async () => {
		const behind = await createTestDatabaseAt(inject('postgresUrl'), await lastMigrationBut(1));
		try {
			const { output, code } = await runWorker({ DATABASE_URL: behind.url });

			expect(output).toBe(
				'error worker: The database lacks migrations of this release. Run docker compose up, which runs migrate first.\n'
			);
			expect(code).toBe(1);
		} finally {
			await behind.drop();
		}
	});

	it("refuses to start on a database with a migration that its release doesn't carry", async () => {
		await database.db.$client`
			insert into drizzle.__drizzle_migrations (hash, created_at)
			values ('of a later release', ${Date.parse('2099-01-01')})`;

		const { output, code } = await runWorker({ DATABASE_URL: database.url });

		expect(output).toBe(
			'error worker: The database is migrated by a later release than this one. Run that release, or restore the backup made before it.\n'
		);
		expect(code).toBe(1);
	});

	it('stops at once when told to while it starts', async () => {
		// A database that takes the worker's connection and never answers, so
		// that the worker is still starting when it is told to stop.
		const silent = createServer();
		const reached = new Promise<void>((resolve) => silent.once('connection', () => resolve()));
		silent.listen(0, '127.0.0.1');
		await once(silent, 'listening');
		const { port } = silent.address() as AddressInfo;
		try {
			const worker = spawn(process.execPath, [main], {
				env: {
					...othersThanTheTools(),
					DATABASE_URL: `postgres://postgres@127.0.0.1:${port}/postgres`
				}
			});
			let output = '';
			worker.stdout.on('data', (chunk) => (output += chunk));
			worker.stderr.on('data', (chunk) => (output += chunk));
			const ended = new Promise<number | null>((resolve) => worker.once('close', resolve));

			await reached;
			worker.kill('SIGTERM');

			expect(await ended).toBe(0);
			expect(output).toBe('info worker: The worker has stopped.\n');
		} finally {
			silent.close();
		}
	});
});

/**
 * Runs the worker with the tool's variables given, and none of those of the
 * environment that the tests run in, and gives what it wrote to standard
 * output and standard error, and its exit code, once it has ended: by itself,
 * or when told to stop once it says that it has started.
 */
async function runWorker(
	variables: Record<string, string>
): Promise<{ output: string; code: number | null }> {
	const worker = spawn(process.execPath, [main], {
		env: { ...othersThanTheTools(), ...variables }
	});
	let output = '';
	worker.stderr.on('data', (chunk) => (output += chunk));
	worker.stdout.on('data', (chunk) => {
		output += chunk;
		if (output.includes('started')) worker.kill('SIGTERM');
	});
	const code = await new Promise<number | null>((resolve) => worker.once('close', resolve));
	return { output, code };
}

/** The environment that the tests run in, without the variables that the tool reads. */
function othersThanTheTools(): NodeJS.ProcessEnv {
	return Object.fromEntries(
		Object.entries(process.env).filter(
			([name]) =>
				!name.startsWith('AI_VISIBILITY_') &&
				!['DATABASE_URL', 'ORIGIN', 'BETTER_AUTH_SECRET'].includes(name)
		)
	);
}
