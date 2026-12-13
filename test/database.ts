import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { inject } from 'vitest';
import { connect, type Database } from '#lib/server/db/index.ts';
import { organisation } from '#lib/server/db/schema.ts';

/** The database that `global-setup.ts` migrates once and every test copies. */
export const TEMPLATE_DATABASE = 'migrated';

const migrationsFolder = fileURLToPath(new URL('../drizzle', import.meta.url));

export interface TestDatabase {
	/** The database's URL, for code that connects by itself, such as a command run with Node. */
	url: string;
	db: Database;
	/** Closes the connection and drops the database. */
	drop(): Promise<void>;
}

/**
 * Creates a fresh, migrated database of the test's own, so that tests can run
 * in parallel without seeing each other's data. Use it like this:
 *
 *     let database: TestDatabase;
 *     beforeEach(async () => (database = await createTestDatabase()));
 *     afterEach(() => database.drop());
 */
export async function createTestDatabase(): Promise<TestDatabase> {
	return newDatabase(TEMPLATE_DATABASE);
}

/**
 * Creates a database of the test's own, as `createTestDatabase` does, with the
 * schema of an earlier release: migrated up to and with the migration with the
 * tag, such as `0009_long_addresses` for 0.2.0, and no further. A test fills it
 * as that release would have, and then migrates it, as an upgrade does.
 */
export async function createTestDatabaseAt(tag: string): Promise<TestDatabase> {
	const database = await newDatabase('template0');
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
		await migrate(database.db, { migrationsFolder: folder });
	} catch (error) {
		await database.drop();
		throw error;
	} finally {
		await rm(folder, { recursive: true });
	}
	return database;
}

/**
 * Adds an organisation with the slug, and no settings, beside those the
 * database holds, as an installation from before 0.3.0 could hold several.
 * The import no longer adds a second one, but updates any of them, so
 * importing a settings file with the slug then sets this one up.
 */
export async function addOrganisation(db: Database, slug: string): Promise<void> {
	await db
		.insert(organisation)
		.values({ id: randomUUID(), slug, name: slug, createdAt: new Date() });
}

/** The URL of another database on the same server. */
export function databaseUrl(serverUrl: string, database: string): string {
	const url = new URL(serverUrl);
	url.pathname = `/${database}`;
	return url.toString();
}

/** Creates a database of the test's own as a copy of the template. */
async function newDatabase(template: string): Promise<TestDatabase> {
	const postgresUrl = inject('postgresUrl');
	const name = `test_${randomUUID().replaceAll('-', '')}`;
	await onServer(postgresUrl, `create database ${name} template ${template}`);

	const url = databaseUrl(postgresUrl, name);
	const db = connect(url);
	return {
		url,
		db,
		async drop() {
			await db.$client.end();
			await onServer(postgresUrl, `drop database ${name} with (force)`);
		}
	};
}

async function onServer(serverUrl: string, statement: string): Promise<void> {
	const server = postgres(serverUrl, { max: 1, onnotice: () => {} });
	try {
		await server.unsafe(statement);
	} finally {
		await server.end();
	}
}
