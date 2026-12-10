import { makeCall } from './calls.ts';
import { callQueue, type CallJob } from './queue.ts';
import type { Services } from './services.ts';

/**
 * Starts the worker's jobs: it works each provider's queue of calls, with no
 * more calls to the provider at once than the provider allows. There is one
 * worker, so its limit is the limit.
 */
export async function startWorker(services: Services): Promise<void> {
	for (const [name, provider] of Object.entries(services.providers)) {
		await services.boss.work<CallJob>(
			callQueue(name),
			{ localConcurrency: provider.concurrency },
			async ([job]) => makeCall(services, job.data.callId, job.signal)
		);
	}
}
