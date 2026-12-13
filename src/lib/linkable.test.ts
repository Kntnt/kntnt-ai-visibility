import { describe, expect, it } from 'vitest';
import { linkable } from './linkable.ts';

describe('linkable', () => {
	it('takes a web page, by http or https, and an email address, by mailto, in any case', () => {
		for (const address of [
			'https://www.example.com/page',
			'http://example.com',
			'HTTPS://EXAMPLE.COM/',
			'mailto:info@example.com'
		]) {
			expect(linkable(address), address).toBe(true);
		}
	});

	it('refuses a script, any other scheme, and an address with no scheme', () => {
		for (const address of [
			'javascript:alert(1)',
			'data:text/html,<p>Hello</p>',
			'ftp://example.com/file',
			'www.example.com',
			'/page',
			''
		]) {
			expect(linkable(address), address).toBe(false);
		}
	});
});
