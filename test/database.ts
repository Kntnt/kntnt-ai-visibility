import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { inject } from 'vitest';
import { connect, type Database } from '#lib/server/db/index.ts';

/** The database that `global-setup.ts` migrates once and every test copies. */
export const TEMPLATE_DATABASE = 'migrated';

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
	const postgresUrl = inject('postgresUrl');
	const name = `test_${randomUUID().replaceAll('-', '')}`;
	await onServer(postgresUrl, `create database ${name} template ${TEMPLATE_DATABASE}`);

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

/** The URL of another database on the same server. */
export function databaseUrl(serverUrl: string, database: string): string {
	const url = new URL(serverUrl);
	url.pathname = `/${database}`;
	return url.toString();
}

async function onServer(serverUrl: string, statement: string): Promise<void> {
	const server = postgres(serverUrl, { max: 1, onnotice: () => {} });
	try {
		await server.unsafe(statement);
	} finally {
		await server.end();
	}
}
