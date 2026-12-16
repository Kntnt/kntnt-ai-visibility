import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { migrate as runMigrations } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { connect, type Database } from '#lib/server/db/index.ts';
import { migrate } from '#lib/server/db/migrate.ts';
import { organisation } from '#lib/server/db/schema.ts';

/** The database that `startDatabaseServer` migrates once and every test copies, unless it names another template. */
export const TEMPLATE_DATABASE = 'migrated';

const migrationsFolder = fileURLToPath(new URL('../drizzle', import.meta.url));

/** A throwaway PostgreSQL server for one test run. */
export interface DatabaseServer {
	/** The server's URL, for creating databases on it. */
	url: string;
	/** Stops the server and removes its container. */
	stop(): Promise<void>;
}

/**
 * Starts one throwaway PostgreSQL in Docker for a whole test run, on a random
 * port in a container of its own, and migrates the template database in it
 * once. Each test then copies the template into a database of its own (see
 * `createTestDatabase`). Testcontainers removes the container when the run
 * ends, even if it crashes.
 */
export async function startDatabaseServer(): Promise<DatabaseServer> {
	// PostgreSQL allows 100 connections by default, fewer than the test files
	// that run at once open between them: each test's database, its job queue,
	// and any worker or command it starts have pools of their own.
	const container = await new PostgreSqlContainer('postgres:19.0-alpine')
		.withCommand(['postgres', '-c', 'max_connections=1000'])
		.start();
	const url = container.getConnectionUri();
	await onServer(url, `create database ${TEMPLATE_DATABASE}`);
	await migrate(databaseUrl(url, TEMPLATE_DATABASE));
	return {
		url,
		async stop() {
			await container.stop();
		}
	};
}

export interface TestDatabase {
	/** The database's URL, for code that connects by itself, such as a command run with Node. */
	url: string;
	db: Database;
	/** Closes the connection and drops the database. */
	drop(): Promise<void>;
}

/**
 * Creates a fresh database of the test's own on the server at this URL, as a
 * copy of a template, the migrated database unless another is named, so that
 * tests can run in parallel without seeing each other's data. In Vitest, the
 * server's URL is `inject('postgresUrl')`. Use it like this:
 *
 *     let database: TestDatabase;
 *     beforeEach(async () => (database = await createTestDatabase(inject('postgresUrl'))));
 *     afterEach(() => database.drop());
 */
export async function createTestDatabase(
	serverUrl: string,
	template = TEMPLATE_DATABASE
): Promise<TestDatabase> {
	return newDatabase(serverUrl, template);
}

/**
 * Creates a database of the test's own, as `createTestDatabase` does, with the
 * schema of an earlier release: migrated up to and with the migration with the
 * tag, such as `0009_long_addresses` for 0.2.0, and no further. A test fills it
 * as that release would have, and then migrates it, as an upgrade does.
 */
export async function createTestDatabaseAt(serverUrl: string, tag: string): Promise<TestDatabase> {
	const database = await newDatabase(serverUrl, 'template0');
	const folder = await mkdtemp(join(tmpdir(), 'migrations-'));
	try {
		const journal = JSON.parse(
			await readFile(join(migrationsFolder, 'meta', '_journal.json'), 'utf8')
		) as { entries: { tag: string }[] };
		const last = journal.entries.findIndex((entry) => entry.tag === tag);
		if (last === -1) throw new Error(`There is no migration ${tag}.`);
		const entries = journal.entries.slice(0, last + 1);
		await mkdir(join(folder, 'meta'));
		await writeFile(join(folder, 'meta', '_journal.json'), JSON.stringify({ ...journal, entries }));
		for (const { tag } of entries) {
			await copyFile(join(migrationsFolder, `${tag}.sql`), join(folder, `${tag}.sql`));
		}
		await runMigrations(database.db, { migrationsFolder: folder });
	} catch (error) {
		await database.drop();
		throw error;
	} finally {
		await rm(folder, { recursive: true });
	}
	return database;
}

/**
 * The tag of a migration that the release carries, counted back from the
 * last: the last for 0, the one before it for 1, and so on.
 */
export async function lastMigrationBut(back: number): Promise<string> {
	const { entries } = JSON.parse(
		await readFile(join(migrationsFolder, 'meta', '_journal.json'), 'utf8')
	) as { entries: { tag: string }[] };
	return entries[entries.length - 1 - back].tag;
}

/**
 * Adds an organisation with the slug, and no settings, beside those the
 * database holds, as an installation from before 0.3.0 could hold several,
 * and gives its id. The import no longer adds a second one, but updates any
 * of them, so importing a settings file with the slug then sets this one up.
 * Alone, it is the organisation that `link` or the set-up page makes.
 */
export async function addOrganisation(db: Database, slug: string): Promise<string> {
	const id = randomUUID();
	await db.insert(organisation).values({ id, slug, name: slug, createdAt: new Date() });
	return id;
}

/** The URL of another database on the same server. */
export function databaseUrl(serverUrl: string, database: string): string {
	const url = new URL(serverUrl);
	url.pathname = `/${database}`;
	return url.toString();
}

/** Creates a database of the test's own as a copy of the template. */
async function newDatabase(serverUrl: string, template: string): Promise<TestDatabase> {
	const name = `test_${randomUUID().replaceAll('-', '')}`;
	await onServer(serverUrl, `create database ${name} template "${template}"`);

	const url = databaseUrl(serverUrl, name);
	const db = connect(url);
	return {
		url,
		db,
		async drop() {
			await db.$client.end();
			await onServer(serverUrl, `drop database ${name} with (force)`);
		}
	};
}

/** Runs a statement on the server, outside any database of the tests, such as `create database`. */
export async function onServer(serverUrl: string, statement: string): Promise<void> {
	const server = postgres(serverUrl, { max: 1, onnotice: () => {} });
	try {
		await server.unsafe(statement);
	} finally {
		await server.end();
	}
}
