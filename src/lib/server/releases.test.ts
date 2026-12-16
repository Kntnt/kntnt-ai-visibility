import { describe, expect, it } from 'vitest';
import { checksForReleases, mistakesIn } from './env.ts';
import { newerRelease } from './releases.ts';

describe('the switch, AI_VISIBILITY_CHECK_FOR_RELEASES', () => {
	const database = { DATABASE_URL: 'postgres://postgres:password@postgres:5432/postgres' };

	it('is on when not set, or empty, as Compose gives one not set', () => {
		expect(checksForReleases({})).toBe(true);
		expect(checksForReleases({ AI_VISIBILITY_CHECK_FOR_RELEASES: '' })).toBe(true);
	});

	it('is switched off by false, 0 or no, and on by true, 1 or yes, in any case', () => {
		for (const value of ['false', '0', 'no', 'FALSE', 'No', ' false ']) {
			expect(checksForReleases({ AI_VISIBILITY_CHECK_FOR_RELEASES: value }), value).toBe(false);
		}
		for (const value of ['true', '1', 'yes', 'TRUE', 'Yes']) {
			expect(checksForReleases({ AI_VISIBILITY_CHECK_FOR_RELEASES: value }), value).toBe(true);
		}
	});

	it('takes those values in the app, the worker and the commands without a mistake', () => {
		for (const value of ['false', '0', 'no', 'true', '1', 'yes', 'No', '']) {
			const env = { ...database, AI_VISIBILITY_CHECK_FOR_RELEASES: value, ORIGIN: undefined };
			expect(mistakesIn(env, 'worker'), value).toEqual([]);
			expect(mistakesIn(env, 'command'), value).toEqual([]);
		}
	});

	it('refuses any other value, in the app and the worker alike, in one line that names the variable and says what it takes', () => {
		const env = {
			...database,
			BETTER_AUTH_SECRET: 'a secret that is long enough, at 32+',
			AI_VISIBILITY_ADDRESS: 'visibility.example.com',
			AI_VISIBILITY_CHECK_FOR_RELEASES: 'maybe'
		};
		const line =
			'AI_VISIBILITY_CHECK_FOR_RELEASES is "maybe", which it doesn\'t take. ' +
			'Set it to false, 0 or no to stop the worker asking GitHub for newer releases, or leave it out.';

		expect(mistakesIn(env, 'app')).toEqual([line]);
		expect(mistakesIn(env, 'worker')).toEqual([line]);
		expect(mistakesIn(env, 'command')).toEqual([line]);
		expect(mistakesIn(env, 'migrate')).toEqual([]);
	});
});

describe('a newer release', () => {
	it('is one whose tag is v and three numbers, higher than the release that runs, compared number by number', () => {
		expect(newerRelease('v0.9.0', '0.8.0')).toBe('0.9.0');
		expect(newerRelease('v0.8.1', '0.8.0')).toBe('0.8.1');
		expect(newerRelease('v1.0.0', '0.99.99')).toBe('1.0.0');
	});

	it('counts 0.10.0 as newer than 0.9.0', () => {
		expect(newerRelease('v0.10.0', '0.9.0')).toBe('0.10.0');
		expect(newerRelease('v0.9.0', '0.10.0')).toBeUndefined();
	});

	it('is none where the tag names the release that runs, or a lower one', () => {
		expect(newerRelease('v0.8.0', '0.8.0')).toBeUndefined();
		expect(newerRelease('v0.7.9', '0.8.0')).toBeUndefined();
		expect(newerRelease('v0.8.0', '1.0.0')).toBeUndefined();
	});

	it('is none where the tag has any other form', () => {
		for (const tag of [
			'0.9.0',
			'V0.9.0',
			'v0.9',
			'v0.9.0.1',
			'v0.9.0-rc.1',
			'v0.09.0',
			' v0.9.0',
			'release-0.9.0',
			''
		]) {
			expect(newerRelease(tag, '0.8.0'), tag).toBeUndefined();
		}
	});
});
