// The worker's health check, which Compose runs in the worker's container:
// `node src/worker/health-check.ts`. It reads the worker's heartbeat, as
// `/health` does, and exits with 0 while it is at most five minutes old, and
// with 1 when it is older, missing or can't be read, so that `docker compose
// ps` shows the worker as unhealthy. Docker keeps the line it prints with the
// check's result. Docker restarts no container for being unhealthy, so the
// alarm stays with `/health`.
import { systemClock } from '#lib/server/clock.ts';
import { connect, reasonOf } from '#lib/server/db/index.ts';
import { requireEnv } from '#lib/server/env.ts';
import { heartbeatLimit, heartbeatTime, readHeartbeat } from '#lib/server/heartbeat.ts';
import { log } from '#lib/server/log.ts';
import { count } from '#lib/server/words.ts';

const db = connect(requireEnv('DATABASE_URL'));
try {
	const { notedAt, fresh } = await readHeartbeat(db, new Date(systemClock.now()));
	if (!notedAt) {
		log.warn('worker', 'The worker has never begun to plan.');
	} else if (fresh) {
		log.info('worker', `The worker last began to plan at ${heartbeatTime(notedAt)}.`);
	} else {
		const limit = count(heartbeatLimit / 60_000, 'minute');
		log.warn(
			'worker',
			`The worker last began to plan at ${heartbeatTime(notedAt)}, more than ${limit} ago.`
		);
	}
	process.exitCode = fresh ? 0 : 1;
} catch (error) {
	log.error('worker', `The heartbeat of the worker cannot be read: ${reasonOf(error)}`);
	process.exitCode = 1;
} finally {
	await db.$client.end();
}
