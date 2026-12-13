import { randomUUID } from 'node:crypto';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import postgres from 'postgres';
import { connect, type Database } from '#lib/server/db/index.ts';
import { migrate } from '#lib/server/db/migrate.ts';

/** The database that `startDatabaseServer` migrates once and every test copies, unless it names another template. */
export const TEMPLATE_DATABASE = 'migrated';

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
	const name = `test_${randomUUID().replaceAll('-', '')}`;
	await onServer(serverUrl, `create database ${name} template ${template}`);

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

/** The URL of another database on the same server. */
export function databaseUrl(serverUrl: string, database: string): string {
	const url = new URL(serverUrl);
	url.pathname = `/${database}`;
	return url.toString();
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
