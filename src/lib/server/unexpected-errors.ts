import { randomBytes } from 'node:crypto';
import type { RequestEvent } from '@sveltejs/kit';
import { m } from '#lib/paraglide/messages.js';
import { reasonOf } from './db/index.ts';
import { log as appLog, type Log } from './log.ts';

// An unexpected error in a request to the app gets a reference, which the
// page shows the user, as "Reference: 7F3A9C2D", and its log line carries,
// so that whoever runs the tool finds the line that the user quotes.

/** What the log line of a failed request tells of it. */
export type FailedRequest = Pick<RequestEvent, 'request' | 'url' | 'route' | 'locals'>;

/**
 * Logs an unexpected error in a request, with a new reference, and gives the
 * reference. The line holds the method, the route with the action, such as
 * `POST /(tool)/status?/start`, or the path where no route was found, the
 * user's role, or none, and the error's message, by the driver's own reason
 * where the database failed. The frames of its stack follow, without its
 * message, which Drizzle fills with the query and its values.
 */
export function logUnexpectedError(
	{ request, url, route, locals }: FailedRequest,
	error: unknown,
	log: Log = appLog
): string {
	const reference = newReference();
	const action = [...url.searchParams.keys()].find((key) => key.startsWith('/'));
	const where = (route.id ?? url.pathname) + (action ? `?${action}` : '');
	const role = locals.user?.role ?? 'none';
	const message = `${request.method} ${where}, role ${role}: ${reasonOf(error)}`;
	log.error('app', message + framesOf(error), { reference });
	return reference;
}

/**
 * What the page is given of an unexpected error: its reference, which the
 * error page and the message of a failed action show, and never the error
 * itself. The message carries the reference in English and Swedish, such as
 * "Reference: 7F3A9C2D · Referens: 7F3A9C2D", for SvelteKit's static
 * fallback page, which is given only the message and knows no language.
 */
export function errorForPage(reference: string): { message: string; reference: string } {
	const inEach = (['en', 'sv'] as const).map((locale) =>
		m.error_reference({ reference }, { locale })
	);
	return { message: inEach.join(' · '), reference };
}

/** A new reference, eight letters and digits, such as `7F3A9C2D`. */
function newReference(): string {
	return randomBytes(4).toString('hex').toUpperCase();
}

/** The frames of the error's stack, each on a line of its own after the message, or nothing. */
function framesOf(error: unknown): string {
	const stack = error instanceof Error ? (error.stack ?? '') : '';
	return stack
		.split('\n')
		.filter((line) => /^\s+at /.test(line))
		.map((line) => `\n    ${line.trim()}`)
		.join('');
}
