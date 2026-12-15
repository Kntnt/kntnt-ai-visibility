// The worker: `node src/worker/main.ts`, or `pnpm worker`, which loads .env first.
// It runs the background jobs apart from the app (ADR 0001): it starts the
// scheduled runs and makes the calls in the providers' queues.
import { systemClock } from '#lib/server/clock.ts';
import { connect } from '#lib/server/db/index.ts';
import { requireEnv } from '#lib/server/env.ts';
import { log } from '#lib/server/log.ts';
import { release } from '#lib/server/release.ts';
import { attemptTimeout } from './calls.ts';
import { allowsPrivateDestinations } from './destinations/address.ts';
import { startWorker } from './jobs.ts';
import { keySourceFrom } from './keys.ts';
import { providers } from './providers.ts';
import { startBoss } from './queue.ts';

const url = requireEnv('DATABASE_URL');
// A key secret too short is refused here, before the worker starts.
const keys = keySourceFrom(process.env);
const db = connect(url);
const boss = await startBoss(url, providers, { worker: true, log });
const worker = await startWorker({
	db,
	boss,
	clock: systemClock,
	providers,
	keys,
	attemptTimeout,
	allowPrivateDestinations: allowsPrivateDestinations(process.env),
	log
});

// Keep running until stopped.
const running = setInterval(() => {}, 60_000);

async function stop() {
	// Calls still being made get a few seconds to end, and one more to record
	// that they were cut short, within the ten that Docker gives a container to
	// stop before it kills it.
	await worker.stop(7000);
	await db.$client.end();
	clearInterval(running);
	log.info('worker', 'The worker has stopped.');
}

process.once('SIGINT', () => void stop());
process.once('SIGTERM', () => void stop());
// Only once it has reached the database and can be stopped, so that whoever is
// told it has started can stop it. It names the release, so that after an
// upgrade whoever runs the tool sees that the new one runs.
log.info('worker', `${release()} started`);
