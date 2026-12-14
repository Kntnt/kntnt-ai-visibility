import { formatNumber } from '#lib/format.ts';
import type { Language } from '#lib/language.ts';
import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';

// The failures of a call to a provider that are the tool's own, rather than
// the provider's, as data, and the one place that puts them into words: in
// the reader's language for Settings, and in English for what the worker
// stores and the commands print. A provider's own error stays in its words.

/** A failure of a call that is the tool's own, not one that the provider gave. */
export type ToolFailure =
	/** No API key, in `.env` or entered in Settings, with the variable that `.env` gives it in. */
	| { failure: 'no-key'; variable: string }
	/** A key entered in Settings that can't be opened, since the key secret has changed or is missing. */
	| { failure: 'unreadable-key' }
	/** An answer that the provider had not finished after the continuations of its paused turn. */
	| { failure: 'unfinished'; provider: string; continuations: number }
	/** No answer within the time limit of a test call. */
	| { failure: 'no-answer' };

/** A failure in words, in the language, such as "No answer came within two minutes." */
export function failureInWords(failure: ToolFailure, language: Language = getLocale()): string {
	const say = words[failure.failure] as (failure: ToolFailure, locale: Language) => string;
	return say(failure, language);
}

const words: {
	[F in ToolFailure['failure']]: (
		failure: Extract<ToolFailure, { failure: F }>,
		locale: Language
	) => string;
} = {
	'no-key': ({ variable }, locale) => m.failure_no_key({ variable }, { locale }),
	'unreadable-key': (_, locale) => m.failure_unreadable_key({}, { locale }),
	unfinished: ({ provider, continuations }, locale) =>
		m.failure_unfinished(
			{ provider, continuations: formatNumber(continuations, locale) },
			{ locale }
		),
	'no-answer': (_, locale) => m.failure_no_answer({}, { locale })
};
