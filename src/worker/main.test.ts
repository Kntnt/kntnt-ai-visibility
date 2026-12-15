import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, inject, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '#test/database.ts';
import packageJson from '../../package.json' with { type: 'json' };

// The worker runs straight from the TypeScript sources, with Node and no build step.
const main = fileURLToPath(new URL('main.ts', import.meta.url));

describe('the worker', () => {
	let database: TestDatabase;

	beforeEach(async () => (database = await createTestDatabase(inject('postgresUrl'))));
	afterEach(() => database.drop());

	it('starts from the sources, reaches the database, names its release and stops when told to', async () => {
		const worker = spawn(process.execPath, [main], {
			env: { ...process.env, DATABASE_URL: database.url }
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
			`info worker: Kntnt AI Visibility ${packageJson.version} started\n` +
				'info worker: The worker has stopped.\n'
		);
		expect(code).toBe(0);
	});

	it('refuses to start with a key secret shorter than 32 characters', async () => {
		const worker = spawn(process.execPath, [main], {
			env: { ...process.env, DATABASE_URL: database.url, AI_VISIBILITY_KEY_SECRET: 'too short' }
		});
		let output = '';
		worker.stdout.on('data', (chunk) => (output += chunk));
		worker.stderr.on('data', (chunk) => (output += chunk));
		const code = await new Promise<number | null>((resolve) => worker.once('close', resolve));

		expect(output).toContain(
			'The key secret, AI_VISIBILITY_KEY_SECRET, has 9 characters, and needs at least 32'
		);
		expect(output).not.toContain('started');
		expect(code).not.toBe(0);
	});
});
