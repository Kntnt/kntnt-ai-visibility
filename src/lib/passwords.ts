import { m } from '#lib/paraglide/messages.js';

// The limits of a password, which the server checks and the pages state.

/** The fewest characters a password may have. */
export const shortestPassword = 12;

/** The most characters a password may have, Better Auth's own limit. */
export const longestPassword = 128;

/** What is wrong with a password chosen, by its limits, in the page's language; undefined if nothing is. */
export function passwordProblem(password: string): string | undefined {
	if (password.length < shortestPassword)
		return m.error_password_short({ length: shortestPassword });
	if (password.length > longestPassword) return m.error_password_long({ length: longestPassword });
	return undefined;
}
