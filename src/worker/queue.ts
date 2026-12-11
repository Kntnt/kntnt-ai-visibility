import { PgBoss, type ConstructorOptions, type Queue } from 'pg-boss';
import type { Provider } from './providers.ts';

/** The queue of the calls to a provider. Each provider has one, with its own limit on calls at once. */
export const callQueue = (provider: string) => `call.${provider}`;

/**
 * The queue of the planner, which starts the scheduled runs that are due, and
 * ends the attempts of calls that were left running.
 */
export const plannerQueue = 'planner';

/**
 * The queue of the analysis, which finds the hits in the answers awaiting
 * analysis. It holds at most one job waiting to start, and runs one at a time.
 */
export const analysisQueue = 'analysis';

/** What the jobs in a call queue carry: the call, and which of its attempts the job makes, from 1. */
export interface CallJob {
	callId: string;
	attempt: number;
}

/**
 * How pg-boss runs a job of a call queue again when it fails before its
 * attempt began, as when the database could not be reached: after a minute,
 * and after pauses that double up to an hour, for some hours. A job whose
 * attempt began asks nothing when it is run again: the attempt is ended by the
 * worker or the planner, which retry the call themselves, after a pause.
 */
const callQueueOptions = {
	retryLimit: 10,
	retryDelay: 60,
	retryBackoff: true,
	retryDelayMax: 3600
} satisfies Omit<Queue, 'name'>;

/**
 * The analysis's job is sent whenever there may be answers to analyse, and
 * once one waits to start, another adds nothing. A job that fails is not run
 * again, since the planner sends one every minute.
 */
const analysisQueueOptions = { policy: 'stately', retryLimit: 0 } satisfies Omit<Queue, 'name'>;

/**
 * Starts pg-boss, the job queue kept in the database, with a queue for the
 * calls to each provider, one for the planner and one for the analysis.
 * pg-boss installs its own tables, in the schema `pgboss`, if they are not
 * there yet. The worker's instance also looks after the queue; the commands'
 * instance only sends to it.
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
	for (const name of Object.keys(providers)) {
		await boss.createQueue(callQueue(name), callQueueOptions);
		// A queue that is there already keeps its options until they are updated.
		await boss.updateQueue(callQueue(name), callQueueOptions);
	}
	await boss.createQueue(plannerQueue);
	await boss.createQueue(analysisQueue, analysisQueueOptions);
	return boss;
}
