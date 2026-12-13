import { fileURLToPath } from 'node:url';
import { PgBoss } from 'pg-boss';
import { attemptTimeout } from '../../src/worker/calls.ts';
import { importSettings } from '../../src/worker/commands/import.ts';
import { providers } from '../../src/worker/providers.ts';
import type { TestDatabase } from '../database.ts';

/**
 * The databases that a browser test can start from, besides `migrated`, by
 * name: each fills a copy of the migrated database, once per run, in the
 * global set-up. A test file names its template at its top, with
 * `test.use({ template })`.
 */
export const templates = {
	/**
	 * An installation with one organisation and no users: the example
	 * organisation, imported from `settings.example.toml` by the real import
	 * on 5 January 2026, with no runs since, so that `/health` finds its
	 * scheduled run missing.
	 */
	example: (database) =>
		importSettings(
			{
				db: database.db,
				// The import sends no jobs, so the job queue is never started.
				boss: new PgBoss(database.url),
				clock: { now: () => Date.parse('2026-01-05T09:30:00Z') },
				providers,
				attemptTimeout,
				log: () => {},
				print: () => {}
			},
			[fileURLToPath(new URL('../../settings.example.toml', import.meta.url))]
		)
} satisfies Record<string, (database: Pick<TestDatabase, 'url' | 'db'>) => Promise<void>>;

/** The name of a database that a browser test can start from. */
export type Template = 'migrated' | keyof typeof templates;
