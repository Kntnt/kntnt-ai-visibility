// Gemini, through the AI SDK and Google's provider for it.
import {
	createGoogle,
	googleModelCapabilities,
	type GoogleLanguageModelOptions
} from '@ai-sdk/google';
import { generateText, type APICallError } from 'ai';
import type { Answer, Declaration, Provider, SourceReference } from '../providers.ts';
import type { ProviderSettings } from '../settings/settings.ts';
import {
	adapter,
	effortProblem,
	isRedirect,
	normalisedFinishReason,
	sum,
	type AdapterOptions,
	type Attempt,
	type Fetch
} from './http.ts';

/** The provider's name, its service's own. */
const name = 'Gemini';

/** The environment variable that holds the API key for Gemini. */
export const geminiKeyVariable = 'AI_VISIBILITY_GEMINI_API_KEY';

/** What the Gemini adapter is made with. */
export interface GeminiOptions extends AdapterOptions {
	/** How long following one of Google's redirects may take, in milliseconds. Ten seconds if not given. */
	redirectTimeLimit?: number;
}

/** Asks Gemini. */
export function gemini({ redirectTimeLimit = 10_000, ...options }: GeminiOptions): Provider {
	return adapter(
		{
			name,
			keyVariable: geminiKeyVariable,
			address: 'https://generativelanguage.googleapis.com/v1beta',
			// A few at once: a call with Google Search reads few tokens, and
			// Google's limits a minute are far above what a run asks.
			concurrency: 4,
			declared,
			checkSettings,
			ask: (call) => ask(call, redirectTimeLimit),
			worthRetrying
		},
		options
	);
}

/**
 * A rate limit is worth retrying, but prepaid credits that have run out,
 * which Google may give as one, last until more are bought.
 */
function worthRetrying(error: APICallError): boolean | undefined {
	return /prepayment credits are depleted/i.test(error.message) ? false : undefined;
}

/** The efforts Gemini takes, its thinking levels, from the least to the most. */
const efforts = ['minimal', 'low', 'medium', 'high', 'xhigh'];

/** What Gemini takes, for its card in Settings: no country, since its web search can't be told one. */
const declared: Declaration = {
	efforts,
	takesCountry: false,
	longestAnswer: { least: 1, most: null },
	defaults: {
		switchedOn: true,
		model: 'gemini-3.8-flash',
		effort: 'medium',
		webSearch: true,
		country: null,
		longestAnswer: 16_000
	}
};

/**
 * What Gemini would refuse in the settings. Which efforts a model takes is
 * known only for the models in the AI SDK's catalogue; another model may
 * take any of Gemini's efforts, and `check` tells whether it does.
 */
function checkSettings(settings: ProviderSettings): string[] {
	const { model, country } = settings;
	const problems: string[] = [];
	const modelEfforts =
		googleModelCapabilities(model)?.endpoints.generateContent?.capabilities.reasoning?.efforts;
	const effortIsWrong = effortProblem(name, efforts, settings, modelEfforts);
	if (effortIsWrong) problems.push(effortIsWrong);
	if (country !== null) {
		problems.push(
			'Gemini takes no country, since its web search cannot be told one. Leave the country out.'
		);
	}
	return problems;
}

async function ask(
	{ question, settings, apiKey, fetch, address, signal }: Attempt,
	redirectTimeLimit: number
): Promise<Answer> {
	// Gemini may answer in several requests, each continuing the one before,
	// and the AI SDK gives only the last response; this fetch keeps them all.
	const bodies: string[] = [];
	const keeping: Fetch = async (input, init) => {
		const response = await fetch(input, init);
		if (response.ok) bodies.push(await response.clone().text());
		return response;
	};
	// The key and the address are always given, so that the AI SDK never
	// falls back on the environment variable of Google's own tools.
	const google = createGoogle({
		apiKey,
		baseURL: address,
		fetch: keeping
	});
	const response = await generateText({
		model: google(settings.model),
		prompt: question,
		maxOutputTokens: settings.longestAnswer,
		// Offered, not forced: with no tool config, the model decides whether to search.
		tools: settings.webSearch ? { google_search: google.tools.googleSearch({}) } : undefined,
		providerOptions: {
			google: {
				thinkingConfig: {
					thinkingLevel: settings.effort as ThinkingLevel
				}
			} satisfies GoogleLanguageModelOptions
		},
		// pg-boss retries the call, not the AI SDK.
		maxRetries: 0,
		abortSignal: signal,
		include: { responseBody: true }
	});

	// The AI SDK has read each of them as JSON already.
	const responses = bodies.map((body) => JSON.parse(body) as ResponseBody);
	return {
		text: response.text,
		// Google's redirects stop working after a while, and an answer is never
		// changed once stored, so they are followed now, all at once.
		sourceReferences: await Promise.all(
			sourceReferencesIn(responses).map((reference) =>
				followed(reference, { fetch, signal, timeLimit: redirectTimeLimit })
			)
		),
		modelAskedFor: settings.model,
		// The AI SDK reports the model asked for; only the response names the
		// model that answered.
		modelThatAnswered: responses.at(-1)?.modelVersion ?? settings.model,
		finishReason: normalisedFinishReason(response.finishReason),
		rawFinishReason: response.rawFinishReason ?? null,
		// The AI SDK sums the tokens of all the requests.
		usage: {
			inputTokens: response.usage.inputTokens ?? 0,
			outputTokens: response.usage.outputTokens ?? 0,
			searches: sum(
				responses.map((r) => r.candidates?.[0]?.groundingMetadata?.webSearchQueries?.length ?? 0)
			)
		},
		rawResponses: responses
	};
}

