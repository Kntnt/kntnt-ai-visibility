import { toast } from 'svelte-sonner';
import { deserialize, type ActionResult } from '$app/forms';
import { goto, refreshAll } from '$app/navigation';
import { resolve } from '$app/paths';
import type { Language } from '#lib/language.ts';
import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';
import { signingInAgain } from '#lib/sign-in-again.svelte.ts';

// How a page treats the outcome of a request that its own script makes,
// whether an enhanced form's action or a fetch, so that every page treats
// them alike. A page sorts what came back into an outcome, with
// `outcomeOfAction` for an enhanced form, `sendToAction` for a fetch to an
// action, or `fetchFile` for a file from an endpoint, such as a download, does
// what it does of its own with a success, a refusal and, where it can tell
// what no answer means, no answer, and leaves the rest to `treat`:
//
//     const outcome = outcomeOfAction<Started, Refused>(result);
//     switch (outcome.kind) {
//         case 'success': …; break;
//         case 'refusal': …; break;
//         default: await treat(outcome, m.start_run_failed(), () => form.requestSubmit());
//     }
//
// Where the sign-in has ended, the page lets the user sign in again in a
// dialog, keeping the page as it is, and then makes the request again, as
// what `treat` and `takeDetour` are given does.
//
// No page is replaced by an error page when a request fails: the message
// shows where the user is, and what was typed stays.

/** What a request made by a page's own script came to. */
export type Outcome<Data = Record<string, unknown>, Refusal = Record<string, unknown>> =
	/** It was done, with what the action gives. */
	| { kind: 'success'; data: Data }
	/** It was refused, as an action's `fail` does, with its status and errors at their fields. */
	| { kind: 'refusal'; status: number; data: Refusal }
	/** The server sends the page elsewhere, as after removing oneself, which the page follows. */
	| { kind: 'redirect'; location: string }
	/** The sign-in has ended, so the request came without a valid session. */
	| { kind: 'sign-in ended' }
	/** The user's role doesn't allow it. */
	| { kind: 'access refused' }
	/** Something went wrong in the tool, with the reference that its log line carries, where it has one. */
	| { kind: 'unexpected error'; reference?: string }
	/** No answer came: the network failed, the time limit passed, or a server in front of the tool answered in its place. */
	| { kind: 'no answer' };

/**
 * How long each request that a page's script makes may take, in
 * milliseconds, before its outcome is no answer: the one place that sets
 * them, which the technical design lists.
 */
export const timeLimits = {
	/** A review of Settings' draft, the background check of the draft, and asking whether a save whose answer was lost was saved. */
	review: 30_000,
	/** A save of Settings' draft, which may make test calls and work the hits out again. */
	save: 10 * 60_000,
	/** A form of Settings' Users section: adding a user, a new password link, a change of role and removing a user. */
	usersForm: 30_000,
	/** Changing one's own password. */
	changePassword: 30_000,
	/** A test delivery, which the receiver has 30 seconds to answer. */
	testDelivery: 45_000,
	/** Destinations' other actions, loading the page again among them. */
	destinations: 30_000,
	/** **Start a run** in Status. */
	startRun: 30_000,
	/** Status's update, which is also how often it updates while a run is going. */
	statusUpdate: 10_000,
	/** A page of the answers behind a figure. */
	answers: 30_000,
	/** An Excel download, which the server makes whole before it sends it. */
	excelDownload: 10 * 60_000,
	/** Signing in again in the dialog. */
	signInAgain: 30_000,
	/** Opening a set-up or password link. */
	openLink: 30_000,
	/** The check, before the page's data is loaded again, that the tool can be reached. */
	reloadCheck: 30_000
} as const;

/** An outcome that every page treats alike, whatever it asked: all but a success and a refusal. */
export type Common = Exclude<Outcome<unknown, unknown>, { kind: 'success' } | { kind: 'refusal' }>;

/** An outcome that takes the user from what the page was doing: a redirect, or the sign-in ended. */
export type Detour = Extract<Outcome<unknown, unknown>, { kind: 'redirect' | 'sign-in ended' }>;

/** An outcome that every page says the same of, whatever it asked. */
export type Failure = Extract<
	Outcome<unknown, unknown>,
	{ kind: 'access refused' | 'unexpected error' | 'no answer' }
>;

/**
 * The outcome of an enhanced form's action, from the result that SvelteKit
 * gives the form's callback, with the types of data that the action gives
 * on a success and on a refusal. An error that the tool answered with has the
 * response's status, or the reference of an unexpected error. One with
 * neither was made in the browser, since no answer of the tool's came: the
 * network failed, the time limit passed, or a server in front of the tool,
 * such as Caddy, answered for it.
 */
