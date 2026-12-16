import { isHttpError, isRedirect, redirect, type Redirect, type RequestEvent } from '@sveltejs/kit';
import {
	sequence,
	type Handle,
	type HandleServerError,
	type ServerInit
} from '@sveltejs/kit/hooks';
import { building } from '$app/env';
import { auth, database } from '#lib/server/app.ts';
import { member } from '#lib/server/db/schema.ts';
import { refuseMistakes } from '#lib/server/env.ts';
import { failurePage } from '#lib/server/failure-page.ts';
import { readInstallation, type Organisation, type Role } from '#lib/server/installation.ts';
import { log } from '#lib/server/log.ts';
import { release } from '#lib/server/release.ts';
import { secured } from '#lib/server/security.ts';
import { fromScript, refusedForSignIn } from '#lib/server/sign-in-ended.ts';
import { logUnexpectedError } from '#lib/server/unexpected-errors.ts';
import { membershipOf } from '#lib/server/users.ts';
import { languages } from '#lib/language.ts';
import { chosenTheme, themeCookie } from '#lib/theme.ts';
import { extractLocaleFromRequest, getTextDirection } from '#lib/paraglide/runtime.js';
import { paraglideMiddleware } from '#lib/paraglide/server.js';

/**
 * Refuses to start the app with a mistake in its environment, as the worker
 * does: it logs each, and exits with an error. In the image, the preload
 * that gives SvelteKit its origin has refused it already. Otherwise it logs
 * that it has started, naming the release, so that after an upgrade whoever
 * runs the tool sees that the new one runs. Building the app needs no
 * environment, and logs nothing.
 */
export const init: ServerInit = async () => {
	if (building) return;
	await refuseMistakes('app');
	log.info('app', `${release()} started`);
};

/**
 * Gives an unexpected error, such as one thrown where a page is loaded or a
 * form is sent, a reference, and logs it with the reference. The page gets
 * the generic message and the reference, which its error page, or the
 * message of a failed action, shows, and never the error itself. The message
 * carries the reference too, for SvelteKit's static fallback page, which is
 * given only the message.
 */
export const handleError: HandleServerError = ({ kind, error, event }) => {
	if (kind !== 'unknown') return;
	const reference = logUnexpectedError(event, error);
	return { message: `Internal Error. Reference: ${reference}`, reference };
};

/**
 * Gives every response that the hooks give the tool's security headers, the
 * hook's own failure page among them, with the policy where SvelteKit hasn't
 * given it one, and HTTPS alone where the tool is served over HTTPS, which
 * the address it is reached at, its public address, says.
 *
 * A redirect that a hook below throws, such as to sign-in, becomes its
 * response here, as SvelteKit would make it, so that it carries them too. A
 * cookie that a hook set before it doesn't go with it, as when Better Auth
 * deletes the cookie of a session that has ended, which it does again at
 * sign-in.
 *
 * What SvelteKit and its adapter give outside the hooks carries none: the
 * static files, which hold nothing the policy would refuse; SvelteKit's
 * refusal of a form sent from another site; and its response where the
 * hooks fail for a request other than for a page, which `failSafely` leaves
 * to it.
 */
const secure: Handle = async ({ event, resolve }) => {
	const response = await resolve(event).catch((thrown: unknown) => {
		if (isRedirect(thrown)) return redirection(event, thrown);
		throw thrown;
	});
	return secured(response, { https: event.url.protocol === 'https:' });
};

/**
 * The response to a redirect, as SvelteKit makes it of one thrown in a hook:
 * the redirect as data, for a request for a page's data or from an enhanced
 * form, whose script follows it, and the redirect itself for anything else.
 */
function redirection(event: RequestEvent, { status, location }: Redirect): Response {
	if (event.isDataRequest || event.request.headers.get('x-sveltekit-action') === 'true') {
		return Response.json(
			{ type: 'redirect', status, location },
			{ headers: { 'cache-control': 'private, no-store' } }
		);
	}
	return new Response(null, { status, headers: { location } });
}

/**
 * Responds to a request for a page with an error page of the tool's own, 500,
 * in the user's language and theme, where the hooks below fail, such as when
 * the database can't be read, rather than with SvelteKit's bare fallback
 * page. The error goes to the log, and the page shows only its reference. A
 * request for data or for JSON, such as a form sent from a page, gets
 * SvelteKit's own response, which `handleError` gives the reference.
 */
