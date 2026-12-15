import { database } from '#lib/server/app.ts';
import { systemClock } from '#lib/server/clock.ts';
import { health } from '#lib/server/health.ts';
import { log } from '#lib/server/log.ts';
import type { RequestHandler } from './$types';

/** Tells a monitor outside the server whether the collection is running. */
export const GET: RequestHandler = () =>
	health({
		db: database(),
		clock: systemClock,
		env: process.env,
		log
	});
