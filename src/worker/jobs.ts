import { setTimeout } from 'node:timers/promises';
import { analyseAwaitingAnswers, startAnalysis } from './analysis.ts';
import { endAttemptsLeftRunning, makeCall, noteReportedModel } from './calls.ts';
import { planRuns } from './planner.ts';
import {
	analysisQueue,
	callQueue,
	noteQueue,
	plannerQueue,
	type CallJob,
	type NoteJob
} from './queue.ts';
import type { Services } from './services.ts';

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
 * the worker was down starts as soon as it is back. When it plans, it also
 * ends the attempts that were left running, and starts the analysis, which a
 * call also starts once it has stored its answer. It starts the analysis at
 * once as well, for the answers stored while it was down, or analysed by
 * older rules. It makes the notes of the model a provider reported, which
 * the calls send, one at a time.
 */
export async function startWorker(services: Services): Promise<Worker> {
	const { boss } = services;
	const stopping = new AbortController();
	for (const [name, provider] of Object.entries(services.providers)) {
		await boss.work<CallJob>(
			callQueue(name),
			{ localConcurrency: provider.concurrency },
			async ([job]) => makeCall(services, job.data, AbortSignal.any([job.signal, stopping.signal]))
		);
	}
	await boss.work(analysisQueue, async ([job]) =>
		analyseAwaitingAnswers(services, AbortSignal.any([job.signal, stopping.signal]))
	);
	await boss.work<NoteJob>(noteQueue, async ([job]) => noteReportedModel(services, job.data));
	await boss.work(plannerQueue, async () => {
		await startAnalysis(services);
		await planRuns(services);
		await endAttemptsLeftRunning(services);
	});
	await boss.schedule(plannerQueue, '* * * * *', null, { missed: 'once' });
	await startAnalysis(services);

	const queues = [
		...Object.keys(services.providers).map(callQueue),
		plannerQueue,
		analysisQueue,
		noteQueue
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
