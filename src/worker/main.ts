// The worker: `node src/worker/main.ts`, or `pnpm worker`, which loads .env first.
// It runs the background jobs apart from the app (ADR 0001): it starts the
// scheduled runs and makes the calls in the providers' queues.
import { systemClock } from '#lib/server/clock.ts';
import { connect } from '#lib/server/db/index.ts';
import { databaseProblem } from '#lib/server/db/migrate.ts';
import {
	allowsPrivateDestinations,
	checksForReleases,
	exitOnceWritten,
	refuseMistakes,
	requireEnv
} from '#lib/server/env.ts';
import { log } from '#lib/server/log.ts';
import { release } from '#lib/server/release.ts';
import { attemptTimeout } from './calls.ts';
import { startWorker } from './jobs.ts';
import { keySourceFrom } from './keys.ts';
import { providers } from './providers.ts';
import { startBoss } from './queue.ts';

// A signal to stop is heard from the moment the worker begins. Until it works
// the queues, nothing has begun that must end, so it stops at once.
let onStop = async () => {
	log.info('worker', 'The worker has stopped.');
	await exitOnceWritten(0);
};
process.once('SIGINT', () => void onStop());
process.once('SIGTERM', () => void onStop());

await refuseMistakes('worker');
const url = requireEnv('DATABASE_URL');
const keys = keySourceFrom(process.env);
const problem = await databaseProblem(url);
if (problem) {
	log.error('worker', problem);
	await exitOnceWritten(1);
}
const db = connect(url);
const boss = await startBoss(url, providers, { worker: true, log });
// Told to stop while it begins to work the queues, it stops once it does.
let toldToStop = false;
onStop = () => {
	toldToStop = true;
	return Promise.resolve();
};
const worker = await startWorker({
	db,
	boss,
	clock: systemClock,
	providers,
	keys,
	attemptTimeout,
	allowPrivateDestinations: allowsPrivateDestinations(process.env),
	checkForReleases: checksForReleases(process.env),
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

onStop = stop;
if (toldToStop) {
	await stop();
} else {
	// Only once it has reached the database and can be stopped, so that whoever
	// is told it has started can stop it. It names the release, so that after an
	// upgrade whoever runs the tool sees that the new one runs.
	log.info('worker', `${release()} started`);
}