export function outcomeOfAction<Data = Record<string, unknown>, Refusal = Record<string, unknown>>(
	result: ActionResult
): Outcome<Data, Refusal> {
	switch (result.type) {
		case 'success':
			return { kind: 'success', data: result.data as Data };
		case 'failure':
			return { kind: 'refusal', status: result.status, data: result.data as Refusal };
		case 'redirect':
			return { kind: 'redirect', location: result.location };
		case 'error': {
			const { error } = result;
			return (
				outcomeOfToolError(result.status ?? error.status, error) ??
				(result.status === undefined ? { kind: 'no answer' } : { kind: 'unexpected error' })
			);
		}
	}
}

/**
 * The outcome of an error that the tool answered with, where its status or
 * its reference tells it: the sign-in ended, with 401; access refused, with
 * 403; or an unexpected error, with its reference. Undefined where neither
 * tells it.
 */
function outcomeOfToolError(
	status: number | undefined,
	error: App.Error
): Extract<Common, { kind: 'sign-in ended' | 'access refused' | 'unexpected error' }> | undefined {
	if (status === 401) return { kind: 'sign-in ended' };
	if (status === 403) return { kind: 'access refused' };
	if (error.reference !== undefined)
		return { kind: 'unexpected error', reference: error.reference };
	return undefined;
}

/**
 * Puts a time limit, in milliseconds, on an enhanced form's request, from
 * the `controller` that SvelteKit gives its submit function: once the limit
 * has passed, the request is aborted as timed out, which SvelteKit gives the
 * form's callback as an error with no status, so that its outcome is no
 * answer. (A request aborted otherwise, SvelteKit drops without calling the
 * callback.) Gives what lifts the limit, for the callback to call first.
 *
 *     const saving: SubmitFunction = ({ controller }) => {
 *         const lift = limitTime(controller, timeLimits.usersForm);
 *         return async ({ result }) => {
 *             lift();
 *             const outcome = outcomeOfAction(result);
 *             …
 *         };
 *     };
 */
export function limitTime(controller: AbortController, limit: number): () => void {
	const timer = setTimeout(() => {
		controller.abort(new DOMException('The time limit passed.', 'TimeoutError'));
	}, limit);
	return () => clearTimeout(timer);
}

/**
 * Sends the form to the action at the address, such as `/status?/update`,
 * as an enhanced form would, and gives the outcome. One that hasn't answered
 * within the time limit, in milliseconds, is no answer.
 */
export async function sendToAction<
	Data = Record<string, unknown>,
	Refusal = Record<string, unknown>
>(address: string, form: FormData, limit: number): Promise<Outcome<Data, Refusal>> {
	let response: Response;
	let text: string;
	try {
		response = await fetch(address, {
			method: 'POST',
			body: form,
			headers: { accept: 'application/json', 'x-sveltekit-action': 'true' },
			cache: 'no-store',
			signal: AbortSignal.timeout(limit)
		});
		text = await response.text();
	} catch {
		return { kind: 'no answer' };
	}
	return outcomeOfAction<Data, Refusal>(resultOf(response, text));
}

/** A file that a fetch gave: its bytes, and the name that the tool gives it, if it gives one. */
export interface FetchedFile {
	file: Blob;
	name?: string;
}

/** A file refused, as with 422 where it is too large: the tool's message, which says why. */
export interface RefusedFile {
	message: string;
}

/**
 * Fetches a file from an endpoint at the address, such as an Excel
 * download, and gives the outcome. A file is a success only once all of it
 * has come, so that one that breaks off, or hasn't come whole within the
 * time limit, in milliseconds, is no answer. A request that the tool sends
 * to sign-in came without a valid session.
 */
export async function fetchFile(
	address: string,
	limit: number
): Promise<Outcome<FetchedFile, RefusedFile>> {
	try {
		const response = await fetch(address, {
			cache: 'no-store',
			signal: AbortSignal.timeout(limit)
		});
		if (response.redirected) {
			const { pathname } = new URL(response.url);
			return pathname === resolve('/sign-in')
				? { kind: 'sign-in ended' }
				: { kind: 'redirect', location: response.url };
		}
		if (response.ok) {
			const name = /filename="([^"]+)"/.exec(response.headers.get('content-disposition') ?? '');
			return { kind: 'success', data: { file: await response.blob(), name: name?.[1] } };
		}
		return outcomeOfError(response.status, await errorIn(response));
	} catch {
		return { kind: 'no answer' };
	}
}

/** The tool's error in the response, such as `{ message: 'Not Found' }`, or none where another server answered. */
async function errorIn(response: Response): Promise<App.Error | undefined> {
	try {
		const parsed: unknown = JSON.parse(await response.text());
		return isError(parsed) ? parsed : undefined;
	} catch {
		return undefined;
	}
}

/**
 * The outcome of a request of a file that the tool, or a server in front of
 * it, refused with the status, as the tool's error says, if it was the tool.
 */
function outcomeOfError(
	status: number,
	error: App.Error | undefined
): Outcome<FetchedFile, RefusedFile> {
	if (error === undefined) return { kind: 'no answer' };
	const told = outcomeOfToolError(status, error);
	if (told) return told;
	if (status < 500) return { kind: 'refusal', status, data: { message: error.message } };
	return { kind: 'unexpected error' };
}

