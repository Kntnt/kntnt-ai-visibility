import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { expect, type App } from './test.ts';
import { signInTheAdministrator } from './users.ts';

/** A response's status and headers, as a page's and a request's alike give them. */
export interface Answered {
	status(): number;
	headers(): Record<string, string>;
	json(): Promise<unknown>;
}

/**
 * A response of each kind that the tool gives, by what it is: pages with and
 * without a session, the redirect to sign-in, a page's data, an action's
 * result, an endpoint's, a static file, SvelteKit's refusal of a form sent
 * from another site, the error page, the hook's own failure page and
 * SvelteKit's own response where the hooks fail for a page's data. Signs the
 * template's administrator in on the page.
 */
export async function responsesOfEachKind(page: Page, app: App): Promise<Record<string, Answered>> {
	const responses: Record<string, Answered> = {};
	const visit = async (kind: string, address: string) => {
		const response = await page.goto(address);
		if (!response) throw new Error(`${address} gave no response.`);
		responses[kind] = response;
	};

	await visit('a page without a session', '/sign-in');
	Object.assign(responses, await redirectsToSignIn(page, app));
	await signInTheAdministrator(page);
	await visit('a page', '/status');
	responses['a page’s data'] = await page.request.get(
		'/status/__data.json?x-sveltekit-invalidated=01'
	);
	// Refused, since the new password is too short, before it is checked.
	responses['an action’s result'] = await page.request.post('/sign-in?/changePassword', {
		headers: enhanced(app),
		form: { current: 'not the password', new: 'short' }
	});
	responses['an endpoint’s'] = await page.request.get('/health');
	responses['a static file'] = await page.request.get('/robots.txt');
	responses['the refusal of a form sent from another site'] = await page.request.post(
		'/sign-in?/signIn',
		{ headers: { origin: 'https://elsewhere.example' }, form: { email: '', password: '' } }
	);
	await visit('the error page', '/an-address-that-leads-nowhere');
	// Without `member`, the tool can't tell who is signed in.
	await app.database.db.execute(sql`alter table member rename to member_elsewhere`);
	try {
		await visit('the hook’s own failure page', '/');
		responses['SvelteKit’s response where the hooks fail for a page’s data'] =
			await page.request.get('/status/__data.json?x-sveltekit-invalidated=01');
	} finally {
		await app.database.db.execute(sql`alter table member_elsewhere rename to member`);
	}
	return responses;
}

/**
 * What a visitor without a session gets who asks for Settings: for its
 * page, and for its data, as SvelteKit does where a link is followed, a
 * redirect to sign-in; for an action, as an enhanced form does, the refusal
 * that tells the page that the sign-in has ended.
 */
export async function redirectsToSignIn(page: Page, app: App): Promise<Record<string, Answered>> {
	return {
		'the redirect to sign-in': await page.request.get('/settings', {
			headers: { accept: 'text/html' },
			maxRedirects: 0
		}),
		'the redirect of a page’s data to sign-in': await page.request.get(
			'/settings/__data.json?x-sveltekit-invalidated=01',
			{ maxRedirects: 0 }
		),
		'the refusal of an enhanced form without a session': await page.request.post(
			'/settings?/save',
			{ headers: enhanced(app), form: {}, maxRedirects: 0 }
		)
	};
}

/** The headers with which a page's script sends a form to an action, as `enhance` does, from the tool's own origin. */
function enhanced(app: App): Record<string, string> {
	return { accept: 'application/json', 'x-sveltekit-action': 'true', origin: app.url };
}

/** The Content Security Policy, directive by directive, as the spec gives it. */
const policy: Record<string, string[]> = {
	'default-src': ["'self'"],
	'script-src': ["'self'"],
	'style-src': ["'self'", "'unsafe-inline'"],
	'img-src': ["'self'", 'data:'],
	'connect-src': ["'self'"],
	'object-src': ["'none'"],
	'base-uri': ["'self'"],
	'form-action': ["'self'"],
	'frame-ancestors': ["'none'"]
};

/**
 * Expects the response to carry the tool's security headers: the policy,
 * with the nonces of a page's own scripts, if any; `nosniff`; the referrer
 * sent to the tool alone; and, where the tool is served over HTTPS, HTTPS
 * alone for a year, and otherwise nothing of HTTPS.
 */
export function expectSecurityHeaders(kind: string, response: Answered, https: boolean): void {
	const headers = response.headers();
	const directives = Object.fromEntries(
		(headers['content-security-policy'] ?? '')
			.split(';')
			.map((directive) => directive.trim().split(/\s+/))
			.filter(([name]) => name)
			.map(([name, ...sources]) => [
				name,
				sources.filter((source) => !source.startsWith("'nonce-"))
			])
	);
	expect(directives, `the policy of ${kind}`).toEqual(policy);
	expect(headers['x-content-type-options'], kind).toBe('nosniff');
	expect(headers['referrer-policy'], kind).toBe('same-origin');
	expect(headers['strict-transport-security'], kind).toBe(https ? 'max-age=31536000' : undefined);
}
