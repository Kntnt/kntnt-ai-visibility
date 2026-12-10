// Claude, through the AI SDK and Anthropic's provider for it.
import {
	anthropicModelCapabilities,
	createAnthropic,
	type AnthropicLanguageModelOptions
} from '@ai-sdk/anthropic';
import { generateText, type APICallError, type ModelMessage } from 'ai';
import type { Answer, Provider } from '../providers.ts';
import { list } from '../settings/changes.ts';
import type { ProviderSettings } from '../settings/settings.ts';
import { locationProblem } from './countries.ts';
import {
	adapter,
	sourceReferencesIn,
	normalisedFinishReason,
	UnfinishedAnswer,
	type AdapterOptions,
	type Attempt
} from './http.ts';

/** The environment variable that holds the API key for Claude. */
export const claudeKeyVariable = 'AI_VISIBILITY_CLAUDE_API_KEY';

/** Asks Claude. */
export function claude(options: AdapterOptions): Provider {
	return adapter(
		{
			keyVariable: claudeKeyVariable,
			// Few at once: a call with web search reads tens of thousands of
			// tokens, and Anthropic limits the input tokens a minute.
			concurrency: 2,
			checkSettings,
			ask,
			worthRetrying
		},
		options
	);
}

/** The efforts Claude takes, from the least to the most. */
const efforts = ['low', 'medium', 'high', 'xhigh', 'max'];

/** The most tokens any Claude model gives in one answer. */
const mostTokens = 128_000;

/**
 * What Claude would refuse in the settings. Which efforts a model takes is
 * known only for the models in the AI SDK's catalogue; another model may
 * take any of Claude's efforts, and `check` tells whether it does.
 */
function checkSettings({ model, effort, location, longestAnswer }: ProviderSettings): string[] {
	const problems: string[] = [];
	const known =
		anthropicModelCapabilities(model)?.endpoints.messages.capabilities.reasoning.efforts;
	if (!efforts.includes(effort)) {
		problems.push(`Claude takes the efforts ${list(efforts)}, not "${effort}".`);
	} else if (known?.length === 0) {
		problems.push(`The model ${model} takes no effort, which is always set. Choose another model.`);
	} else if (known && !known.includes(effort)) {
		problems.push(`The model ${model} takes the efforts ${list([...known])}, not "${effort}".`);
	}
	const locationIsWrong = locationProblem(location);
	if (locationIsWrong) problems.push(locationIsWrong);
	if (longestAnswer > mostTokens) {
		problems.push(
			`The longest answer must be at most ${mostTokens.toLocaleString('en-GB')} tokens, the most that Claude gives.`
		);
	}
	return problems;
}

async function ask({ question, settings, apiKey, fetch, signal }: Attempt): Promise<Answer> {
	// The key and the address are always given, so that the AI SDK never
	// falls back on the environment variables of Anthropic's own tools.
	const anthropic = createAnthropic({ apiKey, baseURL: 'https://api.anthropic.com/v1', fetch });
	const { location } = settings;
	const options = {
		model: anthropic(settings.model),
		maxOutputTokens: settings.longestAnswer,
		// Offered, not forced: with no tool choice, the model decides whether to search.
		// The first version of the tool is the one every model takes, and it
		// searches directly, with no code execution in between.
		tools: settings.webSearch
			? {
					web_search: anthropic.tools.webSearch_20250305(
						location ? { userLocation: { type: 'approximate', country: location } } : {}
					)
				}
			: undefined,
		providerOptions: {
			anthropic: {
				effort: settings.effort as AnthropicLanguageModelOptions['effort']
			} satisfies AnthropicLanguageModelOptions
		},
		// pg-boss retries the call, not the AI SDK.
		maxRetries: 0,
		abortSignal: signal,
		include: { responseBody: true }
	};

	// A turn that Claude paused, as it may in the middle of searching, is
	// continued by sending it back as it came, with the same tools. The AI SDK
	// reports it as finished; only the raw reason tells.
	const messages: ModelMessage[] = [{ role: 'user', content: question }];
	let response = await generateText({ ...options, messages });
	const responses = [response];
	while (response.rawFinishReason === 'pause_turn' && responses.length <= mostContinuations) {
		messages.push(...response.responseMessages);
		response = await generateText({ ...options, messages });
		responses.push(response);
	}

	const bodies = responses.map((r) => r.finalStep.response.body as MessageBody);
	const usage = {
		inputTokens: sum(responses.map((r) => r.usage.inputTokens ?? 0)),
		outputTokens: sum(responses.map((r) => r.usage.outputTokens ?? 0)),
		searches: sum(bodies.map((b) => b.usage.server_tool_use?.web_search_requests ?? 0))
	};
	// An answer is never stored half-finished.
	if (response.rawFinishReason === 'pause_turn') {
		throw new UnfinishedAnswer(
			`Claude had not finished the answer after ${mostContinuations} continuations of its paused turn.`,
			usage
		);
	}
	return {
		text: responses.map((r) => r.text).join(''),
		sourceReferences: sourceReferencesIn(responses.flatMap((r) => r.content)),
		modelAskedFor: settings.model,
		modelThatAnswered: response.finalStep.response.modelId,
		finishReason: normalisedFinishReason(response.finishReason),
		rawFinishReason: response.rawFinishReason ?? null,
		usage,
		rawResponses: bodies
	};
}

/**
 * A rate limit is worth retrying, but the monthly spend limit, which comes as
 * one, lasts until the month is out.
 */
function worthRetrying(error: APICallError): boolean | undefined {
	const body = parsedError(error.responseBody);
	return body?.error?.details?.error_code === 'enforced_spend_limit_reached' ? false : undefined;
}

/** The body of an error from Anthropic's API, or undefined if it is not one. */
function parsedError(
	body: string | undefined
): { error?: { details?: { error_code?: string } } } | undefined {
	try {
		return body === undefined ? undefined : (JSON.parse(body) as ReturnType<typeof parsedError>);
	} catch {
		return undefined;
	}
}

/** How many times a paused turn is continued, at most. */
const mostContinuations = 5;

const sum = (numbers: number[]) => numbers.reduce((a, b) => a + b, 0);

/** The parts of the body of a response from Anthropic's Messages API that the adapter reads itself. */
interface MessageBody {
	usage: { server_tool_use?: { web_search_requests?: number } };
}