/**
 * The action's result, as SvelteKit gives it to an enhanced form's callback,
 * from the response and its text: the action's own, with the response's
 * status where it is an error or a refusal; or, where the action never ran,
 * an error with the response's status, and the tool's error where it gave
 * one, such as the hook's refusal.
 */
function resultOf(response: Response, text: string): ActionResult {
	let parsed: unknown;
	try {
		parsed = deserialize(text);
	} catch {
		parsed = undefined;
	}
	if (isActionResult(parsed)) {
		return parsed.type === 'error' || parsed.type === 'failure'
			? { ...parsed, status: response.status }
			: parsed;
	}
	const error = isError(parsed) ? parsed : {};
	return {
		type: 'error',
		error: { status: response.status, message: response.statusText, ...error }
	};
}

function isActionResult(parsed: unknown): parsed is ActionResult {
	const type = (parsed as { type?: unknown } | undefined)?.type;
	return type === 'success' || type === 'failure' || type === 'redirect' || type === 'error';
}

function isError(parsed: unknown): parsed is App.Error {
	return typeof (parsed as { message?: unknown } | undefined)?.message === 'string';
}

/**
 * What a page says of an outcome that every page says the same of, in the
 * language of the interface unless another is given: access refused, an
 * unexpected error, with "Reference: 7F3A9C2D" where it has one, or no answer.
 */
export function messageOf(failure: Failure, language: Language = getLocale()): string {
	const options = { locale: language };
	switch (failure.kind) {
		case 'access refused':
			return m.outcome_access_refused({}, options);
		case 'unexpected error': {
			const text = m.outcome_unexpected_error({}, options);
			const { reference } = failure;
			return reference ? `${text} ${m.error_reference({ reference }, options)}` : text;
		}
		case 'no answer':
			return m.outcome_no_answer({}, options);
	}
}

/**
 * Treats an outcome as every page does: takes a detour, and says otherwise
 * in a toast, under the title that says what failed, such as "The run could
 * not be started.", what every page says of it. Where the sign-in had ended,
 * the request is made again, by `repeat`, once the user has signed in again.
 */
export async function treat(
	outcome: Common,
	failed: string,
	repeat?: () => unknown
): Promise<void> {
	if (isDetour(outcome)) {
		await takeDetour(outcome, repeat);
		return;
	}
	toast(failed, { description: messageOf(outcome) });
}

/** Whether the outcome takes the user from what the page was doing. */
export function isDetour(outcome: Outcome<unknown, unknown>): outcome is Detour {
	return outcome.kind === 'redirect' || outcome.kind === 'sign-in ended';
}

/**
 * Follows a redirect; or, where the sign-in has ended, lets the user sign in
 * again where they are, and then makes the request again, by `repeat`, and
 * gives what that gives.
 */
export async function takeDetour<Repeated = void>(
	detour: Detour,
	repeat?: () => Repeated | Promise<Repeated>
): Promise<Repeated | undefined> {
	if (detour.kind === 'redirect') {
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- the address is the server's own redirect.
		await goto(detour.location);
		return undefined;
	}
	if (await signInAgain()) return repeat?.();
	return undefined;
}

/**
 * Lets the user sign in again, where a request found that the sign-in has
 * ended: the page opens the sign-in dialog, unless it is open, and keeps
 * everything as it is while it is. This is the one place that treats the
 * sign-in ended, for every page. Gives whether the user whose page it is
 * has signed in again, once they have; where another user signs in, the
 * page asks to be reloaded, and it never does. A page without the dialog,
 * as outside the tool's frame, goes to sign-in, which leads back to it, and
 * gives that the user hasn't signed in again there.
 */
export async function signInAgain(): Promise<boolean> {
	if (signingInAgain.shown) {
		await signingInAgain.ask();
		return true;
	}
	const here = location.pathname + location.search;
	// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved, with the page to return to.
	await goto(`${resolve('/sign-in')}?to=${encodeURIComponent(here)}`);
	return false;
}

/**
 * Loads the page's data again, as `refreshAll` does, once a request for the
 * page has shown that the tool can be reached and loads it: where it can't,
 * SvelteKit would put an error page in the page's place, and what was typed,
 * such as Settings' draft, would be lost. Where the sign-in has ended, it
 * loads it once the user has signed in again. Gives whether it loaded the
 * data; where it didn't, the page stays as it is.
 */
export async function reloadData(): Promise<boolean> {
	let response: Response;
	try {
		response = await fetch(location.href, {
			method: 'HEAD',
			cache: 'no-store',
			redirect: 'manual',
			signal: AbortSignal.timeout(timeLimits.reloadCheck)
		});
	} catch {
		return false;
	}
	if (response.status === 401) return (await signInAgain()) && reloadData();
	if (!response.ok) return false;
	await refreshAll();
	return true;
}
