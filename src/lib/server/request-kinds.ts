import type { RequestEvent } from '@sveltejs/kit';

// What a request to the tool is, by the marks that SvelteKit and the browser
// give it: a navigation's, for a page or its data, or a page's own script's,
// whose answer the script reads.

/** Whether an enhanced form sent the request, which SvelteKit marks. */
export function fromEnhancedForm(request: Request): boolean {
	return request.headers.get('x-sveltekit-action') === 'true';
}

/** Whether the request asks for a page, as the browser does where it opens one, not for its data. */
export function forPage({ request, isDataRequest }: RequestEvent): boolean {
	return !isDataRequest && (request.headers.get('accept') ?? '').includes('text/html');
}

/**
 * Whether the request was made by a page's own script, rather than by a
 * navigation: an enhanced form's, or a fetch that asks for no page, such as
 * of a file. A request for a page's data is a navigation's, as SvelteKit
 * makes one where a link is followed.
 */
export function fromScript(event: RequestEvent): boolean {
	return fromEnhancedForm(event.request) || (!event.isDataRequest && !forPage(event));
}
