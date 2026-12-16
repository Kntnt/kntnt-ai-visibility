import { error, redirect, type RequestEvent } from '@sveltejs/kit';

// What the tool answers a request that came without a valid session, as
// where the sign-in has ended. A page's own script is told so with 401, which
// `#lib/outcome.ts` sorts as the sign-in ended, so that the page lets the user
// sign in again where they are, keeping what they typed. A navigation goes to
// sign-in, which leads back to the page asked for.

/** What SvelteKit's own refusal of a request without a valid session would say. */
const unauthorised = { message: 'Unauthorized' };

/**
 * Whether the request was made by a page's own script, rather than by a
 * navigation: an enhanced form's, which SvelteKit marks, or a fetch that
 * asks for no page, such as of a file. A request for a page's data is a
 * navigation's, as SvelteKit makes one where a link is followed.
 */
export function fromScript({ request, isDataRequest }: RequestEvent): boolean {
	if (request.headers.get('x-sveltekit-action') === 'true') return true;
	return !isDataRequest && !(request.headers.get('accept') ?? '').includes('text/html');
}

/**
 * The response to a request of a page's script without a valid session:
 * 401, as an action's error where it was an enhanced form's, which its
 * script reads as SvelteKit's own, and as the tool's error otherwise.
 */
export function refusedForSignIn(event: RequestEvent): Response {
	const action = event.request.headers.get('x-sveltekit-action') === 'true';
	return Response.json(action ? { type: 'error', error: unauthorised } : unauthorised, {
		status: 401,
		headers: { 'cache-control': 'private, no-store' }
	});
}

/**
 * Ends an action that found no valid session, as the hook ends a request to
 * any page but the open ones: with 401 for a page's script, and otherwise by
 * sending the user to sign-in.
 */
export function signInEnded(event: RequestEvent): never {
	if (fromScript(event)) error(401, unauthorised);
	redirect(303, '/sign-in');
}
