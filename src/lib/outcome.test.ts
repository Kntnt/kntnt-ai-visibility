import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { fetchFile, limitTime, messageOf, outcomeOfAction, sendToAction } from './outcome.ts';

// The results that SvelteKit gives an enhanced form's callback, as it gives
// them: an error that the action's own response carries has the status of
// the response; one that SvelteKit makes in the browser, where no response
// of an action came, has none.

describe('the outcome of an enhanced form’s action', () => {
	test('is a success, with the action’s data', () => {
		expect(
			outcomeOfAction({ type: 'success', status: 200, data: { calls: 6 }, location: '/status' })
		).toEqual({ kind: 'success', data: { calls: 6 } });
	});

	test('is a refusal, with its status and its errors at their fields', () => {
		expect(
			outcomeOfAction({
				type: 'failure',
				status: 400,
				data: { errors: { email: 'Give an email address.' } },
				location: '/settings'
			})
		).toEqual({
			kind: 'refusal',
			status: 400,
			data: { errors: { email: 'Give an email address.' } }
		});
	});

	test('is a redirect, with where it leads', () => {
		expect(outcomeOfAction({ type: 'redirect', status: 303, location: '/sign-in' })).toEqual({
			kind: 'redirect',
			location: '/sign-in'
		});
	});

	test('is the sign-in ended, where the request had no valid session', () => {
		expect(
			outcomeOfAction({ type: 'error', error: { status: 401, message: 'Sign in again.' } })
		).toEqual({ kind: 'sign-in ended' });
	});

	test('is access refused, where the role doesn’t allow it', () => {
		expect(
			outcomeOfAction({
				type: 'error',
				status: 403,
				error: { status: 403, message: 'Only an administrator may.' }
			})
		).toEqual({ kind: 'access refused' });
	});

	test('is an unexpected error, with the reference that the server gave it', () => {
		const error = { status: 500, message: 'Internal Error. Reference: 7F3A9C2D' };
		expect(
			outcomeOfAction({ type: 'error', status: 500, error: { ...error, reference: '7F3A9C2D' } })
		).toEqual({ kind: 'unexpected error', reference: '7F3A9C2D' });
	});

	test('is an unexpected error, with the reference, where the tool failed before the action', () => {
		const error = { status: 500, message: 'Internal Error. Reference: 7F3A9C2D' };
		expect(outcomeOfAction({ type: 'error', error: { ...error, reference: '7F3A9C2D' } })).toEqual({
			kind: 'unexpected error',
			reference: '7F3A9C2D'
		});
	});

	test('is an unexpected error, with no reference, where the action’s response has none', () => {
		expect(
			outcomeOfAction({
				type: 'error',
				status: 500,
				error: { status: 500, message: 'Internal Error' }
			})
		).toEqual({ kind: 'unexpected error' });
	});

	test('is no answer, where the network failed or the time limit passed', () => {
		expect(
			outcomeOfAction({ type: 'error', error: { status: 500, message: 'Internal Error' } })
		).toEqual({ kind: 'no answer' });
	});

	test('is no answer, where a server in front of the tool answered in its place', () => {
		expect(
			outcomeOfAction({ type: 'error', error: { status: 502, message: 'Bad Gateway' } })
		).toEqual({ kind: 'no answer' });
	});
});

/**
 * A server that answers each path as the tool, or a server in front of it,
 * would answer a page's request to an action or of a file. An action's
 * success and refusal hold no data: SvelteKit's `deserialize` decodes an
 * action's data in the browser alone, where SvelteKit has set up its
 * transport, so the browser tests show the data.
 */
const answers: Record<
	string,
	{ status: number; type?: string; body?: string; headers?: Record<string, string> }
