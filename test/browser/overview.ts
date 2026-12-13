// The Overview's cards, and how its pages write figures in English, for the
// texts that the browser tests expect.
import type { Page } from '@playwright/test';
import { wilson } from '#lib/server/intervals.ts';

/** Some answers, and how many of them hold a hit. */
export interface Counted {
	withHit: number;
	basis: number;
}

/** A card, a region of the page, by its name, such as a metric's. */
export const card = (page: Page, name: string | RegExp) => page.getByRole('region', { name });

/** The Breakdown card, in either language. */
export const breakdownCard = (page: Page) => card(page, /^(Breakdown|Uppdelning)$/);

/**
 * A share as the page writes it in English, such as "42.7%": given from 0
 * to 1, or as the answers counted, of which none give a dash.
 */
export function percent(share: number | Counted): string {
	if (typeof share === 'number') return `${(100 * share).toFixed(1)}%`;
	const { withHit, basis } = share;
	return basis === 0 ? '–' : `${((100 * withHit) / basis).toFixed(1)}%`;
}

/** A share's 95% interval as the page writes it in English, such as "27.9% to 57.8%", or a dash with no answers. */
export function interval({ withHit, basis }: Counted): string {
	if (basis === 0) return '–';
	const { low, high } = wilson(withHit, basis);
	return `${(100 * low).toFixed(1)}% to ${(100 * high).toFixed(1)}%`;
}

/** A number of points as the page writes it in English, with its sign, such as "+9.3" or "−4.0". */
export function points(value: number): string {
	if (Math.abs(value) < 0.05) return '0.0';
	return `${value > 0 ? '+' : '−'}${Math.abs(value).toFixed(1)}`;
}
