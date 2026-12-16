import { describe, expect, test } from 'vitest';
import { createLog } from './log.ts';
import { errorForPage, logUnexpectedError, type FailedRequest } from './unexpected-errors.ts';

/** A log that keeps the lines it writes. */
function testLog() {
	const lines: string[] = [];
	return { log: createLog({ write: (line) => lines.push(...line.split('\n')) }), lines };
}

/** A request to the address, by the method, at the route, made by a user of the role, if any. */
function requestTo(
	address: string,
	{
		method = 'GET',
		route,
		role
	}: { method?: string; route: FailedRequest['route']['id']; role?: 'administrator' | 'observer' }
): FailedRequest {
	return {
		request: new Request(`http://localhost${address}`, { method }),
		url: new URL(`http://localhost${address}`),
		route: { id: route },
		locals: {
			theme: 'auto',
			user: role && { id: 'u1', name: 'Ada Admin', email: 'ada@example.com', role }
		}
	};
}

describe('an unexpected error in a request', () => {
	test('is logged with a new reference, the method, the route with the action, the role and the error’s message, and then its stack', () => {
		const { log, lines } = testLog();
		const error = new Error('The queue is gone.');

		const reference = logUnexpectedError(
			requestTo('/status?/start', {
				method: 'POST',
				route: '/(tool)/status',
				role: 'administrator'
			}),
			error,
			log
		);

		expect(reference).toMatch(/^[0-9A-Z]{8}$/);
		expect(lines[0]).toBe(
			`error app [${reference}]: POST /(tool)/status?/start, role administrator: The queue is gone.`
		);
		expect(lines.length).toBeGreaterThan(1);
		for (const line of lines.slice(1)) expect(line).toMatch(`error app [${reference}]:     at `);
	});

	test('is logged with the path where no route was found, and role none where no one is signed in', () => {
		const { log, lines } = testLog();

		const reference = logUnexpectedError(
			requestTo('/nowhere', { route: null }),
			new Error('The database is gone.'),
			log
		);

		expect(lines[0]).toBe(
			`error app [${reference}]: GET /nowhere, role none: The database is gone.`
		);
	});

	test('of the database is logged by the driver’s reason, never by the query and its values', () => {
		const { log, lines } = testLog();
		// As Drizzle wraps the driver's error: its message holds the query and its values.
		const error = new Error(
			'Failed query: insert into "user" ("email") values ($1)\nparams: ada@example.com',
			{ cause: new Error('duplicate key value violates unique constraint "user_email_key"') }
		);

		logUnexpectedError(
			requestTo('/settings?/add', { method: 'POST', route: '/(tool)/settings' }),
			error,
			log
		);

		expect(lines[0]).toMatch(
			/: POST \/\(tool\)\/settings\?\/add, role none: duplicate key value violates unique constraint "user_email_key"$/
		);
		expect(lines.join('\n')).not.toMatch(/Failed query|insert into|ada@example\.com/);
	});

	test('gets a reference of its own each time', () => {
		const { log } = testLog();
		const request = requestTo('/', { route: '/(tool)' });

		expect(logUnexpectedError(request, new Error('a'), log)).not.toBe(
			logUnexpectedError(request, new Error('a'), log)
		);
	});
});

test('the page gets the reference, and a message that gives it in English and Swedish, for the static fallback page, which knows no language', () => {
	expect(errorForPage('7F3A9C2D')).toEqual({
		message: 'Reference: 7F3A9C2D · Referens: 7F3A9C2D',
		reference: '7F3A9C2D'
	});
});
