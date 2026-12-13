import { describe, expect, it } from 'vitest';
import { axisTicks, axisTop, brandColour, colourSlots, dayTicks, labelsCrowd } from './charts.ts';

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

describe('the colours', () => {
	it('give the own brand the first colour, and a competitor the colour of its slot after it', () => {
		expect(brandColour(0)).toBe('var(--chart-1)');
		expect(brandColour(1)).toBe('var(--chart-2)');
		expect(brandColour(7)).toBe('var(--chart-8)');
	});

	it('give each competitor switched on the lowest free slot, in the order they are given', () => {
		expect(colourSlots({}, ['c', 'a', 'b'])).toEqual({ c: 1, a: 2, b: 3 });
		expect(colourSlots({ c: 1, a: 2 }, ['c', 'a', 'd'])).toEqual({ c: 1, a: 2, d: 3 });
	});

	it('let a competitor keep its slot until it is hidden, and give a freed slot to the next one switched on', () => {
		const shown = colourSlots({}, ['a', 'b', 'c']);
		const hidden = colourSlots(shown, ['b', 'c']);
		expect(hidden).toEqual({ b: 2, c: 3 });
		expect(colourSlots(hidden, ['b', 'c', 'd'])).toEqual({ b: 2, c: 3, d: 1 });
		expect(colourSlots(hidden, ['d', 'b', 'e', 'c'])).toEqual({ b: 2, c: 3, d: 1, e: 4 });
		expect(colourSlots(hidden, [])).toEqual({});
	});

	it('give the seven slots to seven competitors', () => {
		const seven = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
		expect(Object.values(colourSlots({}, seven)).sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
		expect(colourSlots({ g: 1, f: 7 }, seven)).toMatchObject({ g: 1, f: 7, a: 2, e: 6 });
	});
});

describe('the labels at the curves’ ends', () => {
	it('crowd where any two lie closer than a label’s height, in any order', () => {
		expect(labelsCrowd([40, 100, 48], 13)).toBe(true);
		expect(labelsCrowd([100, 40, 87], 13)).toBe(false);
		expect(labelsCrowd([50, 50], 13)).toBe(true);
	});

	it('never crowd alone', () => {
		expect(labelsCrowd([20], 13)).toBe(false);
		expect(labelsCrowd([], 13)).toBe(false);
	});
});
