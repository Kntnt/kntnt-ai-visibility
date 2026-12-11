// How the tool puts numbers and lists into the sentences it prints and logs.

/** A number of things, such as "1 call" or "1,234 calls". */
export function count(n: number, noun: string, plural = `${noun}s`): string {
	return `${n.toLocaleString('en-GB')} ${n === 1 ? noun : plural}`;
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
export function percentRange(range: { low: number; high: number } | null): string {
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

/**
 * What went wrong, in one line: where the database refused a query, its own
 * reason, which Drizzle wraps in an error that holds the whole query.
 */
export function reasonOf(error: unknown): string {
	const reason = error instanceof Error && error.cause instanceof Error ? error.cause : error;
	return (reason instanceof Error ? reason.message : String(reason)).replaceAll(/\s*\n\s*/g, ' ');
}
