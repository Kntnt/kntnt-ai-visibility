import { PgBoss, type ConstructorOptions } from 'pg-boss';
import type { Provider } from './providers.ts';

/** The queue of the calls to a provider. Each provider has one, with its own limit on calls at once. */
export const callQueue = (provider: string) => `call.${provider}`;

/** The queue of the planner, which starts the scheduled runs that are due. */
export const plannerQueue = 'planner';

/** What the jobs in a call queue carry. */
export interface CallJob {
	callId: string;
}

/**
 * Starts pg-boss, the job queue kept in the database, with a queue for the
 * calls to each provider and one for the planner. pg-boss installs its own tables, in the schema
 * `pgboss`, if they are not there yet. The worker's instance also looks after
 * the queue; the commands' instance only sends to it.
 */
export async function startBoss(
	url: string,
	providers: Record<string, Provider>,
	{ clock, worker }: { clock?: ConstructorOptions['clock']; worker: boolean }
): Promise<PgBoss> {
	const boss = new PgBoss({ connectionString: url, clock, supervise: worker, schedule: worker });
	// pg-boss reports errors in its background work as events, which must have a listener.
	boss.on('error', (error) => console.error(error));
	await boss.start();
	for (const name of Object.keys(providers)) await boss.createQueue(callQueue(name));
	await boss.createQueue(plannerQueue);
	return boss;
}
