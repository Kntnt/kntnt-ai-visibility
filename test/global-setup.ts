import { PostgreSqlContainer } from '@testcontainers/postgresql';
import postgres from 'postgres';
import type { TestProject } from 'vitest/node';
import { migrate } from '#lib/server/db/migrate.ts';
import { databaseUrl, TEMPLATE_DATABASE } from './database.ts';

declare module 'vitest' {
	export interface ProvidedContext {
		/** The URL of the test run's PostgreSQL server, for creating databases on it. */
		postgresUrl: string;
	}
}

/**
 * Starts one throwaway PostgreSQL in Docker for the whole test run, on a
 * random port, and migrates a template database in it once. Each test then
 * copies the template into a database of its own (see `database.ts`).
 * Testcontainers removes the container when the run ends, even if it crashes.
 */
export default async function setup(project: TestProject) {
	const container = await new PostgreSqlContainer('postgres:19.0-alpine').start();
	const postgresUrl = container.getConnectionUri();

	const server = postgres(postgresUrl, { onnotice: () => {} });
	await server.unsafe(`create database ${TEMPLATE_DATABASE}`);
	await server.end();
	await migrate(databaseUrl(postgresUrl, TEMPLATE_DATABASE));

	project.provide('postgresUrl', postgresUrl);

	return async () => {
		await container.stop();
	};
}
