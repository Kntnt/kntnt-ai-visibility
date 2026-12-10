import { systemClock } from '#lib/server/clock.ts';
import { connect, type Database } from '#lib/server/db/index.ts';
import { requireEnv } from '#lib/server/env.ts';
import { health } from '#lib/server/health.ts';
import type { RequestHandler } from './$types';

// Connected at the first request, so that building the app needs no database.
let db: Database | undefined;

/** Tells a monitor outside the server whether the collection is running. */
export const GET: RequestHandler = () =>
	health({
		db: (db ??= connect(requireEnv('DATABASE_URL'))),
		clock: systemClock,
		env: process.env,
		log: (line) => console.log(line)
	});