> = {
	'/success': {
		status: 200,
		body: JSON.stringify({ type: 'success', status: 200 })
	},
	'/refusal': {
		status: 409,
		body: JSON.stringify({ type: 'failure', status: 409 })
	},
	'/redirect': {
		status: 200,
		body: JSON.stringify({ type: 'redirect', status: 303, location: '/sign-in' })
	},
	// As SvelteKit answers where the hook refuses the request before the action.
	'/sign-in-ended': {
		status: 401,
		body: JSON.stringify({ status: 401, message: 'Sign in again.' })
	},
	'/access-refused': {
		status: 403,
		body: JSON.stringify({
			type: 'error',
			error: { status: 403, message: 'Only an administrator may.' }
		})
	},
	'/unexpected-error': {
		status: 500,
		body: JSON.stringify({
			type: 'error',
			error: { status: 500, message: 'Internal Error. Reference: 7F3A9C2D', reference: '7F3A9C2D' }
		})
	},
	'/bad-gateway': { status: 502, type: 'text/html', body: '<h1>502 Bad Gateway</h1>' },
	// Never answers.
	'/silent': { status: 0 },
	// As the tool answers a request of a file, such as an Excel download.
	'/file': {
		status: 200,
		type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
		headers: { 'content-disposition': 'attachment; filename="example-answers.xlsx"' },
		body: 'the file'
	},
	'/file-too-large': {
		status: 422,
		body: JSON.stringify({ message: 'The file is too large for Excel.' })
	},
	'/file-refused': { status: 403, body: JSON.stringify({ message: 'Forbidden' }) },
	'/file-failed': {
		status: 500,
		body: JSON.stringify({ message: 'Internal Error. Reference: 7F3A9C2D', reference: '7F3A9C2D' })
	},
	// As the hook sends a visitor without a session to sign-in.
	'/file-signed-out': {
		status: 303,
		headers: { location: '/sign-in?to=%2Ffile-signed-out' },
		body: ''
	},
	'/sign-in': { status: 200, type: 'text/html', body: '<h1>Sign in</h1>' },
	// Begins the file, and breaks off.
	'/file-cut-off': { status: -1, body: 'the beginning of a file' }
};

let server: Server;
let address: string;

beforeAll(async () => {
	server = createServer((request, response) => {
		const {
			status,
			type = 'application/json',
			body,
			headers
		} = answers[request.url!.split('?')[0]];
		if (status === 0) return;
		if (status === -1) {
			response.writeHead(200, { 'content-type': type }).write(body, () => response.destroy());
			return;
		}
		response.writeHead(status, { 'content-type': type, ...headers }).end(body);
	});
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
	server.closeAllConnections();
	server.close();
	await once(server, 'close');
});

describe('the outcome of a fetch to an action', () => {
	/** Sends an empty form to the action at the path, with a time limit of a second. */
	const send = (path: string) => sendToAction(`${address}${path}?/act`, new FormData(), 1000);

	test('is a success', async () => {
		expect(await send('/success')).toEqual({ kind: 'success', data: undefined });
	});

	test('is a refusal, with its status', async () => {
		expect(await send('/refusal')).toEqual({ kind: 'refusal', status: 409, data: undefined });
	});

	test('is a redirect, with where it leads', async () => {
		expect(await send('/redirect')).toEqual({ kind: 'redirect', location: '/sign-in' });
	});

	test('is the sign-in ended, where the tool answers 401', async () => {
		expect(await send('/sign-in-ended')).toEqual({ kind: 'sign-in ended' });
	});

	test('is access refused, where the tool answers 403', async () => {
		expect(await send('/access-refused')).toEqual({ kind: 'access refused' });
	});

	test('is an unexpected error, with its reference', async () => {
		expect(await send('/unexpected-error')).toEqual({
			kind: 'unexpected error',
			reference: '7F3A9C2D'
		});
	});

	test('is no answer, where a server in front of the tool answers in its place', async () => {
		expect(await send('/bad-gateway')).toEqual({ kind: 'no answer' });
	});

	test('is no answer, where the time limit passes first', async () => {
		const sent = Date.now();
		expect(await sendToAction(`${address}/silent?/act`, new FormData(), 100)).toEqual({
			kind: 'no answer'
		});
		expect(Date.now() - sent).toBeLessThan(1000);
	});

	test('is no answer, where nothing answers at the address', async () => {
		const closed = createServer();
		closed.listen(0, '127.0.0.1');
		await once(closed, 'listening');
		const { port } = closed.address() as AddressInfo;
		closed.close();
		await once(closed, 'close');

		expect(await sendToAction(`http://127.0.0.1:${port}/?/act`, new FormData(), 1000)).toEqual({
			kind: 'no answer'
		});
	});
});

