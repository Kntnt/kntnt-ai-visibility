/**
 * The page to return to after signing in: the path given, if it is one of the
 * tool's own, and otherwise the Overview, so that a link to sign-in can never
 * send a user to an address outside the tool.
 *
 * The path is checked as given and again as a browser reads it, since dots
 * and escapes can make one that begins with a single slash, such as
 * `/.//example.com`, into one that begins with two, which a browser takes as
 * another host.
 */
export function returnPath(to: string): string {
	if (!isPath(to)) return '/';
	const base = 'http://tool.invalid';
	const url = new URL(to, base);
	if (url.origin !== base || !isPath(url.pathname)) return '/';
	return url.pathname + url.search + url.hash;
}

/** Whether the text is a path on this host: it begins with one slash, and not with a second or a backslash. */
const isPath = (text: string) =>
	text.startsWith('/') && !text.startsWith('//') && !text.startsWith('/\\');
