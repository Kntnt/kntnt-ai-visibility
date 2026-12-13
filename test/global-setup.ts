import type { TestProject } from 'vitest/node';
import { startDatabaseServer } from './database.ts';

declare module 'vitest' {
	export interface ProvidedContext {
		/** The URL of the test run's PostgreSQL server, for creating databases on it. */
		postgresUrl: string;
	}
}

/**
 * Starts the run's PostgreSQL, with its migrated template, and gives the
 * tests its URL. Each test then copies the template into a database of its
 * own (see `database.ts`).
 */
export default async function setup(project: TestProject) {
	const server = await startDatabaseServer();
	project.provide('postgresUrl', server.url);
	return () => server.stop();
}
