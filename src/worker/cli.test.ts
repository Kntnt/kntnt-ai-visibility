import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, inject, it } from 'vitest';
import {
	createTestDatabase,
	createTestDatabaseAt,
	lastMigrationBut,
	type TestDatabase
} from '#test/database.ts';
import { readWorkbook } from '#test/excel.ts';
import packageJson from '../../package.json' with { type: 'json' };

// The commands run straight from the TypeScript sources, with Node and no build step.
const cli = fileURLToPath(new URL('cli.ts', import.meta.url));
const exampleSettings = fileURLToPath(new URL('../../settings.example.toml', import.meta.url));

describe('the command line', () => {
	let database: TestDatabase;

	beforeEach(async () => {
		database = await createTestDatabase(inject('postgresUrl'));
		await database.db.execute(
			sql`insert into organisation (id, name, slug, created_at)
				values ('org-1', 'Example Ltd', 'example', now())`
		);
	});
	afterEach(() => database.drop());

	// With no API keys, so that no test reaches a provider.
	const env = Object.fromEntries(
		Object.entries(process.env).filter(([name]) => !/^AI_VISIBILITY_\w+_API_KEY$/.test(name))
	);
	const run = (...args: string[]) =>
		runWith({ ORIGIN: 'https://visibility.example.com:443' }, ...args);
	const runWith = (extra: Record<string, string>, ...args: string[]) =>
		spawnSync(process.execPath, [cli, ...args], {
			encoding: 'utf8',
			env: {
				...env,
				ORIGIN: undefined,
				AI_VISIBILITY_ADDRESS: undefined,
				AI_VISIBILITY_HTTPS_PORT: undefined,
				DATABASE_URL: database.url,
				...extra
			}
		});

	it('runs status from the sources and reaches the database, naming the release first and then what it named before', () => {
		const result = run('status');

		expect(result.stderr).toBe('');
		expect(result.stdout).toBe(
			`Konzilo AI Visibility ${packageJson.version}\n` +
				'Organisation: Example Ltd (example)\nNo runs yet.\n'
		);
		expect(result.status).toBe(0);
	});

	it('prints a failure and exits with 1', () => {
		const result = run('status', '--organisation', 'unknown');

		expect(result.stderr).toBe(
			'There is no organisation with the slug "unknown". This installation holds Example Ltd (example).\n'
		);
		expect(result.status).toBe(1);
	});

	it("prints an unexpected error in one line, by the database's own message, and exits with 1", async () => {
		await database.db.execute(sql`drop table run cascade`);

		const result = run('status');

		expect(result.stderr).toBe('Error: relation "run" does not exist\n');
		expect(result.status).toBe(1);
	});

	it("refuses to start, in one line without its password, where the database can't be reached", () => {
		const result = runWith(
			{ DATABASE_URL: 'postgres://postgres:never-shown@127.0.0.1:1/postgres' },
			'status'
		);

		expect(result.stderr).toBe(
			"The database at 127.0.0.1:1 can't be reached: connect ECONNREFUSED 127.0.0.1:1.\n"
		);
		expect(result.stdout).toBe('');
		expect(result.status).toBe(1);
	});

	it('refuses to start on a database that lacks the latest migration, or has one of a later release', async () => {
		const behind = await createTestDatabaseAt(inject('postgresUrl'), await lastMigrationBut(1));
		try {
			const result = runWith({ DATABASE_URL: behind.url }, 'status');

			expect(result.stderr).toBe(
				'The database lacks migrations of this release. Run docker compose up, which runs migrate first.\n'
			);
			expect(result.status).toBe(1);
		} finally {
			await behind.drop();
		}

		await database.db.$client`
			insert into drizzle.__drizzle_migrations (hash, created_at)
			values ('of a later release', ${Date.parse('2099-01-01')})`;

		const result = run('status');

		expect(result.stderr).toBe(
			'The database is migrated by a later release than this one. Run that release, or restore the backup made before it.\n'
		);
		expect(result.status).toBe(1);
	});

	it('names every mistake in the environment at once, a line each, and does nothing', () => {
		const result = runWith(
			{
				DATABASE_URL: 'postgres://postgres:never/shown@postgres:5432/postgres',
				ORIGIN: 'visibility.example.com'
			},
			'status'
		);

		expect(result.stderr).toBe(
			'DATABASE_URL is no address of a PostgreSQL database, such as postgres://postgres:password@localhost:5432/postgres. Where Compose makes it, give POSTGRES_PASSWORD letters and digits only.\n' +
				'ORIGIN is "visibility.example.com"; it needs an address with http:// or https:// and no path, such as http://localhost:5173.\n'
		);
		expect(result.stdout).toBe('');
		expect(result.status).toBe(1);
	});

	it('names the commands when given none it knows', () => {
		const result = run('nonsense');

		expect(result.stderr).toBe(
			'There is no command "nonsense". The commands are: check, export, import, link, metrics, run, settings, status.\n'
		);
		expect(result.status).toBe(1);
	});

	it('prints a set-up link to the installation’s public address, which ORIGIN gives', () => {
		const result = run('link');

		expect(result.stderr).toBe('');
		expect(result.stdout).toMatch(
			/:\nhttps:\/\/visibility\.example\.com\/set-up#[A-Za-z0-9_-]{43}\n$/
		);
		expect(result.status).toBe(0);
	});

	it('makes the public address, as Compose does not, from the address and the HTTPS port, whose host IP it leaves out', () => {
		const result = runWith(
			{
				AI_VISIBILITY_ADDRESS: 'visibility.example.com',
				AI_VISIBILITY_HTTPS_PORT: '127.0.0.1:8443'
			},
			'link'
		);

		expect(result.stderr).toBe('');
		expect(result.stdout).toMatch(
			/:\nhttps:\/\/visibility\.example\.com:8443\/set-up#[A-Za-z0-9_-]{43}\n$/
		);
	});

	it('makes the public address without the port where it is 443', () => {
		const result = runWith({ AI_VISIBILITY_ADDRESS: 'visibility.example.com' }, 'link');

		expect(result.stdout).toMatch(/:\nhttps:\/\/visibility\.example\.com\/set-up#/);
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

	it('writes the settings to standard output as a file that imports with no changes', async () => {
		run('import', exampleSettings);
		const folder = await mkdtemp(join(tmpdir(), 'settings-'));
		const written = join(folder, 'written.toml');

		try {
			const settings = run('settings');
			expect(settings.stderr).toBe('');
			expect(settings.status).toBe(0);
			await writeFile(written, settings.stdout);

			expect(run('import', written).stdout).toMatch(
				/^The settings of Example Ltd \(example\) are unchanged\.\n/
			);
		} finally {
			await rm(folder, { recursive: true });
		}
	});

	it('starts a run, whose calls wait in the queue for the worker', () => {
		run('import', exampleSettings);

		const started = run('run');

		expect(started.stderr).toBe('');
		expect(started.stdout).toBe(
			'Started a run by hand for Example Ltd (example): 6 calls, 3 active questions to 2 providers switched on.\n'
		);
		expect(started.status).toBe(0);
		expect(run('status').stdout).toMatch(
			/\n {2}\d{4}-\d\d-\d\d \d\d:\d\d, by hand, running: 0 succeeded, 0 failed, 6 still waiting\.\n/
		);
	});

	it('prints the metrics of the example organisation, which has no answers yet', () => {
		run('import', exampleSettings);

		const printed = run('metrics', '--day', '2027-01-31');

		expect(printed.stderr).toBe('');
		expect(printed.stdout).toMatch(
			/^Organisation: Example Ltd \(example\)\nDay: 2027-01-31\nPeriod: 2027-01-04 to 2027-01-31\nComparison: none, by default, since there are no answers a year earlier or in the previous period\nBasis: 0 answers\n/
		);
		expect(printed.status).toBe(0);
	});

	it('writes a file of the exports to standard output', () => {
		run('import', exampleSettings);

		// A period before the real clock's today, which the command runs on.
		const written = run('export', 'daily-counts', '--from', '2026-01-01', '--to', '2026-01-31');

		expect(written.stderr).toBe('');
		expect(written.stdout).toBe(
			'day,provider,question id,question,Area,Place,tracked brand id,tracked brand,own,answers,mentions,citations,exposures\r\n'
		);
		expect(written.status).toBe(0);
	});

	it('writes an Excel file, byte for byte, to a pipe', async () => {
		run('import', exampleSettings);

		const written = spawnSync(process.execPath, [cli, 'export', 'figures', '--format', 'xlsx'], {
			env: { ...env, ORIGIN: 'https://visibility.example.com', DATABASE_URL: database.url }
		});

		expect(written.stderr.toString()).toBe('');
		expect(written.status).toBe(0);
		const sheets = await readWorkbook(written.stdout);
		expect(sheets.map(({ sheet }) => sheet)).toEqual(['Figures', 'About this file']);
		expect(sheets[0].data[0].slice(0, 3)).toEqual(['breakdown', 'question id', 'question']);
	});

	it('checks the providers with the real adapters, and says which key is missing', () => {
		run('import', exampleSettings);

		const checked = run('check');

		expect(checked.stdout).toMatch(
			/^Checking the providers switched on for Example Ltd \(example\):\n/
		);
		expect(checked.stdout).toContain(
			`claude, asking claude-sonnet-5-5 "What is one of today's main news stories? Answer in one sentence."\n` +
				'  Failed, and retrying will not help: No API key is set: enter one in Settings, or set the environment variable AI_VISIBILITY_CLAUDE_API_KEY.\n'
		);
		expect(checked.stdout).toContain(
			`chatgpt, asking gpt-6.2-astra "What is one of today's main news stories? Answer in one sentence."\n` +
				'  Failed, and retrying will not help: No API key is set: enter one in Settings, or set the environment variable AI_VISIBILITY_CHATGPT_API_KEY.\n'
		);
		expect(checked.stderr).toMatch(/^The check failed for \d of \d providers\.\n$/);
		expect(checked.status).toBe(1);
	});
});
