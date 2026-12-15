import { describe, expect, it } from 'vitest';
import { pauseAfter } from './retries.ts';

// The pauses before a delivery that failed is tried again: a minute after its
// first attempt, and twice as long after each one after it, but never more
// than an hour, for as long as it fails.

const minutes = 60_000;

describe('the pause after a delivery’s attempts, all failed', () => {
	it.each([
		[1, 1],
		[2, 2],
		[3, 4],
		[4, 8],
		[5, 16],
		[6, 32],
		[7, 60],
		[8, 60],
		[100, 60],
		[10_000, 60]
	])('after %i attempts is %i minutes', (attempts, pause) => {
		expect(pauseAfter(attempts)).toBe(pause * minutes);
	});
});
