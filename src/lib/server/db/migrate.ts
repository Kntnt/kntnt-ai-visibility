import { fileURLToPath } from 'node:url';
import { migrate as runMigrations } from 'drizzle-orm/postgres-js/migrator';
import { connect } from './index.ts';

const migrationsFolder = fileURLToPath(new URL('../../../../drizzle', import.meta.url));

/** Applies the migrations in `drizzle/` that the database has not had yet. */
export async function migrate(url: string): Promise<void> {
	const db = connect(url);
	try {
		await runMigrations(db, { migrationsFolder });
	} finally {
		await db.$client.end();
	}
}