/**
 * The answer's source references: the grounding chunks that Google links to
 * parts of the text, in the order the text first names them, each once. Each
 * is Google's own redirect to the page, with the site's domain as its title.
 * The chunks the text does not name are in the raw responses.
 */
function sourceReferencesIn(bodies: ResponseBody[]): SourceReference[] {
	const references = new Map<string, SourceReference>();
	for (const body of bodies) {
		const grounding = body.candidates?.[0]?.groundingMetadata;
		const chunks = grounding?.groundingChunks ?? [];
		for (const support of grounding?.groundingSupports ?? []) {
			for (const index of support.groundingChunkIndices ?? []) {
				const web = chunks[index]?.web;
				if (!web?.uri || references.has(web.uri)) continue;
				references.set(web.uri, { title: web.title ?? null, url: web.uri });
			}
		}
	}
	return [...references.values()];
}

/**
 * The source reference with where it leads, if it is one of Google's
 * redirects. Only Google's redirects are asked for, never the source they
 * lead to. Each gets a time limit of its own, so that a slow one holds up
 * the call for no longer than that; the call's signal, as when the worker
 * stops, cuts them all short.
 */
async function followed(
	reference: SourceReference,
	{ fetch, signal, timeLimit }: { fetch: Fetch; signal: AbortSignal; timeLimit: number }
): Promise<SourceReference> {
	if (!isGoogleRedirect(reference.url)) return reference;
	const limited = AbortSignal.any([signal, AbortSignal.timeout(timeLimit)]);
	const finalUrl = await whereLeads(reference.url, fetch, limited);
	return {
		...reference,
		redirect: finalUrl === null ? { followed: false } : { followed: true, finalUrl }
	};
}

/**
 * Where one of Google's redirects leads, on through any more of Google's own,
 * or null if it cannot be followed: it fails, its time is up, or it loops.
 */
async function whereLeads(url: string, fetch: Fetch, signal: AbortSignal): Promise<string | null> {
	const seen = new Set<string>();
	let at = url;
	while (isGoogleRedirect(at)) {
		if (seen.has(at) || seen.size === mostRedirects) return null;
		seen.add(at);
		try {
			const response = await fetch(at, { redirect: 'manual', signal });
			await response.body?.cancel();
			const location = response.headers.get('location');
			if (!isRedirect(response) || location === null) return null;
			at = new URL(location, at).href;
		} catch {
			return null;
		}
	}
	return at;
}

/** The most of Google's redirects that one source reference is followed through. */
const mostRedirects = 5;

/** Whether an address is one of Google's redirects to the sources it found. */
const isGoogleRedirect = (url: string) =>
	url.startsWith('https://vertexaisearch.cloud.google.com/grounding-api-redirect/');

/** The parts of the body of a response from Gemini's generateContent that the adapter reads itself. */
interface ResponseBody {
	candidates?: {
		groundingMetadata?: {
			groundingChunks?: { web?: { uri?: string; title?: string } }[];
			groundingSupports?: { groundingChunkIndices?: number[] }[];
			webSearchQueries?: string[];
		};
	}[];
	modelVersion?: string;
}

type ThinkingLevel = NonNullable<
	NonNullable<GoogleLanguageModelOptions['thinkingConfig']>['thinkingLevel']
>;
