import { describe, expect, it } from 'vitest';
import { axisTicks, axisTop, dayTicks } from './charts.ts';

describe('the value axis', () => {
	it('ends at the first round value a little above the highest point', () => {
		expect(axisTop(0.64)).toBe(0.8);
		expect(axisTop(0.5)).toBe(0.6);
		expect(axisTop(0.47)).toBe(0.5);
		expect(axisTop(0.12)).toBe(0.15);
		expect(axisTop(1)).toBe(1);
	});

	it('ends at 5% with no point, or points near zero', () => {
		expect(axisTop(0)).toBe(0.05);
		expect(axisTop(0.04)).toBe(0.05);
	});

	it('marks the values from zero to its top at a step that suits the top', () => {
		expect(axisTicks(0.05)).toEqual([0, 0.02, 0.04]);
		expect(axisTicks(0.1)).toEqual([0, 0.02, 0.04, 0.06, 0.08, 0.1]);
		expect(axisTicks(0.25)).toEqual([0, 0.05, 0.1, 0.15, 0.2, 0.25]);
		expect(axisTicks(0.5)).toEqual([0, 0.1, 0.2, 0.3, 0.4, 0.5]);
		expect(axisTicks(0.8)).toEqual([0, 0.2, 0.4, 0.6, 0.8]);
	});
});

describe('the time axis', () => {
	it('labels from two to eight days, spread from the first to the last, as the width gives room', () => {
		expect(dayTicks(90, 1200)).toEqual([0, 13, 25, 38, 51, 64, 76, 89]);
		expect(dayTicks(90, 560)).toEqual([0, 22, 45, 67, 89]);
		expect(dayTicks(90, 300)).toEqual([0, 89]);
		expect(dayTicks(90, 100)).toEqual([0, 89]);
	});

	it('labels each day of a short period, and one alone', () => {
		expect(dayTicks(3, 1200)).toEqual([0, 1, 2]);
		expect(dayTicks(1, 1200)).toEqual([0]);
		expect(dayTicks(0, 1200)).toEqual([]);
	});
});
