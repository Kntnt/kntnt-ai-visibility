import type { PgBoss } from 'pg-boss';
import type { Database } from '#lib/server/db/index.ts';
import type { Clock } from '#lib/server/clock.ts';
import type { Provider } from './providers.ts';

/**
 * What the worker's jobs and the commands work with. The worker and the CLI
 * give them the real ones; the tests give a clock of their own and fake providers.
 */
export interface Services {
	db: Database;
	/** The job queue, kept in the database. */
	boss: PgBoss;
	clock: Clock;
	/** The providers the tool can ask, by the name the settings file gives them. */
	providers: Record<string, Provider>;
	/**
	 * How long an attempt of a call may take, in milliseconds, before it is
	 * given up as a failure worth retrying.
	 */
	attemptTimeout: number;
	/** Logs a line for whoever runs the tool, such as a call that failed. */
	log: (line: string) => void;
}
