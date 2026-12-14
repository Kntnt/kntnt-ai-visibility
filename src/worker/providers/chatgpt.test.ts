import { describe, expect, it } from 'vitest';
import { problemInWords } from '#lib/settings-errors.ts';
import { playback, recording } from '#test/playback.ts';
import type { ProviderSettings } from '../settings/settings.ts';
import { chatgpt } from './chatgpt.ts';

const signal = new AbortController().signal;

describe('ChatGPT', () => {
	it('asks the question alone, with the settings, and gives the answer', async () => {
		const { question, settings, exchanges } = await recording('chatgpt/answer-without-search');
		const fetch = playback(exchanges);

		const outcome = await chatgpt({ apiKey: 'test-key', fetch }).ask(question, settings, {
			signal
		});

		expect(fetch.requests).toEqual([
			{
				method: 'POST',
				url: 'https://api.openai.com/v1/responses',
				body: {
					model: 'gpt-6.2-astra',
					input: [{ role: 'user', content: [{ type: 'input_text', text: question }] }],
					max_output_tokens: 16000,
					store: false,
					include: ['reasoning.encrypted_content'],
					reasoning: { effort: 'low' }
				}
			}
		]);
		expect(outcome).toEqual({
			ok: true,
			answer: {
				text: 'I don’t have live news access, so I can’t reliably identify one of today’s top stories.',
				sourceReferences: [],
				modelAskedFor: 'gpt-6.2-astra',
				modelThatAnswered: 'gpt-6.2-astra',
				finishReason: 'stop',
				rawFinishReason: 'completed',
				usage: { inputTokens: 20, outputTokens: 25, searches: 0 },
				rawResponses: [exchanges[0].response.body]
			}
		});
	});

	it('gives the sources an answer cites as its source references, and counts the searches', async () => {
		const { question, settings, exchanges } = await recording('chatgpt/answer-with-search');
		const fetch = playback(exchanges);

		const outcome = await chatgpt({ apiKey: 'test-key', fetch }).ask(question, settings, {
			signal
		});

		expect(outcome).toEqual({
			ok: true,
			answer: {
				text: 'South African judge Navi Pillay accepted the Nobel Peace Prize in Oslo today and condemned US and Russian efforts to undermine the International Criminal Court. ([apnews.com](https://apnews.com/article/59f410161da668de7e5a9c2bc3ce6204?utm_source=openai))',
				sourceReferences: [
					{
						title:
							'Nobel Peace Prize winner Pillay condemns US and Russian attacks on the International Criminal Court',
						url: 'https://apnews.com/article/59f410161da668de7e5a9c2bc3ce6204?utm_source=openai'
					}
				],
				modelAskedFor: 'gpt-6.2-astra',
				modelThatAnswered: 'gpt-6.2-astra',
				finishReason: 'stop',
				rawFinishReason: 'completed',
				usage: { inputTokens: 8678, outputTokens: 97, searches: 1 },
				rawResponses: [exchanges[0].response.body]
			}
		});
	});

	it('counts the searches it made when the response does not count them', async () => {
		const { question, settings, exchanges } = await recording('chatgpt/answer-with-search');
		const uncounted = { ...(exchanges[0].response.body as Record<string, unknown>) };
		delete uncounted.tool_usage;
		const fetch = playback([
			{ ...exchanges[0], response: { ...exchanges[0].response, body: uncounted } }
		]);

		const outcome = await chatgpt({ apiKey: 'test-key', fetch }).ask(question, settings, {
			signal
		});

		expect(outcome).toMatchObject({ ok: true, answer: { usage: { searches: 1 } } });
	});

	it('gives an answer cut off at the longest answer allowed, with the reason it ended', async () => {
		const { question, settings, exchanges } = await recording('chatgpt/cut-off');
		const fetch = playback(exchanges);

		const outcome = await chatgpt({ apiKey: 'test-key', fetch }).ask(question, settings, {
			signal
		});

		expect(fetch.requests[0].body).toMatchObject({
			max_output_tokens: 20,
			reasoning: { effort: 'none' }
		});
		expect(outcome).toMatchObject({
			ok: true,
			answer: {
				text: 'I can’t access live news, so I can’t reliably identify one of today’s',
				modelThatAnswered: 'gpt-6-luna',
				finishReason: 'length',
				rawFinishReason: 'max_output_tokens'
			}
		});
	});

	it('gives a refusal as an answer, with the reason it ended', async () => {
		const { question, settings, exchanges } = await recording('chatgpt/refusal');
		const fetch = playback(exchanges);

		const outcome = await chatgpt({ apiKey: 'test-key', fetch }).ask(question, settings, {
			signal
		});

		expect(outcome).toMatchObject({
			ok: true,
			answer: {
				text: "I'm sorry, but I can't help with that.",
				finishReason: 'content-filter',
				rawFinishReason: 'completed'
			}
		});
	});

	it('offers the web search, not forced, acting from the country', async () => {
		const { question, settings, exchanges } = await recording('chatgpt/answer-with-search');
		const fetch = playback(exchanges);

		await chatgpt({ apiKey: 'test-key', fetch }).ask(question, settings, { signal });

		expect(fetch.requests[0].body).toMatchObject({
			include: expect.arrayContaining(['web_search_call.action.sources']) as string[],
			reasoning: { effort: 'medium' },
			tools: [{ type: 'web_search', user_location: { type: 'approximate', country: 'GB' } }],
			tool_choice: 'auto'
		});
	});

	it('offers the web search with no country when none is set', async () => {
		const { question, settings, exchanges } = await recording('chatgpt/answer-with-search');
		const fetch = playback(exchanges);

		await chatgpt({ apiKey: 'test-key', fetch }).ask(
			question,
			{ ...settings, country: null },
			{ signal }
		);

		expect(fetch.requests[0].body).toMatchObject({
			tools: [{ type: 'web_search' }],
			tool_choice: 'auto'
		});
		expect(fetch.requests[0].body).not.toHaveProperty('tools.0.user_location');
	});

	it('sets the effort even for a model that the AI SDK does not know', async () => {
		const { question, settings, exchanges } = await recording('chatgpt/answer-without-search');
		const fetch = playback(exchanges);

		await chatgpt({ apiKey: 'test-key', fetch }).ask(
			question,
			{ ...settings, model: 'chat-latest', effort: 'high' },
			{ signal }
		);

		expect(fetch.requests[0].body).toMatchObject({
			model: 'chat-latest',
			reasoning: { effort: 'high' }
		});
	});

	describe('a failure', () => {
		/** Asks with the recording's settings, and gives the failure. */
		async function failureOf(name: string) {
			const { question, settings, exchanges } = await recording(`chatgpt/${name}`);
			const outcome = await chatgpt({ apiKey: 'test-key', fetch: playback(exchanges) }).ask(
				question,
				settings,
				{ signal }
			);
			if (outcome.ok) throw new Error('Expected a failure.');
			return outcome.failure;
		}

		it('names no account in its error', async () => {
			const failure = await failureOf('rate-limited');

			expect(failure.error).toBe(
				'HTTP 429: Rate limit reached for gpt-6.2-astra in organization <id> on tokens per min (TPM): Limit 30000, Used 25210, Requested 8678. Please try again in 7.776s. Visit https://platform.openai.com/account/rate-limits to learn more.'
			);
		});

		it.each([
			['rate-limited', 'HTTP 429: Rate limit reached for gpt-6.2-astra'],
			['server-error', 'HTTP 500: The server had an error while processing your request.'],
			[
				'failed-response',
				'HTTP 200: The response failed with server_error: An error occurred while processing your request.'
			]
		])('is worth retrying when %s', async (name, error) => {
			const failure = await failureOf(name);

			expect(failure.error).toMatch(new RegExp(`^${error}`));
			expect(failure.retryable).toBe(true);
		});

		it.each([
			[
				'refused-key',
				'HTTP 401: Incorrect API key provided: sk-proj-*********************0000. You can find your API key at https://platform.openai.com/account/api-keys.'
			],
			[
				'unknown-model',
				'HTTP 404: The model `gpt-nonexistent-1` does not exist or you do not have access to it.'
			],
			[
				'invalid-request',
				"HTTP 400: The following tools cannot be used with reasoning.effort 'minimal': web_search."
			],
			[
				'quota-exceeded',
				'HTTP 429: You exceeded your current quota, please check your plan and billing details. For more information on this error, read the docs: https://platform.openai.com/docs/guides/error-codes/api-errors.'
			]
		])('is not worth retrying when %s', async (name, error) => {
			const failure = await failureOf(name);

			expect(failure).toEqual({ error, retryable: false });
		});

		it('is not worth retrying when a response failed for a reason that a later attempt cannot mend', async () => {
			const { question, settings, exchanges } = await recording('chatgpt/failed-response');
			const { response } = exchanges[0];
			const body = response.body as { error: { code: string; message: string } };
			const invalid = {
				...body,
				error: { code: 'invalid_prompt', message: 'Invalid prompt: the prompt was flagged.' }
			};
			const fetch = playback([{ ...exchanges[0], response: { ...response, body: invalid } }]);

			const outcome = await chatgpt({ apiKey: 'test-key', fetch }).ask(question, settings, {
				signal
			});

			expect(outcome).toEqual({
				ok: false,
				failure: {
					error:
						'HTTP 200: The response failed with invalid_prompt: Invalid prompt: the prompt was flagged.',
					retryable: false
				}
			});
		});
	});

	describe('settings', () => {
		const settings: ProviderSettings = {
			provider: 'chatgpt',
			switchedOn: true,
			model: 'gpt-6.2-astra',
			effort: 'medium',
			webSearch: true,
			country: 'GB',
			longestAnswer: 16000
		};
		/** The rules the settings break, in English, as the import gives them. */
		const problems = (changed: Partial<ProviderSettings>) =>
			chatgpt({ apiKey: undefined, fetch: playback([]) })
				.checkSettings({ ...settings, ...changed })
				.map((problem) => problemInWords(problem, 'en'));

		it('takes the efforts, countries and longest answers that ChatGPT takes', () => {
			expect(problems({})).toEqual([]);
			expect(problems({ effort: 'max', country: 'SE', longestAnswer: 16 })).toEqual([]);
			expect(problems({ model: 'gpt-6-luna', effort: 'none', country: null })).toEqual([]);
			expect(problems({ model: 'gpt-5-mini', effort: 'minimal', webSearch: false })).toEqual([]);
		});

		it('refuses an effort that ChatGPT does not take', () => {
			expect(problems({ effort: 'extreme' })).toEqual([
				'ChatGPT takes the efforts none, minimal, low, medium, high, xhigh and max, not "extreme".'
			]);
		});

		it('refuses an effort that the model does not take, where the model is known', () => {
			expect(problems({ effort: 'none' })).toEqual([
				'The model gpt-6.2-astra takes the efforts low, medium, high, xhigh and max, not "none".'
			]);
		});

		it('refuses a model that takes no effort, where the model is known', () => {
			expect(problems({ model: 'gpt-4.1' })).toEqual([
				'The model gpt-4.1 takes no effort, which is always set. Choose another model.'
			]);
		});

		it('takes any of ChatGPT’s efforts for a model it does not know', () => {
			expect(problems({ model: 'gpt-future-9', effort: 'xhigh' })).toEqual([]);
		});

		it('refuses the web search with the effort minimal, which ChatGPT does not search with', () => {
			expect(problems({ model: 'gpt-5-mini', effort: 'minimal' })).toEqual([
				'ChatGPT does not search the web with the effort "minimal". Choose another effort, or switch web search off.'
			]);
		});

		it('refuses a code that is no country', () => {
			expect(problems({ country: 'EU' })).toEqual([
				'There is no country "EU". Give a two-letter country code of ISO 3166-1, such as "GB".'
			]);
		});

		it('refuses a longest answer below what ChatGPT takes', () => {
			expect(problems({ longestAnswer: 15 })).toEqual([
				'The longest answer must be at least 16 tokens, the least that ChatGPT takes.'
			]);
		});
	});

	it('checks with a short question, and gives its exchanges with nothing about the account', async () => {
		const { settings, exchanges } = await recording('chatgpt/answer-without-search');
		const { body } = exchanges[0].response;
		const fetch = playback([
			{
				...exchanges[0],
				response: {
					status: 200,
					headers: {
						'content-type': 'application/json',
						'openai-organization': 'example-org-ab12cd',
						'openai-project': 'proj_AbCdEfGhIjKlMnOpQrStUvWx',
						'x-request-id': 'req_0123456789abcdef',
						'set-cookie': '__cf_bm=abc; path=/'
					},
					body
				}
			}
		]);

		const checked = await chatgpt({ apiKey: 'test-key', fetch }).check(settings, { signal });

		expect(checked.question).toBe(
			"What is one of today's main news stories? Answer in one sentence."
		);
		expect(checked.outcome).toMatchObject({ ok: true, answer: { rawResponses: [body] } });
		expect(checked.exchanges).toEqual([
			{
				request: exchanges[0].request,
				response: { status: 200, headers: { 'content-type': 'application/json' }, body }
			}
		]);
	});

	it('fails without asking when its key is not set, as not worth retrying', async () => {
		const { question, settings } = await recording('chatgpt/answer-without-search');
		const fetch = playback([]);

		const outcome = await chatgpt({ apiKey: undefined, fetch }).ask(question, settings, {
			signal
		});

		expect(outcome).toEqual({
			ok: false,
			failure: {
				error:
					'No API key is set: enter one in Settings, or set the environment variable AI_VISIBILITY_CHATGPT_API_KEY.',
				own: { failure: 'no-key', variable: 'AI_VISIBILITY_CHATGPT_API_KEY' },
				retryable: false
			}
		});
		expect(fetch.requests).toEqual([]);
	});
});
