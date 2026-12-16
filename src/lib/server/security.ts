// The security headers that the tool sends itself, so that they hold behind
// any web server in front of it, Caddy or a shared one: the Content Security
// Policy, which SvelteKit sends with each page it draws (vite.config.ts), and
// the headers that the hook sends with every response (hooks.server.ts).
// Vite's configuration imports this module, so it imports nothing of the app.
import type { Config } from '@sveltejs/kit/vite';

/** The directives of a Content Security Policy, as SvelteKit takes them. */
type Directives = NonNullable<NonNullable<Config['csp']>['directives']>;

/**
 * The Content Security Policy. No script runs but the tool's own: SvelteKit
 * adds a nonce for each inline script of its own to a page it draws, and a
 * hash to a page built ahead. Inline styles are allowed, since the
 * components, the charts and the print preview set them, and no hash or
 * nonce goes with them, which would switch that off. Images come from the
 * tool or are written into the page, the page talks only to the tool, sends
 * forms only to it, and no other site may frame it. Anything else, such as a
 * font, a frame or a worker, comes only from the tool.
 */
export const policy: Directives = {
	'default-src': ['self'],
	'script-src': ['self'],
	'style-src': ['self', 'unsafe-inline'],
	'img-src': ['self', 'data:'],
	'connect-src': ['self'],
	'object-src': ['none'],
	'base-uri': ['self'],
	'form-action': ['self'],
	'frame-ancestors': ['none']
};

/** The sources of the policy that are keywords, which a header gives in quotes. */
const keywords = new Set(['self', 'none', 'unsafe-inline']);

/** The policy as a header gives it, as SvelteKit writes it. */
const policyHeader = Object.entries(policy)
	.map(([directive, sources]) =>
		[
			directive,
			...(sources as string[]).map((source) => (keywords.has(source) ? `'${source}'` : source))
		].join(' ')
	)
	.join('; ');

/** How long a browser reaches the tool over HTTPS only, once told to, in seconds: a year. */
const httpsOnlyFor = 365 * 24 * 60 * 60;

/**
 * The response, with the tool's security headers, which the hook gives
 * every response it returns:
 *
 * - the policy, unless SvelteKit has given the response its own, with the
 *   nonces of a page's scripts, so that the pages that SvelteKit doesn't
 *   draw, such as the hook's own failure page, have it too;
 * - that the browser mustn't guess the type of what it gets, but take the
 *   type the response gives;
 * - that the browser sends the page's address, as the referrer, to the tool
 *   alone, so that the Overview's filters in it go nowhere else;
 * - where the tool is served over HTTPS, that the browser reaches it over
 *   HTTPS alone for a year, so that a sign-in is never sent in the clear.
 */
export function secured(response: Response, { https }: { https: boolean }): Response {
	try {
		give(response.headers, https);
		return response;
	} catch {
		// Its headers can't be changed, as those of a response that `fetch` gives can't.
		const copy = new Response(response.body, response);
		give(copy.headers, https);
		return copy;
	}
}

/** Gives the headers the tool's security headers, as `secured` says. */
function give(headers: Headers, https: boolean): void {
	if (!headers.has('content-security-policy')) headers.set('content-security-policy', policyHeader);
	headers.set('x-content-type-options', 'nosniff');
	headers.set('referrer-policy', 'same-origin');
	if (https) headers.set('strict-transport-security', `max-age=${httpsOnlyFor}`);
}
