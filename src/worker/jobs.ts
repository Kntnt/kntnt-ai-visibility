import { setTimeout } from 'node:timers/promises';
import { endAttemptsLeftRunning, makeCall } from './calls.ts';
import { planRuns } from './planner.ts';
import { callQueue, plannerQueue, type CallJob } from './queue.ts';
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
 * ends the attempts that were left running.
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
	await boss.work(plannerQueue, async () => {
		await planRuns(services);
		await endAttemptsLeftRunning(services);
	});
	await boss.schedule(plannerQueue, '* * * * *', null, { missed: 'once' });

	const queues = [...Object.keys(services.providers).map(callQueue), plannerQueue];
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
