import type { FinishReason, SourceReference } from '#lib/server/db/collection.schema.ts';
import { chatgpt, chatgptKeyVariable } from './providers/chatgpt.ts';
import { claude, claudeKeyVariable } from './providers/claude.ts';
import { checkQuestion } from './providers/http.ts';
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
	 * the key, the model and the web search. Gives what `ask` gives, and the
	 * HTTP exchanges the call was made of, to be saved as test data.
	 */
	check(settings: ProviderSettings, options: AskOptions): Promise<Checked>;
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
	const outcome: Outcome = {
		ok: false,
		failure: { error: `Asking ${name} is not built yet.`, retryable: false }
	};
	return {
		concurrency: 1,
		checkSettings: () => [],
		ask: () => Promise.resolve(outcome),
		check: () => Promise.resolve({ question: checkQuestion, outcome, exchanges: [] })
	};
}

/** The providers the tool can ask, by the name the settings file gives them. */
export const providers: Record<string, Provider> = {
	claude: claude({ apiKey: process.env[claudeKeyVariable], fetch }),
	chatgpt: chatgpt({ apiKey: process.env[chatgptKeyVariable], fetch }),
	gemini: notBuiltYet('Gemini')
};