const failSafely: Handle = async ({ event, resolve }) => {
	try {
		return await resolve(event);
	} catch (error) {
		const forPage =
			!event.isDataRequest && event.request.headers.get('accept')?.includes('text/html');
		if (isRedirect(error) || isHttpError(error) || !forPage) throw error;
		const reference = logUnexpectedError(event, error);
		const language = extractLocaleFromRequest(event.request);
		const theme = chosenTheme(event.cookies.get(themeCookie));
		return new Response(failurePage(language, theme, reference), {
			status: 500,
			headers: { 'content-type': 'text/html; charset=utf-8' }
		});
	}
};

/** The pages that a visitor sees without signing in, besides `/health` and the error pages. */
const open = new Set(['/sign-in', '/set-up', '/set-password']);

/**
 * Lets a request through to the tool only in an installation that is ready
 * for it and only for a user signed in. It reads, at every request, what the
 * installation holds, and the session with the user's role from the
 * database, so that a user removed or demoted loses their access at once.
 *
 * - `/health` responds whatever the installation holds.
 * - An installation with no administrator shows on every page how to make a
 *   set-up link, except on the set-up page, which the link opens; and one
 *   that holds several organisations shows on every page that it must be
 *   split. A form sent there leads to that page.
 * - A visitor without a session is sent to sign-in from every page but the
 *   open ones and the error pages, with the page asked for, to return to. A
 *   page's own script, such as an enhanced form's, is told so with 401
 *   instead, so that the page lets the user sign in again where they are.
 */
const guard: Handle = async ({ event, resolve }) => {
	const route = event.route.id;
	if (route === '/health') return resolve(event);

	const installation = await readInstallation(database());
	if (installation.state !== 'ready') {
		if (installation.state === 'no administrator' && route === '/set-up') return resolve(event);
		if (event.request.method !== 'GET' && event.request.method !== 'HEAD') {
			redirect(303, event.url.pathname);
		}
		event.locals.notice = installation.state;
		return resolve(event);
	}

	event.locals.organisation = installation.organisation;
	event.locals.user = await signedIn(event.request.headers, installation.organisation);
	// An address that leads nowhere has no route, and gets the error page.
	if (!event.locals.user && route !== null && !open.has(route)) {
		if (fromScript(event)) return refusedForSignIn(event);
		const asked = event.url.pathname + event.url.search;
		redirect(303, asked === '/' ? '/sign-in' : `/sign-in?to=${encodeURIComponent(asked)}`);
	}
	return resolve(event);
};

/** The user whose session the request carries, if they are a member of the organisation. */
async function signedIn(headers: Headers, organisation: Organisation): Promise<App.Locals['user']> {
	const session = await auth().api.getSession({ headers });
	if (!session) return undefined;
	const [membership] = await database()
		.select({ role: member.role })
		.from(member)
		.where(membershipOf(session.user.id, organisation.id));
	if (!membership) return undefined;
	const { id, name, email } = session.user;
	return { id, name, email, role: membership.role as Role };
}

/**
 * Draws the page in the theme chosen in this browser, from its cookie, so
 * that the first response already carries it and the page never flashes in
 * another. Auto, the default, is left to the style sheet, which follows the
 * system's setting.
 */
const theme: Handle = ({ event, resolve }) => {
	event.locals.theme = chosenTheme(event.cookies.get(themeCookie));
	return resolve(event, {
		transformPageChunk: ({ html }) => html.replace('%kav.theme%', event.locals.theme)
	});
};

/**
 * Gives the request its language, which Paraglide finds in the cookie that
 * the user menu sets, else among the browser's preferred languages, else
 * British English, and writes the page in it, with the language's tag, such
 * as `sv-SE`, as its `lang`.
 */
const translation: Handle = ({ event, resolve }) =>
	paraglideMiddleware(event.request, ({ request, locale }) => {
		return resolve(
			{ ...event, request },
			{
				transformPageChunk: ({ html }) =>
					html
						.replace('%paraglide.lang%', languages[locale].tag)
						.replace('%paraglide.dir%', getTextDirection(locale))
			}
		);
	});

export const handle = sequence(secure, failSafely, theme, guard, translation);
