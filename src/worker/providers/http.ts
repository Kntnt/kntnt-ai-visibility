// What the adapters of the providers share: each reaches its provider over
// HTTP through the AI SDK, with a fetch of its own, so that `check` can save
// the exchanges and the tests can play them back.
import { APICallError, type ContentPart, type ToolSet } from 'ai';
import { failureInWords, type ToolFailure } from '#lib/call-failures.ts';
import type { ProviderProblem } from '#lib/settings-errors.ts';
import type {
	Answer,
	AskOptions,
	Checked,
	Declaration,
	Exchange,
	Failure,
	FinishReason,
	Outcome,
	Provider,
	SourceReference,
	Usage
} from '../providers.ts';
import type { ProviderSettings } from '../settings/settings.ts';

export type Fetch = typeof globalThis.fetch;

/**
 * The environment variable that holds a provider's API key, by the name the
 * settings file gives the provider, such as `AI_VISIBILITY_CLAUDE_API_KEY`.
 */
export function keyVariable(provider: string): string {
	return `AI_VISIBILITY_${provider.toUpperCase()}_API_KEY`;
}

/** The environment variable that holds a provider's API address in the browser tests, such as `AI_VISIBILITY_CLAUDE_API_ADDRESS`. */
export function addressVariable(provider: string): string {
	return `AI_VISIBILITY_${provider.toUpperCase()}_API_ADDRESS`;
}

/** What an adapter is made with. */
export interface AdapterOptions {
	/** The provider's API key in the environment, or undefined if its variable is not set, which a call can give in its place. */
	apiKey: string | undefined;
	/** How the adapter reaches the provider: Node's own fetch, or a recording played back in the tests. */
	fetch: Fetch;
	/**
	 * The address of the provider's API, in place of its own, which only the
	 * browser tests give, so that the app asks a server that plays recordings back.
	 */
	address?: string;
}

/** One attempt of a call, as an adapter makes it. */
export interface Attempt {
	question: string;
	settings: ProviderSettings;
	apiKey: string;
	fetch: Fetch;
	/** The address of the provider's API: its own, or the one the adapter was made with. */
	address: string;
	/** Aborts the attempt, such as when it has taken too long or the worker stops. */
	signal: AbortSignal;
}

/** What an adapter says about its provider; `adapter` makes a provider of it. */
export interface AdapterDefinition {
	/** The provider's name, such as ChatGPT, as `Provider` has it. */
	name: string;
	/** The environment variable that holds the provider's API key, such as `AI_VISIBILITY_CLAUDE_API_KEY`. */
	keyVariable: string;
	/** The address of the provider's API, such as `https://api.anthropic.com/v1`. */
	address: string;
	concurrency: number;
	/** What the provider takes, which Settings builds its card from, and which `checkSettings` agrees with. */
	declared: Declaration;
	/** The rules of the provider's own that the settings break. */
	checkSettings(settings: ProviderSettings): ProviderProblem[];
	/** Asks the provider through the AI SDK, and gives the answer. Throws what the AI SDK throws. */
	ask(attempt: Attempt): Promise<Answer>;
	/**
	 * Whether an error from the provider's API is worth retrying, where the
	 * provider's own error says more than its status code; undefined where it
	 * does not.
	 */
	worthRetrying?: (error: APICallError) => boolean | undefined;
}

/**
 * Makes a provider of an adapter: it asks through the fetch it is given, and
 * turns what the adapter throws into a failure.
 */
export function adapter(definition: AdapterDefinition, options: AdapterOptions): Provider {
	const address = options.address ?? definition.address;
	const attempt = async (
		question: string,
		settings: ProviderSettings,
		{ signal, apiKey = options.apiKey }: AskOptions,
		fetch: Fetch
	): Promise<Outcome> => {
		if (!apiKey) {
			const own: ToolFailure = { failure: 'no-key', variable: definition.keyVariable };
			return { ok: false, failure: ownFailure(own, { retryable: false }) };
		}
		try {
			const answer = await definition.ask({ question, settings, apiKey, fetch, address, signal });
			return { ok: true, answer };
		} catch (error) {
			const failure = failureFrom(error, definition.worthRetrying);
			// The error is stored and printed, in one line, so it names no key and no account.
			const anonymous = redacted(failure.error, apiKey)
				.replaceAll(accountId, '<id>')
				.replaceAll(projectNumber, '$1<id>')
				.replaceAll(/\s*\n\s*/g, ' ');
			return { ok: false, failure: { ...failure, error: anonymous } };
		}
	};

	return {
		name: definition.name,
		concurrency: definition.concurrency,
		declared: definition.declared,
		checkSettings: (settings) => definition.checkSettings(settings),
		ask: (question, settings, asked) => attempt(question, settings, asked, options.fetch),
		async check(settings, asked): Promise<Checked> {
			const exchanges: Exchange[] = [];
			const fetch = recording(options.fetch, exchanges, asked.apiKey ?? options.apiKey);
			const outcome = await attempt(checkQuestion, settings, asked, fetch);
			return { question: checkQuestion, outcome, exchanges };
		}
	};
}

/**
 * The answer's source references: the links its text names as its sources,
 * in the order it first names them, each once, as the AI SDK gives them with
 * the text. The search results the model read but did not name are left out;
 * they are in the raw responses.
 */
export function sourceReferencesIn(content: ContentPart<ToolSet>[]): SourceReference[] {
	const references = new Map<string, SourceReference>();
	for (const part of content) {
		if (part.type !== 'text') continue;
		for (const { source } of part.citations ?? []) {
			if (source.sourceType !== 'url' || references.has(source.url)) continue;
			references.set(source.url, { title: source.title ?? null, url: source.url });
		}
	}
	return [...references.values()];
}

