import type { PgBoss } from 'pg-boss';
import type { Clock } from '#lib/server/clock.ts';
import type { Database } from '#lib/server/db/index.ts';
import type { Log } from '#lib/server/log.ts';
import type { KeySource } from './keys.ts';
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
	 * Where their API keys come from beside the database: `.env`, with the key
	 * secret that opens the keys entered in Settings. Each call looks its key
	 * up as it is made.
	 */
	keys: KeySource;
	/**
	 * How long an attempt of a call may take, in milliseconds, before it is
	 * given up as a failure worth retrying.
	 */
	attemptTimeout: number;
	/**
	 * Whether a destination may be at an address in the server's own
	 * network, or without https, as `AI_VISIBILITY_ALLOW_PRIVATE_DESTINATIONS`
	 * in `.env` allows, for testing and for a receiver beside the tool.
	 */
	allowPrivateDestinations: boolean;
	/**
	 * How long a receiver has to answer a delivery, in milliseconds, before
	 * it fails; by default 30 seconds. Tests give a shorter one.
	 */
	deliveryTimeout?: number;
	/**
	 * How long, in milliseconds, a destination's job delivers before it gives
	 * way to the destinations waiting; by default as long as the worker waits
	 * between looks for a job, so that it looks again at once. Tests give a
	 * shorter one.
	 */
	deliveryTurn?: number;
	/**
	 * How long, in milliseconds, the worker waits between looks for a job in
	 * the queues of the calls, the planner, the analysis and the notes; by
	 * default two seconds, as pg-boss waits. The deliveries' queue keeps its
	 * own. Tests give a longer one, since each look that their clock passes
	 * waits for the database.
	 */
	pollingInterval?: number;
	/**
	 * Whether the worker asks GitHub for the latest release, and `status`
	 * tells of a newer one, as `AI_VISIBILITY_CHECK_FOR_RELEASES` in `.env`
	 * says; by default not, so that a test asks GitHub only where it says so.
	 */
	checkForReleases?: boolean;
	/**
	 * The fetch through which the worker asks GitHub for the latest release;
	 * by default Node's. Tests give one of their own, since no test reaches GitHub.
	 */
	gitHubFetch?: typeof fetch;
	/**
	 * How long GitHub has to answer, in milliseconds; by default 10 seconds.
	 * Tests give a shorter one.
	 */
	releaseTimeout?: number;
	/** The log, for whoever runs the tool, such as of a call that failed. */
	log: Log;
}
