import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema.ts';

/**
 * Connects to PostgreSQL. The app, the worker and the tests each make their
 * own connection; `db.$client.end()` closes it.
 */
export function connect(url: string) {
	return drizzle(postgres(url, { onnotice: () => {} }), { schema });
}

export type Database = ReturnType<typeof connect>;
