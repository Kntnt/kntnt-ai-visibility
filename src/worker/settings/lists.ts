// How the settings module compares and sorts the values of the settings.

/** Compares two texts by their code units, as `Array.prototype.sort` does. */
export function compare(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

/** The items, sorted by a text of each, by its code units. */
export function sortBy<T>(items: T[], key: (item: T) => string): T[] {
	return [...items].sort((a, b) => compare(key(a), key(b)));
}

/** Whether two lists hold the same items, in the same order. */
export function sameItems(a: string[], b: string[]): boolean {
	return a.length === b.length && a.every((item, i) => item === b[i]);
}

/** The fields whose values differ, with their values after, or undefined if none does. */
export function changedFields<T extends object>(before: T, after: T): Partial<T> | undefined {
	const fields = Object.entries(after).filter(
		([key, value]) => JSON.stringify(before[key as keyof T]) !== JSON.stringify(value)
	);
	return fields.length > 0 ? (Object.fromEntries(fields) as Partial<T>) : undefined;
}
