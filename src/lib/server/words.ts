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

/**
 * What went wrong, in one line: where the database refused a query, its own
 * reason, which Drizzle wraps in an error that holds the whole query.
 */
export function reasonOf(error: unknown): string {
	const reason = error instanceof Error && error.cause instanceof Error ? error.cause : error;
	return (reason instanceof Error ? reason.message : String(reason)).replaceAll(/\s*\n\s*/g, ' ');
}
