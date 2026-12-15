import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate as runMigrations } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { databaseHost } from '../env.ts';
import { connect, reasonOf } from './index.ts';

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

/**
 * Why the worker or a command can't start on the database at the address,
 * in one line for whoever runs the tool, or nothing where it can:
 *
 * - the database can't be reached, by the driver's reason and the host,
 *   never the password;
 * - it lacks migrations that this release carries, which `migrate` applies;
 * - it has a migration that this release doesn't carry, from a later one,
 *   whose tables this release doesn't know.
 *
 * Drizzle notes each migration that it applies by the time in the journal
 * of the migrations, and applies those later than the last that it noted.
 */
export async function databaseProblem(url: string): Promise<string | undefined> {
	const sql = postgres(url, { max: 1, onnotice: () => {} });
	let applied: number[];
	try {
		const [{ noted }] = await sql<{ noted: boolean }[]>`
			select to_regclass('drizzle.__drizzle_migrations') is not null as noted`;
		applied = noted
			? (
					await sql<{ at: string }[]>`select created_at as at from drizzle.__drizzle_migrations`
				).map((row) => Number(row.at))
			: [];
	} catch (error) {
		return `The database at ${databaseHost(url)} can't be reached: ${withoutPassword(reasonOf(error), url).replace(/\.$/, '')}.`;
	} finally {
		await sql.end();
	}

	const carried = await carriedMigrations();
	if (applied.some((at) => !carried.includes(at))) {
		return 'The database is migrated by a later release than this one. Run that release, or restore the backup made before it.';
	}
	if (Math.max(...applied) < Math.max(...carried)) {
		return 'The database lacks migrations of this release. Run docker compose up, which runs migrate first.';
	}
	return undefined;
}

/** The migrations that this release carries, by the time of each in their journal. */
async function carriedMigrations(): Promise<number[]> {
	const journal = JSON.parse(
		await readFile(join(migrationsFolder, 'meta', '_journal.json'), 'utf8')
	) as { entries: { when: number }[] };
	return journal.entries.map((entry) => entry.when);
}

/** The text, without the password of the database's address, should the driver ever give it. */
function withoutPassword(text: string, url: string): string {
	const { password } = new URL(url);
	let decoded = password;
	try {
		decoded = decodeURIComponent(password);
	} catch {
		// As it stands in the address.
	}
	return [password, decoded].reduce((t, p) => (p ? t.replaceAll(p, '…') : t), text);
}
