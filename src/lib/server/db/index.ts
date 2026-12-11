import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema.ts';

/**
 * Connects to PostgreSQL. The app, the worker and the tests each make their
 * own connection; `db.$client.end()` closes it.
 *
 * Columns are named in snake_case in the database, as `drizzle.config.ts` says too.
 */
export function connect(url: string) {
	return drizzle(postgres(url, { onnotice: () => {} }), { schema, casing: 'snake_case' });
}

export type Database = ReturnType<typeof connect>;

/** The database, or a transaction in it. */
export type Executor = Database | Parameters<Parameters<Database['transaction']>[0]>[0];

/**
 * What went wrong, in one line: where the database refused a query, its own
 * reason, which Drizzle wraps in an error that holds the whole query.
 */
export function reasonOf(error: unknown): string {
	const reason = error instanceof Error && error.cause instanceof Error ? error.cause : error;
	return (reason instanceof Error ? reason.message : String(reason)).replaceAll(/\s*\n\s*/g, ' ');
}
