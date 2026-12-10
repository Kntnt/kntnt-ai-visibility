import type { FinishReason, SourceReference } from '#lib/server/db/collection.schema.ts';
import type { ProviderSettings } from './settings/settings.ts';

export type { FinishReason, SourceReference };

/**
 * A provider, behind the interface that every provider's adapter implements,
 * so that another provider can be added without changing the rest of the code.
 */
export interface Provider {
	/** How many calls to the provider may run at once, so that a run does not trip its rate limits. */
	concurrency: number;
	/**
	 * Returns what is wrong with the settings by the provider's own rules, such
	 * as which efforts and locations it takes, one sentence each. The import
	 * refuses settings that the provider would refuse.
	 */
	checkSettings(settings: ProviderSettings): string[];
	/**
	 * Puts a question to the provider as the settings say: the text alone, with
	 * no system prompt, in a new conversation. Gives the answer or a failure,
	 * and never throws.
	 */
	ask(question: string, settings: ProviderSettings, options: AskOptions): Promise<Outcome>;
	/**
	 * Makes one short call with the settings, for the `check` command, to test
	 * the key, the model and the web search. Gives what `ask` gives.
	 */
	check(settings: ProviderSettings, options: AskOptions): Promise<Outcome>;
}

export interface AskOptions {
	/** Aborts the call, such as when the worker stops. */
	signal: AbortSignal;
}

/** What a call to a provider gives: an answer, or a failure. */
export type Outcome = { ok: true; answer: Answer } | { ok: false; failure: Failure };

/** An answer, as a provider gave it. */
export interface Answer {
	text: string;
	/** In the order the provider gave them. */
	sourceReferences: SourceReference[];
	modelAskedFor: string;
	/** The model the provider reports that it answered with. */
	modelThatAnswered: string;
	finishReason: FinishReason;
	/** The provider's own reason, word for word, if it gave one. */
	rawFinishReason: string | null;
	usage: Usage;
	/** Every response the provider gave for the answer, in order, as it gave them. */
	rawResponses: unknown[];
}

/** What a call used, of what the providers charge for. */
export interface Usage {
	inputTokens: number;
	outputTokens: number;
	searches: number;
}

/** Why a call gave no answer. */
export interface Failure {
	/** What went wrong, in one line, with no key or account details in it. */
	error: string;
	/**
	 * Whether a later attempt may succeed, as after a rate limit or a server
	 * error, and unlike after a refused key or an unknown model.
	 */
	retryable: boolean;
}

/** Stands in for a provider whose adapter is not built yet: it takes any settings, and every call fails. */
function notBuiltYet(name: string): Provider {
	const failure = (): Promise<Outcome> =>
		Promise.resolve({
			ok: false,
			failure: { error: `Asking ${name} is not built yet.`, retryable: false }
		});
	return { concurrency: 1, checkSettings: () => [], ask: failure, check: failure };
}

/** The providers the tool can ask, by the name the settings file gives them. */
export const providers: Record<string, Provider> = {
	claude: notBuiltYet('Claude'),
	chatgpt: notBuiltYet('ChatGPT'),
	gemini: notBuiltYet('Gemini')
};
