import { setTimeout } from 'node:timers/promises';
import type { Job, WorkOptions } from 'pg-boss';
import { reasonOf } from '#lib/server/db/index.ts';
import type { Part } from '#lib/server/log.ts';
import { analyseAwaitingAnswers, startAnalysis } from './analysis.ts';
import {
	endAttemptsLeftRunning,
	makeCall,
	mendCallsWithoutJobs,
	noteReportedModel
} from './calls.ts';
import { deliverDays, planDeliveries } from './destinations/deliveries.ts';
import { noteWorkerHeartbeat, planRuns } from './planner.ts';
import {
	analysisQueue,
	callQueue,
	deliveryQueue,
	noteQueue,
	plannerQueue,
	releaseQueue,
	type CallJob,
	type DeliveryJob,
	type NoteJob
} from './queue.ts';
import { askForLatestRelease, planReleaseQuestion } from './releases.ts';
import type { Services } from './services.ts';

/**
 * How many destinations the worker delivers to at once. Each destination
 * gets one delivery at a time, and its job gives way to the others waiting
 * once it has had its turn, so that a destination catching up, or a receiver
 * that is slow to answer, holds up none of the others for long.
 */
const deliveriesAtOnce = 4;

/**
 * How often, in seconds, the worker looks for a destination's job. The
 * planner sends them once a minute, and a day is delivered once it is
 * complete, soon after midnight, so a few seconds more make no difference,
 * and fewer looks keep the job queue's work small. A job that has delivered
 * for this long gives way to the others waiting, and the worker looks again
 * at once, so that a destination catching up loses no time to the looks.
 */
const deliveryPolling = 15;

/** The worker's jobs, once started. */
export interface Worker {
	/**
	 * Stops the jobs. The calls still being made get this many milliseconds to
	 * end; then they are cut short, and get a second more to record it.
	 */
	stop(timeout: number): Promise<void>;
}

/**
 * Starts the worker's jobs: it works each provider's queue of calls, with no
 * more calls to the provider at once than the provider allows. There is one
 * worker, so its limit is the limit. It plans the scheduled runs every
 * minute, so that a run due in the day's last minute starts that day, and at
 * once when it starts after missing a time to plan, so that a run missed while
 * the worker was down starts as soon as it is back. Before it plans, it notes
 * the worker's heartbeat. When it plans, it also
 * ends the attempts that were left running, gives each waiting call that lost
 * its job a new one, or fails it once its deadline is past, and starts the
 * analysis, which a call also starts once it has stored its answer. It starts the analysis at
 * once as well, for the answers stored while it was down, or analysed by
 * older rules. It makes the notes of the model a provider reported, which
 * the calls send, one at a time. When it has planned all that, it also
 * sends a job for each destination with something to deliver, whether or not
 * the rest could be planned, and it works the deliveries of several
 * destinations at once, each destination's one at a time, taking turns.
 * Where the worker checks for releases, the planner also sends the job that
 * asks GitHub for the latest release, once 24 hours have passed since it last
 * asked, and the worker works it in a queue of its own.
 * A job that fails is logged, and pg-boss then fails it, or runs it again,
 * as its queue's options say.
 */
export async function startWorker(services: Services): Promise<Worker> {
	const { boss } = services;
	const stopping = new AbortController();
	// Given only when set: pg-boss refuses an interval that is undefined.
	const polling = services.pollingInterval
		? { pollingIntervalSeconds: services.pollingInterval / 1000 }
		: {};

	/** Works the queue's jobs, one at a time unless the options say otherwise, and logs each job that fails, under the part of the tool given. */
	async function work<Data extends object>(
		name: string,
		part: Part,
		options: WorkOptions,
		handler: (job: Job<Data>) => Promise<unknown>
	): Promise<void> {
		await boss.work<Data>(name, options, async ([job]) => {
			try {
				await handler(job);
			} catch (error) {
				services.log.error(
					part,
					`The job ${job.id} of the queue ${name} failed: ${reasonOf(error)}`
				);
				throw error;
			}
		});
	}

	for (const [name, provider] of Object.entries(services.providers)) {
		await work<CallJob>(
			callQueue(name),
			'calls',
			{ localConcurrency: provider.concurrency, ...polling },
			(job) => makeCall(services, job.data, AbortSignal.any([job.signal, stopping.signal]))
		);
	}
	await work(analysisQueue, 'analysis', polling, (job) =>
		analyseAwaitingAnswers(services, AbortSignal.any([job.signal, stopping.signal]))
	);
	await work<NoteJob>(noteQueue, 'notes', polling, (job) => noteReportedModel(services, job.data));
	await work<DeliveryJob>(
		deliveryQueue,
		'deliveries',
		{ localConcurrency: deliveriesAtOnce, pollingIntervalSeconds: deliveryPolling },
		(job) =>
			deliverDays(services, job.data, {
				signal: AbortSignal.any([job.signal, stopping.signal]),
				turn: services.deliveryTurn ?? deliveryPolling * 1000
			})
	);
	await work(plannerQueue, 'planner', polling, async () => {
		await noteWorkerHeartbeat(services);
		try {
			await startAnalysis(services);
			await planRuns(services);
			await endAttemptsLeftRunning(services);
			await mendCallsWithoutJobs(services);
		} finally {
			// Planned last, so that the collection waits for no delivery, and
			// all the same, so that the deliveries wait for no failure of the
			// collection's. Their own failure is logged, and is not the job's.
			await planDeliveries(services);
			// The question itself is a job of its own, which nothing waits for.
			await planReleaseQuestion(services);
		}
	});
	await work(releaseQueue, 'releases', polling, (job) =>
		askForLatestRelease(services, AbortSignal.any([job.signal, stopping.signal]))
	);
	await boss.schedule(plannerQueue, '* * * * *', null, { missed: 'once' });
	await startAnalysis(services);

	const queues = [
		...Object.keys(services.providers).map(callQueue),
		plannerQueue,
		analysisQueue,
		noteQueue,
		deliveryQueue,
		releaseQueue
	];
	return {
		async stop(timeout) {
			// The worker takes no more jobs, and waits for those it is working.
			const ended = Promise.allSettled(queues.map((name) => boss.offWork(name)));
			await Promise.race([ended, setTimeout(timeout, null, { ref: false })]);
			// The calls still being made are cut short, and record it while the job queue still runs.
			stopping.abort();
			await Promise.race([ended, setTimeout(1000, null, { ref: false })]);
			await boss.stop({ graceful: true, timeout: 1000 });
		}
	};
}