describe('the outcome of a fetch of a file', () => {
	/** Fetches the file at the path, with a time limit of a second. */
	const fetchFrom = (path: string) => fetchFile(`${address}${path}`, 1000);

	test('is a success, with the file and the name the tool gives it', async () => {
		const outcome = await fetchFrom('/file');

		expect(outcome.kind).toBe('success');
		const { file, name } = (outcome as Extract<typeof outcome, { kind: 'success' }>).data;
		expect(await file.text()).toBe('the file');
		expect(name).toBe('example-answers.xlsx');
	});

	test('is a refusal, with its status and the tool’s message', async () => {
		expect(await fetchFrom('/file-too-large')).toEqual({
			kind: 'refusal',
			status: 422,
			data: { message: 'The file is too large for Excel.' }
		});
	});

	test('is the sign-in ended, where the tool answers 401', async () => {
		expect(await fetchFrom('/sign-in-ended')).toEqual({ kind: 'sign-in ended' });
	});

	test('is the sign-in ended, where the tool sends the request to sign-in', async () => {
		expect(await fetchFrom('/file-signed-out')).toEqual({ kind: 'sign-in ended' });
	});

	test('is access refused, where the tool answers 403', async () => {
		expect(await fetchFrom('/file-refused')).toEqual({ kind: 'access refused' });
	});

	test('is an unexpected error, with its reference', async () => {
		expect(await fetchFrom('/file-failed')).toEqual({
			kind: 'unexpected error',
			reference: '7F3A9C2D'
		});
	});

	test('is no answer, where a server in front of the tool answers in its place', async () => {
		expect(await fetchFrom('/bad-gateway')).toEqual({ kind: 'no answer' });
	});

	test('is no answer, where the file breaks off before its end', async () => {
		expect(await fetchFrom('/file-cut-off')).toEqual({ kind: 'no answer' });
	});

	test('is no answer, where the time limit passes first', async () => {
		const sent = Date.now();
		expect(await fetchFile(`${address}/silent`, 100)).toEqual({ kind: 'no answer' });
		expect(Date.now() - sent).toBeLessThan(1000);
	});
});

describe('the time limit of an enhanced form’s request', () => {
	test('aborts the request once it has passed, as timed out, which SvelteKit gives the form’s callback as no answer', async () => {
		const controller = new AbortController();
		limitTime(controller, 100);

		const error: unknown = await fetch(`${address}/silent`, { signal: controller.signal }).catch(
			(error: unknown) => error
		);

		// SvelteKit skips the callback of a request aborted otherwise, as an AbortError.
		expect((error as Error).name).toBe('TimeoutError');
	});

	test('leaves the request alone once it is lifted, as when the answer has come', async () => {
		const controller = new AbortController();
		const lift = limitTime(controller, 100);

		lift();
		await sleep(200);

		expect(controller.signal.aborted).toBe(false);
	});
});

describe('what a page says of an outcome that every page treats alike', () => {
	test.for([
		[
			'en',
			{ kind: 'access refused' },
			'Your role does not allow this. An administrator can change it.'
		],
		[
			'sv',
			{ kind: 'access refused' },
			'Din roll tillåter inte det här. En administratör kan ändra den.'
		],
		[
			'en',
			{ kind: 'unexpected error', reference: '7F3A9C2D' },
			'Something went wrong in the tool. Try again, and if it happens again, tell whoever runs the server. Reference: 7F3A9C2D'
		],
		[
			'sv',
			{ kind: 'unexpected error', reference: '7F3A9C2D' },
			'Något gick fel i verktyget. Försök igen, och om det händer igen, säg till den som driver servern. Referens: 7F3A9C2D'
		],
		[
			'en',
			{ kind: 'unexpected error' },
			'Something went wrong in the tool. Try again, and if it happens again, tell whoever runs the server.'
		],
		['en', { kind: 'no answer' }, 'The tool did not answer. Check the connection, and try again.'],
		[
			'sv',
			{ kind: 'no answer' },
			'Verktyget svarade inte. Kontrollera anslutningen och försök igen.'
		]
	] as const)('in %s, %j is “%s”', ([language, outcome, text]) => {
		expect(messageOf(outcome, language)).toBe(text);
	});
});
