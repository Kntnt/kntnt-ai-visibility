import { systemClock, type Clock } from '#lib/server/clock.ts';
import { createLog } from '#lib/server/log.ts';
import { attemptTimeout } from '../../src/worker/calls.ts';
import { planDeliveries } from '../../src/worker/destinations/deliveries.ts';
import { startWorker } from '../../src/worker/jobs.ts';
import { startBoss } from '../../src/worker/queue.ts';
import type { Services } from '../../src/worker/services.ts';
import { FakeProvider } from '../fake-provider.ts';
import type { App } from './test.ts';

/**
 * Lets the worker make every call that waits in the app's job queue, as the
 * worker's container does in an installation, and returns once none is left.
 * No worker runs in the browser tests otherwise, so the jobs that the app
 * sends stay in the queue until a test calls this. It runs the worker's jobs
 * in the test's process, against the app's database, with fake providers
 * named claude, chatgpt and gemini in place of the real ones, which give a
 * plain answer to every question. Its job queue only works: it neither plans
 * the scheduled runs nor looks after the queue.
 */
export async function work(app: App): Promise<void> {
	await withWorker(app, undefined, async ({ boss }) => {
		await boss.drain();
	});
}

/**
 * Lets the worker deliver every complete day that waits, to each destination
 * switched on, as it does when it plans every minute, and returns once it
 * has delivered them, or a delivery has failed. It runs as `work` does, by
 * the real clock, or at the time given, with the key secret given, as the
 * app's, which opens the destinations' secrets, and allows private
 * destinations, so that it reaches the fake receiver.
 */
export async function deliver(app: App, keySecret: string, at?: Date): Promise<void> {
	const clock = at ? { now: () => at.getTime() } : systemClock;
	await withWorker(
		app,
		keySecret,
		async (services) => {
			await planDeliveries(services);
			await services.boss.drain();
		},
		clock
	);
}

/** Runs the worker's jobs in the test's process, against the app's database, while the function runs. */
async function withWorker(
	app: App,
	keySecret: string | undefined,
	run: (services: Services) => Promise<void>,
	clock: Clock = systemClock
): Promise<void> {
	const providers = {
		claude: new FakeProvider(),
		chatgpt: new FakeProvider(),
		gemini: new FakeProvider()
	};
	const log = createLog({ write: () => {} });
	const boss = await startBoss(app.database.url, providers, { worker: false, log });
	const services: Services = {
		db: app.database.db,
		boss,
		clock,
		providers,
		keys: { env: {}, secret: keySecret },
		attemptTimeout,
		allowPrivateDestinations: true,
		log
	};
	const worker = await startWorker(services);
	try {
		await run(services);
	} finally {
		await worker.stop(1000);
	}
}
