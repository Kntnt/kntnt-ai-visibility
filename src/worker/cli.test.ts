import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '#test/database.ts';

// The commands run straight from the TypeScript sources, with Node and no build step.
const cli = fileURLToPath(new URL('cli.ts', import.meta.url));
const exampleSettings = fileURLToPath(new URL('../../settings.example.toml', import.meta.url));

describe('the command line', () => {
	let database: TestDatabase;

	beforeEach(async () => {
		database = await createTestDatabase();
		await database.db.execute(
			sql`insert into organisation (id, name, slug, created_at)
				values ('org-1', 'Example Ltd', 'example', now())`
		);
	});
	afterEach(() => database.drop());

	const run = (...args: string[]) =>
		spawnSync(process.execPath, [cli, ...args], {
			encoding: 'utf8',
			env: { ...process.env, DATABASE_URL: database.url }
		});

	it('runs status from the sources and reaches the database', () => {
		const result = run('status', 'example');

		expect(result.stderr).toBe('');
		expect(result.stdout).toBe('Organisation: Example Ltd (example)\nDatabase: reached\n');
		expect(result.status).toBe(0);
	});

	it('prints a failure and exits with 1', () => {
		const result = run('status', 'unknown');

		expect(result.stderr).toBe('There is no organisation with the slug "unknown".\n');
		expect(result.status).toBe(1);
	});

	it('names the commands when given none it knows', () => {
		const result = run('nonsense');

		expect(result.stderr).toBe(
			'There is no command "nonsense". The commands are: import, status.\n'
		);
		expect(result.status).toBe(1);
	});

	it('imports the example settings file cleanly, and again with no changes', () => {
		const first = run('import', exampleSettings);

		expect(first.stderr).toBe('');
		expect(first.stdout).toMatch(/^Changes to the settings of Example Ltd \(example\):\n/);
		expect(first.stdout).toMatch(
			/\nThe settings give about 52 calls a month: 3 active questions, 2 providers switched on, 2 times a week.\n$/
		);
		expect(first.status).toBe(0);

		const second = run('import', exampleSettings);

		expect(second.stdout).toBe(
			'The settings of Example Ltd (example) are unchanged.\n' +
				'The settings give about 52 calls a month: 3 active questions, 2 providers switched on, 2 times a week.\n'
		);
		expect(second.status).toBe(0);
	});
});
