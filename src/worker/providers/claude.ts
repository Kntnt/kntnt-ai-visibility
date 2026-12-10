// Claude, through the AI SDK and Anthropic's provider for it.
import { createAnthropic, type AnthropicLanguageModelOptions } from '@ai-sdk/anthropic';
import {
	generateText,
	type APICallError,
	type ContentPart,
	type ModelMessage,
	type ToolSet
} from 'ai';
import type { Answer, FinishReason, Provider, SourceReference } from '../providers.ts';
import { adapter, type AdapterOptions, type Call } from './http.ts';

/** The environment variable that holds the API key for Claude. */
export const claudeKeyVariable = 'AI_VISIBILITY_CLAUDE_API_KEY';

/** Asks Claude. */
export function claude(options: AdapterOptions): Provider {
	return adapter(
		{
			keyVariable: claudeKeyVariable,
			concurrency: 2,
			checkSettings: () => [],
			ask,
			worthRetrying
		},
		options
	);
}

async function ask({ question, settings, apiKey, fetch, signal }: Call): Promise<Answer> {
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
	const responses = [await generateText({ ...options, messages })];
	while (
		responses.at(-1)?.rawFinishReason === 'pause_turn' &&
		responses.length <= maxContinuations
	) {
		messages.push(...responses.at(-1)!.responseMessages);
		responses.push(await generateText({ ...options, messages }));
	}

	const last = responses.at(-1)!;
	const bodies = responses.map((r) => r.finalStep.response.body as MessageBody);
	const stillPaused = last.rawFinishReason === 'pause_turn';
	return {
		text: responses.map((r) => r.text).join(''),
		sourceReferences: citedSources(responses.flatMap((r) => r.content)),
		modelAskedFor: settings.model,
		modelThatAnswered: last.response.modelId,
		finishReason: stillPaused ? 'other' : normalised(last.finishReason),
		rawFinishReason: last.rawFinishReason ?? null,
		usage: {
			inputTokens: sum(responses.map((r) => r.usage.inputTokens ?? 0)),
			outputTokens: sum(responses.map((r) => r.usage.outputTokens ?? 0)),
			searches: sum(bodies.map((b) => b.usage.server_tool_use?.web_search_requests ?? 0))
		},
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
const maxContinuations = 5;

const sum = (numbers: number[]) => numbers.reduce((a, b) => a + b, 0);

/** The parts of the body of a response from Anthropic's Messages API that the adapter reads itself. */
interface MessageBody {
	usage: { server_tool_use?: { web_search_requests?: number } };
}

/**
 * The sources the answer's text cites, in the order it first cites them,
 * each once. The search results it read but did not cite are left out; they
 * are in the raw responses.
 */
function citedSources(content: ContentPart<ToolSet>[]): SourceReference[] {
	const sources = new Map<string, SourceReference>();
	for (const part of content) {
		if (part.type !== 'text') continue;
		for (const { source } of part.citations ?? []) {
			if (source.sourceType !== 'url' || sources.has(source.url)) continue;
			sources.set(source.url, { title: source.title ?? null, url: source.url });
		}
	}
	return [...sources.values()];
}

function normalised(reason: string): FinishReason {
	return reason === 'stop' || reason === 'length' || reason === 'content-filter' ? reason : 'other';
}