/**
 * What an adapter throws for an answer that the provider did not finish,
 * which the AI SDK takes as complete: a failure worth retrying, since an
 * answer is never stored half-finished, with what the attempt used.
 */
export class UnfinishedAnswer extends Error {
	readonly own: ToolFailure;
	readonly usage: Usage;

	constructor(own: ToolFailure, usage: Usage) {
		super(failureInWords(own, 'en'));
		this.own = own;
		this.usage = usage;
	}
}

/** A failure of the tool's own, with its words in English, which the worker stores. */
export function ownFailure(own: ToolFailure, { retryable }: { retryable: boolean }): Failure {
	return { error: failureInWords(own, 'en'), own, retryable };
}

/**
 * What is wrong with the effort, if anything: whether the provider takes it,
 * and where the AI SDK's catalogue knows the model, whether the model does.
 * `modelEfforts` are the efforts the model takes, empty if it takes none, or
 * undefined if the model is not in the catalogue.
 */
export function effortProblem(
	provider: string,
	efforts: string[],
	{ model, effort }: ProviderSettings,
	modelEfforts: readonly string[] | undefined
): ProviderProblem | undefined {
	if (!efforts.includes(effort)) return { problem: 'effort-not-taken', provider, efforts, effort };
	if (modelEfforts?.length === 0) return { problem: 'model-takes-no-effort', model };
	if (modelEfforts && !modelEfforts.includes(effort)) {
		return { problem: 'model-effort-not-taken', model, efforts: [...modelEfforts], effort };
	}
	return undefined;
}

/** Why an answer ended, as the AI SDK reports it, in the tool's words. */
export function normalisedFinishReason(reason: string): FinishReason {
	return reason === 'stop' || reason === 'length' || reason === 'content-filter' ? reason : 'other';
}

/**
 * Sorts what the AI SDK threw into a failure worth retrying or not. An error
 * from the provider's API is worth retrying if its status says so, as a rate
 * limit, an overload or a server error does, unless the provider says
 * otherwise; a refused key, an unknown model or an invalid request is not.
 * Anything else, such as a provider that cannot be reached, a call that was
 * aborted or an answer that was not finished, may go better later.
 */
function failureFrom(error: unknown, worthRetrying: AdapterDefinition['worthRetrying']): Failure {
	if (error instanceof UnfinishedAnswer) {
		return { ...ownFailure(error.own, { retryable: true }), usage: error.usage };
	}
	if (APICallError.isInstance(error)) {
		const retryable = worthRetrying?.(error) ?? error.isRetryable;
		const status = error.statusCode === undefined ? '' : `HTTP ${error.statusCode}: `;
		return { error: `${status}${error.message}`, retryable };
	}
	return { error: error instanceof Error ? error.message : String(error), retryable: true };
}

/**
 * The response headers an exchange keeps, `location` for where a redirect
 * leads. The others can tell who the account is, such as its organisation's id.
 */
const keptHeaders = ['content-type', 'retry-after', 'location'];

/**
 * A fetch that keeps every request and its response as an exchange: the
 * request with no headers, since they hold the key, the response with only
 * the headers in `keptHeaders`, and the key left out wherever it turns up.
 * A redirect is kept without its body, which says no more than its location.
 */
function recording(fetch: Fetch, into: Exchange[], apiKey: string | undefined): Fetch {
	return async (input, init) => {
		const response = await fetch(input, init);
		const headers: Record<string, string> = {};
		for (const name of keptHeaders) {
			const value = response.headers.get(name);
			if (value !== null) headers[name] = value;
		}
		const exchange: Exchange = {
			request: {
				method: init?.method ?? 'GET',
				url: urlOf(input),
				body: readable(typeof init?.body === 'string' ? init.body : '')
			},
			response: {
				status: response.status,
				headers,
				body: isRedirect(response) ? '' : readable(await response.clone().text())
			}
		};
		into.push(JSON.parse(redacted(JSON.stringify(exchange), apiKey)) as Exchange);
		return response;
	};
}

/** The address a fetch is asked for. */
export function urlOf(input: string | URL | Request): string {
	return typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
}

/** Whether a response is a redirect. */
export const isRedirect = (response: Response) => response.status >= 300 && response.status < 400;

/** JSON as a value, so that a saved exchange can be read; anything else as it is. */
function readable(text: string): unknown {
	const value = jsonIn(text);
	return value === undefined ? text : value;
}

/** The value of a text of JSON, such as the body of an error, or undefined if it is none. */
export function jsonIn(text: string | undefined): unknown {
	try {
		return text === undefined ? undefined : (JSON.parse(text) as unknown);
	} catch {
		return undefined;
	}
}

export const sum = (numbers: number[]) => numbers.reduce((a, b) => a + b, 0);

/**
 * An id such as an organisation's, which a provider's error may name: a UUID,
 * as Anthropic's are, or an id such as `org-…` or `proj_…`, as OpenAI's are.
 */
const accountId =
	/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\b(?:org|proj)[-_][A-Za-z0-9]{16,}\b/gi;

/** A project's number, as Google's errors name it, such as `project 123`, `projects/123` or `?project=123`. */
const projectNumber = /(\bprojects?[ /:=]+)\d+/gi;

/** The text with the key left out. */
function redacted(text: string, apiKey: string | undefined): string {
	return apiKey ? text.replaceAll(apiKey, '<API key>') : text;
}

/**
 * The question `check` asks every provider: short, and about the news, so
 * that a model with web search searches.
 */
export const checkQuestion = "What is one of today's main news stories? Answer in one sentence.";
