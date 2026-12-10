// Gemini, through the AI SDK and Google's provider for it.
import {
	createGoogle,
	googleModelCapabilities,
	type GoogleLanguageModelOptions
} from '@ai-sdk/google';
import { generateText, type APICallError } from 'ai';
import type { Answer, Provider, SourceReference } from '../providers.ts';
import { list } from '../settings/changes.ts';
import type { ProviderSettings } from '../settings/settings.ts';
import {
	adapter,
	normalisedFinishReason,
	type AdapterOptions,
	type Call,
	type Fetch
} from './http.ts';

/** The environment variable that holds the API key for Gemini. */
export const geminiKeyVariable = 'AI_VISIBILITY_GEMINI_API_KEY';

/** Asks Gemini. */
export function gemini(options: AdapterOptions): Provider {
	return adapter(
		{
			keyVariable: geminiKeyVariable,
			// A few at once: a call with Google Search reads few tokens, and
			// Google's limits a minute are far above what a run asks.
			concurrency: 4,
			checkSettings,
			ask,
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

/**
 * What Gemini would refuse in the settings. Which efforts a model takes is
 * known only for the models in the AI SDK's catalogue; another model may
 * take any of Gemini's efforts, and `check` tells whether it does.
 */
function checkSettings({ model, effort, location }: ProviderSettings): string[] {
	const problems: string[] = [];
	const known =
		googleModelCapabilities(model)?.endpoints.generateContent?.capabilities.reasoning?.efforts;
	if (!efforts.includes(effort)) {
		problems.push(`Gemini takes the efforts ${list(efforts)}, not "${effort}".`);
	} else if (known?.length === 0) {
		problems.push(`The model ${model} takes no effort, which is always set. Choose another model.`);
	} else if (known && !known.includes(effort)) {
		problems.push(`The model ${model} takes the efforts ${list([...known])}, not "${effort}".`);
	}
	if (location !== null) {
		problems.push(
			'Gemini takes no location, since its web search is told no country. Leave the location out.'
		);
	}
	return problems;
}

async function ask({ question, settings, apiKey, fetch, signal }: Call): Promise<Answer> {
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
		baseURL: 'https://generativelanguage.googleapis.com/v1beta',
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
		sourceReferences: citedSources(responses),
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
 * The sources the answers' text cites, in the order it first cites them,
 * each once: the grounding chunks that Google links to parts of the text.
 * Each is Google's own redirect to the source, with the source's domain as
 * its title. The chunks the text does not cite are in the raw responses.
 */
function citedSources(bodies: ResponseBody[]): SourceReference[] {
	const sources = new Map<string, SourceReference>();
	for (const body of bodies) {
		const grounding = body.candidates?.[0]?.groundingMetadata;
		const chunks = grounding?.groundingChunks ?? [];
		for (const support of grounding?.groundingSupports ?? []) {
			for (const index of support.groundingChunkIndices ?? []) {
				const web = chunks[index]?.web;
				if (!web?.uri || sources.has(web.uri)) continue;
				sources.set(web.uri, { title: web.title ?? null, url: web.uri });
			}
		}
	}
	return [...sources.values()];
}

const sum = (numbers: number[]) => numbers.reduce((a, b) => a + b, 0);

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
