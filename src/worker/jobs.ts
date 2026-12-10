import { makeCall } from './calls.ts';
import { planRuns } from './planner.ts';
import { callQueue, plannerQueue, type CallJob } from './queue.ts';
import type { Services } from './services.ts';

/**
 * Starts the worker's jobs: it works each provider's queue of calls, with no
 * more calls to the provider at once than the provider allows. There is one
 * worker, so its limit is the limit. It plans the scheduled runs every five
 * minutes, and at once when it starts after missing a time to plan, so that a
 * run missed while the worker was down starts as soon as it is back.
 */
export async function startWorker(services: Services): Promise<void> {
	for (const [name, provider] of Object.entries(services.providers)) {
		await services.boss.work<CallJob>(
			callQueue(name),
			{ localConcurrency: provider.concurrency },
			async ([job]) => makeCall(services, job.data.callId, job.signal)
		);
	}
	await services.boss.work(plannerQueue, async () => planRuns(services));
	await services.boss.schedule(plannerQueue, '*/5 * * * *', null, { missed: 'once' });
}
