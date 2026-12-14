// ChatGPT, through the AI SDK and OpenAI's provider for its Responses API.
import {
	createOpenAI,
	openaiModelCapabilities,
	type OpenAILanguageModelResponsesOptions
} from '@ai-sdk/openai';
import { APICallError, generateText } from 'ai';
import type { Answer, Declaration, Provider } from '../providers.ts';
import type { ProviderSettings } from '../settings/settings.ts';
import { countryProblem } from './countries.ts';
import {
	adapter,
	effortProblem,
	jsonIn,
	normalisedFinishReason,
	sourceReferencesIn,
	type AdapterOptions,
	type Attempt
} from './http.ts';

/** The provider's name, its service's own. */
const name = 'ChatGPT';

/** The environment variable that holds the API key for ChatGPT. */
export const chatgptKeyVariable = 'AI_VISIBILITY_CHATGPT_API_KEY';

/** Asks ChatGPT. */
export function chatgpt(options: AdapterOptions): Provider {
	return adapter(
		{
			name,
			keyVariable: chatgptKeyVariable,
			address: 'https://api.openai.com/v1',
			// Few at once: a call with web search reads many tokens, and OpenAI
			// limits the tokens a minute.
			concurrency: 2,
			declared,
			checkSettings,
			ask,
			worthRetrying
		},
		options
	);
}

/** The efforts ChatGPT takes, from the least to the most. */
const efforts = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];

/** The fewest tokens OpenAI takes as the longest answer. */
const fewestTokens = 16;

/** What ChatGPT takes, for its card in Settings. */
const declared: Declaration = {
	efforts,
	takesCountry: true,
	longestAnswer: { least: fewestTokens, most: null },
	defaults: {
		switchedOn: true,
		model: 'gpt-6.2-astra',
		effort: 'medium',
		webSearch: true,
		country: null,
		longestAnswer: 16_000
	}
};

/**
 * What ChatGPT would refuse in the settings. Which efforts a model takes is
 * known only for the models in the AI SDK's catalogue; another model may
 * take any of ChatGPT's efforts, and `check` tells whether it does.
 */
function checkSettings(settings: ProviderSettings): string[] {
	const { model, effort, webSearch, country, longestAnswer } = settings;
	const problems: string[] = [];
	const reasoning = openaiModelCapabilities(model)?.endpoints.responses?.capabilities.reasoning;
	const modelEfforts = reasoning && (reasoning.support ? reasoning.efforts : []);
	const effortIsWrong = effortProblem(name, efforts, settings, modelEfforts);
	if (effortIsWrong) {
		problems.push(effortIsWrong);
	} else if (webSearch && effort === 'minimal') {
		problems.push(
			'ChatGPT does not search the web with the effort "minimal". Choose another effort, or switch web search off.'
		);
	}
	const countryIsWrong = countryProblem(country);
	if (countryIsWrong) problems.push(countryIsWrong);
	if (longestAnswer < fewestTokens) {
		problems.push(
			`The longest answer must be at least ${fewestTokens} tokens, the least that ChatGPT takes.`
		);
	}
	return problems;
}

async function ask({
	question,
	settings,
	apiKey,
	fetch,
	address,
	signal
}: Attempt): Promise<Answer> {
	// The key and the address are always given, so that the AI SDK never
	// falls back on the environment variables of OpenAI's own tools.
	const openai = createOpenAI({ apiKey, baseURL: address, fetch });
	const { country } = settings;
	const response = await generateText({
		model: openai.responses(settings.model),
		prompt: question,
		maxOutputTokens: settings.longestAnswer,
		// Offered, not forced: with no tool choice, the model decides whether to search.
		tools: settings.webSearch
			? {
					web_search: openai.tools.webSearch(
						country ? { userLocation: { type: 'approximate', country } } : {}
					)
				}
			: undefined,
		providerOptions: {
			openai: {
				reasoningEffort: settings.effort,
				// The effort is sent for any model, even one the AI SDK does not
				// know as a reasoning model, which it would otherwise leave out.
				forceReasoning: true,
				// No summary of the reasoning, which the AI SDK would otherwise ask for.
				reasoningSummary: null,
				// OpenAI keeps no copy of the response, since no conversation is continued.
				store: false
			} satisfies OpenAILanguageModelResponsesOptions
		},
		// pg-boss retries the call, not the AI SDK.
		maxRetries: 0,
		abortSignal: signal,
		include: { responseBody: true }
	}).catch((error: unknown) => {
		throw failedResponse(error);
	});

	const body = response.finalStep.response.body as ResponseBody;
	return {
		text: response.text,
		sourceReferences: sourceReferencesIn(response.content),
		modelAskedFor: settings.model,
		modelThatAnswered: response.finalStep.response.modelId,
		finishReason: normalisedFinishReason(response.finishReason),
		// OpenAI gives a reason only when the answer is incomplete; otherwise its status says how it ended.
		rawFinishReason: body.incomplete_details?.reason ?? body.status,
		usage: {
			inputTokens: response.usage.inputTokens ?? 0,
			outputTokens: response.usage.outputTokens ?? 0,
			searches: searchesIn(body)
		},
		rawResponses: [body]
	};
}

/**
 * How many times the model searched the web for an answer: as OpenAI counts
 * them, or else the web search calls that searched, as against those that
 * opened a page or looked in one.
 */
function searchesIn({ tool_usage, output }: ResponseBody): number {
	return (
		tool_usage?.web_search?.num_requests ??
		output.filter((item) => item.type === 'web_search_call' && item.action?.type === 'search')
			.length
	);
}

/**
 * A response that OpenAI took and then failed comes as an HTTP 200 whose
 * status is failed. The AI SDK reports it as an invalid response or an
 * invalid request, neither worth retrying, but OpenAI's own code tells
 * whether it is.
 */
function failedResponse(error: unknown): unknown {
	if (!APICallError.isInstance(error)) return error;
	const body = jsonIn(error.responseBody) as ErrorBody | undefined;
	if (body?.status !== 'failed') return error;
	const code = body.error?.code ?? 'no code';
	return new APICallError({
		message: `The response failed with ${code}: ${body.error?.message ?? 'no message'}`,
		url: error.url,
		requestBodyValues: error.requestBodyValues,
		statusCode: 200,
		responseBody: error.responseBody,
		isRetryable: code === 'server_error' || code === 'rate_limit_exceeded'
	});
}

/**
 * A rate limit is worth retrying, but a spent quota, which comes as one,
 * lasts until more credit is bought.
 */
function worthRetrying(error: APICallError): boolean | undefined {
	const body = jsonIn(error.responseBody) as ErrorBody | undefined;
	return body?.error?.code === 'insufficient_quota' ? false : undefined;
}

/** The parts of an error from OpenAI's API, or of a response that failed, that the adapter reads itself. */
interface ErrorBody {
	status?: string;
	error?: { code?: string | null; message?: string } | null;
}

/** The parts of the body of a response from OpenAI's Responses API that the adapter reads itself. */
interface ResponseBody {
	status: string;
	incomplete_details: { reason: string } | null;
	tool_usage?: { web_search?: { num_requests: number } };
	output: { type: string; action?: { type: string } }[];
}
