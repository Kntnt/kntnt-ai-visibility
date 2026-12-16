import { describe, expect, it } from 'vitest';
import { secured } from './security.ts';

/** The policy as the spec gives it, with what anything else may come from. */
const policy =
	"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; " +
	"connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

describe('secured', () => {
	it('gives a response the policy, and tells the browser not to guess its type nor to send its address to another site', () => {
		const response = secured(new Response('{}'), { https: false });

		expect(response.headers.get('content-security-policy')).toBe(policy);
		expect(response.headers.get('x-content-type-options')).toBe('nosniff');
		expect(response.headers.get('referrer-policy')).toBe('same-origin');
	});

	it('keeps the policy that SvelteKit has given a page, with the nonce of its scripts', () => {
		const drawn = "script-src 'self' 'nonce-a1b2c3'; frame-ancestors 'none'";
		const page = new Response('<!doctype html>', {
			headers: { 'content-type': 'text/html', 'content-security-policy': drawn }
		});

		const response = secured(page, { https: false });

		expect(response.headers.get('content-security-policy')).toBe(drawn);
		expect(response.headers.get('x-content-type-options')).toBe('nosniff');
	});

	it('tells the browser to reach the tool over HTTPS only, for a year, where it is served so', () => {
		const response = secured(new Response(null, { status: 303 }), { https: true });

		expect(response.headers.get('strict-transport-security')).toBe('max-age=31536000');
	});

	it('says nothing of HTTPS where the tool is served over HTTP', () => {
		const response = secured(new Response(null), { https: false });

		expect(response.headers.has('strict-transport-security')).toBe(false);
	});

	it('gives the headers to a response whose own can’t be changed, as one that fetch gives', () => {
		const response = secured(Response.redirect('https://visibility.example.com/', 303), {
			https: true
		});

		expect(response.status).toBe(303);
		expect(response.headers.get('location')).toBe('https://visibility.example.com/');
		expect(response.headers.get('x-content-type-options')).toBe('nosniff');
	});

	it('keeps the status, the other headers and the body', async () => {
		const response = secured(
			new Response('a body', { status: 422, headers: { 'content-type': 'text/plain' } }),
			{ https: true }
		);

		expect(response.status).toBe(422);
		expect(response.headers.get('content-type')).toBe('text/plain');
		expect(await response.text()).toBe('a body');
	});
});
