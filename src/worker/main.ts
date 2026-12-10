// The worker: `node src/worker/main.ts`, or `pnpm worker`, which loads .env first.
// It runs the background jobs apart from the app (ADR 0001); the job queue comes with the runs.
import { sql } from 'drizzle-orm';
import { connect } from '#lib/server/db/index.ts';
import { requireEnv } from '#lib/server/env.ts';

const db = connect(requireEnv('DATABASE_URL'));
await db.execute(sql`select 1`);
console.log('The worker has started and reached the database.');

// Keep running until stopped.
const running = setInterval(() => {}, 60_000);

async function stop() {
	clearInterval(running);
	await db.$client.end();
	console.log('The worker has stopped.');
}

process.once('SIGINT', () => void stop());
process.once('SIGTERM', () => void stop());
