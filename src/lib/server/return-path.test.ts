import { describe, expect, it } from 'vitest';
import { returnPath } from './return-path.ts';

describe('returnPath', () => {
	it('gives a path of the tool’s own, with its query and fragment', () => {
		expect(returnPath('/?p=28')).toBe('/?p=28');
		expect(returnPath('/settings')).toBe('/settings');
		expect(returnPath('/?p=28#over-time')).toBe('/?p=28#over-time');
	});

	it('gives the path as a browser would read it, without its dots', () => {
		expect(returnPath('/a/../settings')).toBe('/settings');
		expect(returnPath('/./settings')).toBe('/settings');
	});

	it('gives the Overview for nothing, or for what is no path', () => {
		expect(returnPath('')).toBe('/');
		expect(returnPath('settings')).toBe('/');
		expect(returnPath('https://example.com/')).toBe('/');
		expect(returnPath('javascript:alert(1)')).toBe('/');
	});

	it('gives the Overview for an address of another host, written as a path', () => {
		for (const outside of [
			'//example.com/',
			'/\\example.com/',
			'/.//example.com/',
			'/a/..//example.com/',
			'/%2e//example.com/',
			'/%2E//example.com/',
			'/.\\\\example.com/',
			'/./\\example.com/'
		]) {
			expect(returnPath(outside), outside).toBe('/');
		}
	});
});
