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
