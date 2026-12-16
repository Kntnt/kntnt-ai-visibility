import { describe, expect, it } from 'vitest';
import { securityHeaders } from './security.ts';

/** The policy as the spec gives it, with what anything else may come from. */
const policy =
	"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; " +
	"connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

describe('the security headers', () => {
	it('give the policy, and tell the browser not to guess a type nor to send its address to another site', () => {
		expect(securityHeaders({ https: false })).toEqual({
			'content-security-policy': policy,
			'x-content-type-options': 'nosniff',
			'referrer-policy': 'same-origin'
		});
	});

	it('tell the browser to reach the tool over HTTPS only, for a year, where it is served so', () => {
		expect(securityHeaders({ https: true })).toMatchObject({
			'strict-transport-security': 'max-age=31536000'
		});
	});
});
