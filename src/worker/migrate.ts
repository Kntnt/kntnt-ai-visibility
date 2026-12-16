// The migrations' entry point: `node src/worker/migrate.ts`, which the
// `migrate` service runs once before the app and the worker start (ADR 0001).
// It applies the migrations the database has not had yet, and exits. Where it
// can't, as where the database can't be reached, it says why in one line,
// with no stack trace, and exits with an error, so that Compose starts
// neither the app nor the worker.
import { migrationFailure } from '#lib/server/db/migrate.ts';
import { exitOnceWritten, refuseMistakes, requireEnv } from '#lib/server/env.ts';
import { log } from '#lib/server/log.ts';

await refuseMistakes('migrate');
const failure = await migrationFailure(requireEnv('DATABASE_URL'));
if (failure) {
	log.error('migrate', failure);
	await exitOnceWritten(1);
}
log.info('migrate', 'The database is migrated.');
