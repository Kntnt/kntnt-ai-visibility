import type { ActionResult } from '@sveltejs/kit';
import { deserialize } from '$app/forms';
import type { Language } from '#lib/language.ts';
import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';

// How a page treats the outcome of a request that its own script makes,
// whether an enhanced form's action or a fetch, so that every page treats
// them alike.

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

/** An outcome that every page says the same of, whatever it asked. */
export type Failure = Extract<
	Outcome<unknown, unknown>,
	{ kind: 'access refused' | 'unexpected error' | 'no answer' }
>;

/**
 * The outcome of an enhanced form's action, from the result that SvelteKit
 * gives the form's callback. An error that the tool answered with has the
 * response's status, or the reference of an unexpected error. One with
 * neither was made in the browser, since no answer of the tool's came: the
 * network failed, the time limit passed, or a server in front of the tool,
 * such as Caddy, answered for it.
 */
export function outcomeOfAction<Data, Refusal>(
	result: ActionResult<Data & Record<string, unknown>, Refusal & Record<string, unknown>>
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
			const status = result.status ?? error.status;
			if (status === 401) return { kind: 'sign-in ended' };
			if (status === 403) return { kind: 'access refused' };
			if (error.reference !== undefined) {
				return { kind: 'unexpected error', reference: error.reference };
			}
			return result.status === undefined ? { kind: 'no answer' } : { kind: 'unexpected error' };
		}
	}
}

/**
 * Sends the form to the action at the address, such as `/status?/update`,
 * as an enhanced form would, and gives the outcome. One that hasn't answered
 * within the time limit, in milliseconds, is no answer.
 */
export async function sendToAction<Data, Refusal>(
	address: string,
	form: FormData,
	limit: number
): Promise<Outcome<Data, Refusal>> {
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
	return outcomeOfAction(resultOf(response, text));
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
	return { type: 'error', error: { status: response.status, message: response.statusText, ...error } };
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
