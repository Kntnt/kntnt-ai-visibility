// The migrations' entry point: `node src/worker/migrate.ts`, which the
// `migrate` service runs once before the app and the worker start (ADR 0001).
// It applies the migrations the database has not had yet, and exits.
import { migrate } from '#lib/server/db/migrate.ts';
import { requireEnv } from '#lib/server/env.ts';
import { log } from '#lib/server/log.ts';

await migrate(requireEnv('DATABASE_URL'));
log.info('migrate', 'The database is migrated.');
