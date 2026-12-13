import { flushSync } from 'svelte';

/**
 * Whether the page is being printed: from the browser's `beforeprint` to its
 * `afterprint`, which the print frame follows, or while the Overview's print
 * preview copies the page for its pages. What the style sheet can't lay out
 * for paper, such as a chart, which is drawn to the width it measures, reads
 * it to draw itself as it prints. `on` is the day it prints on, in the
 * browser's own time zone, once the browser has given it.
 */
export const printing: { now: boolean; on?: string } = $state({ now: false });

/** Takes the day it prints on from the browser's clock, as YYYY-MM-DD. */
export function takeToday() {
	const parts = new Intl.DateTimeFormat('en', {
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).formatToParts(Date.now());
	const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value;
	printing.on = `${part('year')}-${part('month')}-${part('day')}`;
}

/**
 * Readies the page for paper at once, since the browser, or the print
 * preview, lays it out as soon as this returns: takes the day and sets `now`,
 * and lets all that reads them draw itself again.
 */
export function readyForPaper() {
	takeToday();
	printing.now = true;
	flushSync();
}
