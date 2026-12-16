import type { APIResponse } from '@playwright/test';
import { builtApp } from '#test/browser/routes.ts';
import { expect, test } from '#test/browser/test.ts';

// The example organisation, set up with one administrator, whom no test
// signs in.
test.use({ template: 'administrator' });

/**
 * The routes that a visitor without a session may reach, besides the error
 * pages and the static files: every other one sends them to sign-in, or
 * refuses them.
 */
const open = ['/sign-in', '/set-up', '/set-password', '/health'];

/** The methods that a visitor may ask a route with, which a page's actions and an endpoint take. */
const methods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

/**
 * What the response does with the visitor: sends them to sign-in, as a
 * redirect or, to a page's script, as data, or refuses them; or else what
 * it answered.
 */
async function treatment(response: APIResponse): Promise<string> {
	const status = response.status();
	const signIn = /^\/sign-in(\?|$)/;
	if (status === 303 && signIn.test(response.headers()['location'] ?? '')) return 'sign-in';
	if (status === 401 || status === 403) return 'refused';
	if (response.headers()['content-type']?.startsWith('application/json')) {
		const body = (await response.json()) as { type?: string; location?: string };
		if (body.type === 'redirect' && signIn.test(body.location ?? '')) return 'sign-in';
	}
	return `answered ${status}`;
}

test('every route outside the open list, the app lists them, sends a visitor without a session to sign-in, whatever they ask of it', async ({
	request,
	app
}) => {
	const { routes } = await builtApp();
	const closed = routes.filter(({ id }) => !open.includes(id));
	expect(closed.map(({ id }) => id)).toContain('/(tool)/settings');

	const answered: string[] = [];
	const ask = async (
		what: string,
		address: string,
		options: Parameters<typeof request.fetch>[1]
	) => {
		const response = await request.fetch(address, { maxRedirects: 0, ...options });
		const treated = await treatment(response);
		if (treated !== 'sign-in' && treated !== 'refused') answered.push(`${what}: ${treated}`);
	};
	// From the tool's own origin, as its pages send forms, so that SvelteKit
	// doesn't refuse a form from another site before the hook sees it.
	const headers = { accept: 'text/html', origin: app.url };
	for (const { id, address, page } of closed) {
		for (const method of methods) {
			await ask(`${method} ${id}`, address, { method, headers, form: {} });
		}
		if (page) {
			const data = `${address === '/' ? '' : address}/__data.json?x-sveltekit-invalidated=01`;
			await ask(`the data of ${id}`, data, { headers });
			await ask(`an enhanced form to ${id}`, `${address}?/save`, {
				method: 'POST',
				headers: { ...headers, accept: 'application/json', 'x-sveltekit-action': 'true' },
				form: {}
			});
		}
	}

	expect(answered).toEqual([]);
});

test('the open routes are routes of the app, which a visitor without a session reaches', async ({
	request
}) => {
	const { routes } = await builtApp();
	const ids = routes.map(({ id }) => id);

	for (const id of open) {
		expect(ids, id).toContain(id);
		const response = await request.get(id, { maxRedirects: 0 });
		expect(await treatment(response), id).toMatch(/^answered (200|503)$/);
	}
});

test('the error page and the static files are reached without a session', async ({ request }) => {
	const { files } = await builtApp();

	const nowhere = await request.get('/an-address-that-leads-nowhere', { maxRedirects: 0 });
	expect(nowhere.status()).toBe(404);
	expect(files).toContain('/robots.txt');
	for (const file of files) {
		const response = await request.get(file, { maxRedirects: 0 });
		expect(response.status(), file).toBe(200);
	}
});
