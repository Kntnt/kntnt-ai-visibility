// What Settings and the worker share of the providers' API keys.

/** The last four characters of a key, which are all that is shown of it. */
export function lastFour(key: string): string {
	return [...key].slice(-4).join('');
}
