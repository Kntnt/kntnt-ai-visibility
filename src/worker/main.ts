// The worker: `node src/worker/main.ts`, or `pnpm worker`, which loads .env first.
// It runs the background jobs apart from the app (ADR 0001): it starts the
// scheduled runs and makes the calls in the providers' queues.
import { systemClock } from '#lib/server/clock.ts';
import { connect } from '#lib/server/db/index.ts';
import { databaseProblem } from '#lib/server/db/migrate.ts';
import { exitWithError, refuseMistakes, requireEnv } from '#lib/server/env.ts';
import { log } from '#lib/server/log.ts';
import { attemptTimeout } from './calls.ts';
import { allowsPrivateDestinations } from './destinations/address.ts';
import { startWorker } from './jobs.ts';
import { keySourceFrom } from './keys.ts';
import { providers } from './providers.ts';
import { startBoss } from './queue.ts';

await refuseMistakes('worker');
const url = requireEnv('DATABASE_URL');
const keys = keySourceFrom(process.env);
const problem = await databaseProblem(url);
if (problem) {
	log.error('worker', problem);
	await exitWithError();
}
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
// Only once it can be stopped, so that whoever is told it has started can stop it.
log.info('worker', 'The worker has started and reached the database.');
