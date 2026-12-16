import { PgBoss, type ConstructorOptions, type Queue } from 'pg-boss';
import type { Log } from '#lib/server/log.ts';
import type { Provider } from './providers.ts';

/** The queue of the calls to a provider. Each provider has one, with its own limit on calls at once. */
export const callQueue = (provider: string) => `call.${provider}`;

/**
 * The queue of the planner, which notes the worker's heartbeat, starts the
 * scheduled runs that are due, ends the attempts of calls that were left
 * running, and gives each waiting call that lost its job a new one.
 */
export const plannerQueue = 'planner';

/**
 * The queue of the analysis, which finds the hits in the answers awaiting
 * analysis. It holds at most one job waiting to start, and runs one at a time.
 */
export const analysisQueue = 'analysis';

/**
 * The queue of the notes of the model a provider reported, which a call
 * sends with its answer, so that the call never waits for them. It runs one
 * at a time. A note may wait for an import, which holds the provider settings
 * that the model is kept with.
 */
export const noteQueue = 'note';

/**
 * The queue of the deliveries, which holds at most one job of each
 * destination waiting, and one being worked, so that a destination gets one
 * delivery at a time, and a job that has delivered for its turn can send the
 * next, behind those of the other destinations waiting.
 */
export const deliveryQueue = 'delivery';

/**
 * The queue of the question to GitHub about the latest release, which the
 * planner sends at most once in 24 hours, so that the question holds up no
 * other job. It holds at most one job waiting to start.
 */
export const releaseQueue = 'release';

/** What the jobs in a call queue carry: the call, and which of its attempts the job makes, from 1. */
export interface CallJob {
	callId: string;
	attempt: number;
}

/**
 * What a job of the note queue carries: the model a provider reported for an
 * answer of the organisation, and when the answer came.
 */
export interface NoteJob {
	organisationId: string;
	/** The organisation's slug, for the log. */
	organisation: string;
	provider: string;
	model: string;
	/** As an ISO 8601 timestamp. */
	answeredAt: string;
}

/** What a job of the delivery queue carries: the destination to deliver to. */
export interface DeliveryJob {
	destinationId: string;
}

/**
 * How pg-boss runs a job of a call queue again when it fails before its
 * attempt began, as when the database could not be reached: after a minute,
 * and after pauses that double up to an hour, for some hours. A job that uses
 * them all up leaves its call waiting, and the planner then sends the call a
 * new job, or fails it once its deadline is past. A job whose attempt began
 * asks nothing when it is run again: the attempt is ended by the worker or
 * the planner, which retry the call themselves, after a pause.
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
 * A note's job that was cut short, as when the worker stops, is run again,
 * so that no note is lost. A note made already changes nothing when it is
 * made again. A note that cannot be made is logged, and its job ends.
 */
const noteQueueOptions = { retryLimit: 2 } satisfies Omit<Queue, 'name'>;

/**
 * A destination's job is sent with the destination's id as its key. While
 * one is waiting, another adds nothing, and one waiting is not worked while
 * another is. A job that fails is not run again, since the planner sends one
 * every minute while the destination has something to deliver.
 */
const deliveryQueueOptions = { policy: 'stately', retryLimit: 0 } satisfies Omit<Queue, 'name'>;

/**
 * The question about the latest release is asked once, and a job that fails
 * is not run again, since the planner sends another once 24 hours have passed.
 */
const releaseQueueOptions = { policy: 'stately', retryLimit: 0 } satisfies Omit<Queue, 'name'>;

/**
 * Starts pg-boss, the job queue kept in the database, with a queue for the
 * calls to each provider, one for the planner, one for the analysis, one
 * for the notes of the model a provider reported, one for the deliveries and
 * one for the question about the latest release.
 * pg-boss installs its own tables, in the schema `pgboss`, if they are not
 * there yet. The worker's instance also looks after the queue; those of the
 * commands and the app only send to it. pg-boss's errors and warnings go to
 * the log, by their message alone.
 */
export async function startBoss(
	url: string,
	providers: Record<string, Provider>,
	{ clock, worker, log }: { clock?: ConstructorOptions['clock']; worker: boolean; log: Log }
): Promise<PgBoss> {
	const boss = new PgBoss({ connectionString: url, clock, supervise: worker, schedule: worker });
	// pg-boss reports errors in its background work as events, which must have
	// a listener. While the database is down, they come several times a second
	// from each worker, which names itself after the database's error: the
	// error is logged once for all of them.
	boss.on('error', (error) =>
		log.error('queue', error.message.replace(/ \(Queue: [^()]*, Worker: [^()]*\)$/, ''))
	);
	boss.on('warning', (warning) => log.warn('queue', warning.message));
	await boss.start();
	for (const name of Object.keys(providers)) {
		await boss.createQueue(callQueue(name), callQueueOptions);
		// A queue that is there already keeps its options until they are updated.
		await boss.updateQueue(callQueue(name), callQueueOptions);
	}
	await boss.createQueue(plannerQueue);
	await boss.createQueue(analysisQueue, analysisQueueOptions);
	await boss.createQueue(noteQueue, noteQueueOptions);
	await boss.createQueue(deliveryQueue, deliveryQueueOptions);
	await boss.createQueue(releaseQueue, releaseQueueOptions);
	return boss;
}
