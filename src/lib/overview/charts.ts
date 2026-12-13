// The Overview's charts of the daily values: what they draw, and their axes.

import type { Metric, Share } from '#lib/server/metrics.ts';

/** A brand's curve in a chart: its daily shares of the chart's metric, in the order of the days. */
export interface ChartSeries {
	key: string;
	name: string;
	/** The own brand's curve, which alone has its band. */
	own: boolean;
	/** Its colour, as CSS. */
	colour: string;
	shares: Share[];
}

/** The day under the crosshair, which all the charts show, and the chart and means that chose it. */
export interface ActiveDay {
	/** The day's place in the period. */
	index: number;
	/** The chart it was chosen in, whose tooltip shows it. */
	metric: Metric;
	by: 'pointer' | 'keyboard';
}

/** The round values that the value axis can end at, as shares. */
const tops = [0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.8, 1];

/**
 * Where the value axis ends: the first round value a little above the
 * highest point drawn, a share from 0 to 1, so that no point touches the
 * top. A chart with no point, or with points near zero, ends at 5%.
 */
export function axisTop(highest: number): number {
	return tops.find((top) => top >= highest * 1.04) ?? 1;
}

/** The values the value axis marks, from zero up to its top, at a step that suits the top. */
export function axisTicks(top: number): number[] {
	const step = top <= 0.1 ? 0.02 : top <= 0.3 ? 0.05 : top <= 0.6 ? 0.1 : 0.2;
	const ticks: number[] = [];
	for (let k = 0; k * step <= top + 1e-9; k++) ticks.push(Math.round(k * step * 100) / 100);
	return ticks;
}

/**
 * The width a chart is drawn to as the page prints, in CSS pixels: the 182
 * millimetres between the margins of an A4 page, which the print style sheet
 * gives, less the Over time card's padding and border, 42 pixels. A chart is
 * drawn to the width it measures, which is the screen's until the page
 * prints, so it is given this one as it prints.
 */
export const printedWidth = Math.floor((182 / 25.4) * 96) - 42;

/**
 * Which of the days the time axis labels, by their place: from two to eight,
 * spread evenly from the first day to the last, as many as the width gives
 * room for, about 110 pixels each. A single day is labelled alone.
 */
export function dayTicks(days: number, width: number): number[] {
	if (days <= 1) return days === 1 ? [0] : [];
	const count = Math.min(days, Math.max(2, Math.min(8, Math.floor(width / 110))));
	return Array.from({ length: count }, (_, k) => Math.round((k * (days - 1)) / (count - 1)));
}

/**
 * A brand's colour in the charts, by its slot: the own brand's is slot 0,
 * and each competitor shown has a slot from 1 to 7, the same in all three
 * charts, which the theme gives a colour of its own in light and dark.
 */
export function brandColour(slot: number): string {
	return `var(--chart-${slot + 1})`;
}

/**
 * The colour slots of the competitors shown, by their ids. A competitor keeps
 * the slot it had until it is hidden, and each competitor switched on takes
 * the lowest free slot, in the order they are given.
 */
export function colourSlots(
	before: Readonly<Record<string, number>>,
	shown: readonly string[]
): Record<string, number> {
	const slots: Record<string, number> = {};
	for (const id of shown) if (before[id] !== undefined) slots[id] = before[id];
	const taken = new Set(Object.values(slots));
	for (const id of shown) {
		if (slots[id] !== undefined) continue;
		let slot = 1;
		while (taken.has(slot)) slot++;
		slots[id] = slot;
		taken.add(slot);
	}
	return slots;
}

/** Whether labels at these heights, in pixels, would crowd: whether any two lie closer than a label's height. */
export function labelsCrowd(heights: readonly number[], labelHeight: number): boolean {
	const sorted = heights.toSorted((a, b) => a - b);
	return sorted.some((y, i) => i > 0 && y - sorted[i - 1] < labelHeight);
}
