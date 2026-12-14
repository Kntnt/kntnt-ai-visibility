import type { SourceReference } from '#lib/analysis/index.ts';
import type { FinishReason } from '#lib/server/db/collection.schema.ts';
import { chatgpt } from './providers/chatgpt.ts';
import { claude } from './providers/claude.ts';
import { gemini } from './providers/gemini.ts';
import type { AdapterOptions, Fetch } from './providers/http.ts';
import type { ProviderSettings } from './settings/settings.ts';

export type { FinishReason, SourceReference };

/**
 * A provider, behind the interface that every provider's adapter implements,
 * so that another provider can be added without changing the rest of the code.
 */
export interface Provider {
	/**
	 * The provider's name, its service's own, such as ChatGPT, which the
	 * interface gives it in every language.
	 */
	name: string;
	/** How many calls to the provider may run at once, so that a run does not trip its rate limits. */
	concurrency: number;
	/** What the provider takes, which Settings builds its card from. */
	declared: Declaration;
	/**
	 * Returns what is wrong with the settings by the provider's own rules, such
	 * as which efforts and countries it takes, one sentence each. The import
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
	 * the key, the model and the web search. Gives what `ask` gives, and the
	 * HTTP exchanges the call was made of, to be saved as test data.
	 */
	check(settings: ProviderSettings, options: AskOptions): Promise<Checked>;
}

/**
 * What an adapter declares of what its provider takes, beside its name, so
 * that Settings builds the provider's card from it, and from nothing
 * particular to one provider. Settings built from it pass the adapter's own
 * checks, as far as these go.
 */
export interface Declaration {
	/** The efforts it takes, from the least to the most. */
	efforts: string[];
	/** Whether its web search can be told a country to act from. */
	takesCountry: boolean;
	/** The fewest and the most tokens it takes as the longest answer; null where it sets no most. */
	longestAnswer: { least: number; most: number | null };
	/** The settings of a new card, the default effort among them. */
	defaults: Omit<ProviderSettings, 'provider'>;
}

/** What `check` gives. */
export interface Checked {
	/** The question it asked. */
	question: string;
	outcome: Outcome;
	/** Every HTTP request of the call and its response, with no key or account details in them. */
	exchanges: Exchange[];
}

/**
 * What `check --save` saves for each provider, one file each: the question
 * and settings of a call, and its exchanges. The adapters' tests play them back.
 */
export interface Recording {
	provider: string;
	/** When the call was made, as an ISO 8601 time. */
	recordedAt?: string;
	/** For the few that could not be recorded: what they were built from by hand, and why. */
	built?: string;
	question: string;
	settings: ProviderSettings;
	exchanges: Exchange[];
}

/** One HTTP request to a provider and the response to it, as `check --save` saves them and the tests play them back. */
export interface Exchange {
	/** The request, with no headers, since they hold the key. */
	request: { method: string; url: string; body: unknown };
	/** The response, with only the headers that hold nothing about the account. */
	response: { status: number; headers: Record<string, string>; body: unknown };
}

export interface AskOptions {
	/** Aborts the call, such as when the worker stops. */
	signal: AbortSignal;
	/** The API key to call with, in place of the one the provider was made with, such as a test call's. */
	apiKey?: string;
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
	/** What the attempt used, where the provider reports it, as with an answer with no text. */
	usage?: Usage;
}

/** The adapters of the providers the tool can ask, by the name the settings file gives each. */
const adapters: Record<string, (options: AdapterOptions) => Provider> = { claude, chatgpt, gemini };

/**
 * The providers the tool can ask, by the name the settings file gives them,
 * each with its API key from the environment, `AI_VISIBILITY_<PROVIDER>_API_KEY`.
 * The environment can also give a provider's API address in place of its own,
 * `AI_VISIBILITY_<PROVIDER>_API_ADDRESS`, which only the browser tests do, so
 * that no test reaches a provider.
 */
export function providersFrom(
	env: Record<string, string | undefined>,
	fetch: Fetch
): Record<string, Provider> {
	return Object.fromEntries(
		Object.entries(adapters).map(([provider, adapter]) => [
			provider,
			adapter({
				apiKey: env[keyVariable(provider)],
				fetch,
				address: env[addressVariable(provider)]
			})
		])
	);
}

/** The environment variable that holds a provider's API key, such as `AI_VISIBILITY_CLAUDE_API_KEY`. */
export function keyVariable(provider: string): string {
	return `AI_VISIBILITY_${provider.toUpperCase()}_API_KEY`;
}

/** The environment variable that holds a provider's API address in the browser tests, such as `AI_VISIBILITY_CLAUDE_API_ADDRESS`. */
export function addressVariable(provider: string): string {
	return `AI_VISIBILITY_${provider.toUpperCase()}_API_ADDRESS`;
}

/** The providers the tool can ask, by the name the settings file gives them, as the environment sets them up. */
export const providers = providersFrom(process.env, fetch);

/**
 * The name the interface gives a provider, by the name the settings file
 * gives it: its adapter's, such as ChatGPT for `chatgpt`; for a provider the
 * tool can't ask, the settings file's.
 */
export function providerName(provider: string): string {
	return Object.hasOwn(providers, provider) ? providers[provider].name : provider;
}
