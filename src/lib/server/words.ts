// How the tool puts numbers and lists into the sentences it prints and logs.
import type { Interval } from './intervals.ts';

/** A number of things, such as "1 call" or "1,234 calls". */
export function count(n: number, noun: string, plural = `${noun}s`): string {
	return `${number(n)} ${n === 1 ? noun : plural}`;
}

/** A number with its thousands separated, such as "1,234". */
export function number(n: number): string {
	return n.toLocaleString('en-GB');
}

/**
 * A verb in the present tense as it agrees with a number of things as its
 * subject, such as "awaits" for 1 and "await" for 0 or 2.
 */
export function agreeing(n: number, verb: string): string {
	return n === 1 ? `${verb}s` : verb;
}

/** Joins the items as in a sentence: "a, b and c". */
export function list(items: string[]): string {
	return items.length <= 1
		? items.join('')
		: `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}

/** A share, from 0 to 1, as a percentage with one decimal, such as "12.3%"; a dash for none. */
export function percent(share: number | null): string {
	return share === null ? '–' : percentFormat.format(share);
}

/** A range of shares as percentages with one decimal, such as "10.5–14.2%"; a dash for none. */
export function percentRange(range: Interval | null): string {
	return range === null ? '–' : `${percent(range.low).replace('%', '')}–${percent(range.high)}`;
}

const percentFormat = new Intl.NumberFormat('en-GB', {
	style: 'percent',
	minimumFractionDigits: 1,
	maximumFractionDigits: 1
});

/** A number with one decimal and its sign, such as "+2.2" or "-0.9", and "0.0" with none. */
export function signed(n: number): string {
	return signedFormat.format(n);
}

const signedFormat = new Intl.NumberFormat('en-GB', {
	minimumFractionDigits: 1,
	maximumFractionDigits: 1,
	signDisplay: 'exceptZero'
});
