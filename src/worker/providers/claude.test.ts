import { describe, expect, it } from 'vitest';
import { problemInWords } from '#lib/settings-errors.ts';
import { hanging, playback, recording } from '#test/playback.ts';
import type { ProviderSettings } from '../settings/settings.ts';
import { claude } from './claude.ts';

const signal = new AbortController().signal;

describe('Claude', () => {
	it('asks the question alone, with the settings, and gives the answer', async () => {
		const { question, settings, exchanges } = await recording('claude/answer-without-search');
		const fetch = playback(exchanges);

		const outcome = await claude({ apiKey: 'test-key', fetch }).ask(question, settings, { signal });

		expect(fetch.requests).toEqual([
			{
				method: 'POST',
				url: 'https://api.anthropic.com/v1/messages',
				body: {
					model: 'claude-sonnet-5-5',
					max_tokens: 16000,
					output_config: { effort: 'medium' },
					messages: [{ role: 'user', content: [{ type: 'text', text: question }] }]
				}
			}
		]);
		expect(outcome).toEqual({
			ok: true,
			answer: {
				text: "I can't access real-time news or today's date, so I can't say what's making headlines right now; for current stories, a news site like Reuters, AP, or BBC News is your best bet.",
				sourceReferences: [],
				modelAskedFor: 'claude-sonnet-5-5',
				modelThatAnswered: 'claude-sonnet-5-5',
				finishReason: 'stop',
				rawFinishReason: 'end_turn',
				usage: { inputTokens: 28, outputTokens: 57, searches: 0 },
				rawResponses: [exchanges[0].response.body]
			}
		});
	});

	it('gives the sources an answer cites as its source references, and counts the searches', async () => {
		const { question, settings, exchanges } = await recording('claude/answer-with-search');
		const fetch = playback(exchanges);

		const outcome = await claude({ apiKey: 'test-key', fetch }).ask(question, settings, { signal });

		expect(outcome).toEqual({
			ok: true,
			answer: {
				text: "Justices on the Supreme Court appeared divided over the Trump administration's policy of rapidly deporting people to third countries.",
				sourceReferences: [
					{ title: 'ABC News - Breaking News, Latest News and Videos', url: 'https://abcnews.com/' }
				],
				modelAskedFor: 'claude-sonnet-5-5',
				modelThatAnswered: 'claude-sonnet-5-5',
				finishReason: 'stop',
				rawFinishReason: 'end_turn',
				usage: { inputTokens: 12352, outputTokens: 164, searches: 1 },
				rawResponses: [exchanges[0].response.body]
			}
		});
	});

	it('gives an answer cut off at the longest answer allowed, with the reason it ended', async () => {
		const { question, settings, exchanges } = await recording('claude/cut-off');
		const fetch = playback(exchanges);

		const outcome = await claude({ apiKey: 'test-key', fetch }).ask(question, settings, { signal });

		expect(fetch.requests[0].body).toMatchObject({ max_tokens: 20 });
		expect(outcome).toMatchObject({
			ok: true,
			answer: {
				text: "I can't access real-time news or know today's date, so I can't tell",
				finishReason: 'length',
				rawFinishReason: 'max_tokens'
			}
		});
	});

	describe('a turn that Claude paused', () => {
		it('is continued by sending the paused response back, and the answer holds every response', async () => {
			const { question, settings, exchanges } = await recording('claude/paused-turn');
			const fetch = playback(exchanges);
			const [paused, continued] = exchanges.map((e) => e.response.body as { content: unknown[] });

			const outcome = await claude({ apiKey: 'test-key', fetch }).ask(question, settings, {
				signal
			});

			// The paused response ends with a search whose result opens the next one.
			expect(fetch.requests).toHaveLength(2);
			const [first, second] = fetch.requests.map((r) => r.body as Record<string, unknown>);
			expect(second).toEqual({
				...first,
				messages: [
					{ role: 'user', content: [{ type: 'text', text: question }] },
					{ role: 'assistant', content: expect.any(Array) as unknown[] }
				]
			});
			const sentBack = (second.messages as { content: unknown[] }[])[1].content;
			expect(sentBack).toHaveLength(paused.content.length);
			expect(sentBack.at(-1)).toMatchObject({
				type: 'server_tool_use',
				id: 'srvtoolu_01TB8BUc7wSryovSXyJDqHuN'
			});

			expect(outcome).toMatchObject({
				ok: true,
				answer: {
					modelAskedFor: 'claude-haiku-5-5',
					modelThatAnswered: 'claude-haiku-5-5',
					finishReason: 'stop',
					rawFinishReason: 'end_turn',
					usage: { inputTokens: 975607, outputTokens: 3860, searches: 15 },
					rawResponses: [paused, continued]
				}
			});
			if (!outcome.ok) return;
			expect(outcome.answer.text).toMatch(/^Tomorrow is Friday, December 11, 2026\. /);
			expect(outcome.answer.text).toMatch(
				/\n15\. \*\*Athens:\*\* Mostly sunny, with highs around 13–15°C \(Mainly sunny\)\.$/
			);
			expect(outcome.answer.sourceReferences).toHaveLength(15);
			expect(outcome.answer.sourceReferences[0]).toEqual({
				title:
					'London weather takes COLD turn as temperatures plunge to 1C after rain - Yahoo News UK',
				url: 'https://uk.news.yahoo.com/london-weather-takes-cold-turn-050000504.html'
			});
		});

		it('is continued at most five times, and then fails, worth retrying, with what it used', async () => {
			const { question, settings, exchanges } = await recording('claude/paused-turn');
			const pausing = Array.from({ length: 7 }, () => exchanges[0]);
			const fetch = playback(pausing);

			const outcome = await claude({ apiKey: 'test-key', fetch }).ask(question, settings, {
				signal
			});

			expect(fetch.requests).toHaveLength(6);
			expect(outcome).toEqual({
				ok: false,
				failure: {
					error: 'Claude had not finished the answer after 5 continuations of its paused turn.',
					own: { failure: 'unfinished', provider: 'Claude', continuations: 5 },
					retryable: true,
					usage: { inputTokens: 6 * 455071, outputTokens: 6 * 980, searches: 6 * 10 }
				}
			});
		});
	});

	it('offers the web search, not forced, acting from the country', async () => {
		const { question, settings, exchanges } = await recording('claude/answer-without-search');
		const fetch = playback(exchanges);
		const searching = { ...settings, webSearch: true, country: 'GB' };

		await claude({ apiKey: 'test-key', fetch }).ask(question, searching, { signal });

		expect(fetch.requests[0].body).toMatchObject({
			tools: [
				{
					type: 'web_search_20250305',
					name: 'web_search',
					user_location: { type: 'approximate', country: 'GB' }
				}
			],
			tool_choice: { type: 'auto' }
		});
	});

	it('offers the web search with no country when none is set', async () => {
		const { question, settings, exchanges } = await recording('claude/answer-without-search');
		const fetch = playback(exchanges);
		const searching = { ...settings, webSearch: true, country: null };

		await claude({ apiKey: 'test-key', fetch }).ask(question, searching, { signal });

		expect(fetch.requests[0].body).toMatchObject({
			tools: [{ type: 'web_search_20250305', name: 'web_search' }],
			tool_choice: { type: 'auto' }
		});
		expect(fetch.requests[0].body).not.toHaveProperty('tools.0.user_location');
	});

	describe('a failure', () => {
		/** Asks with the recording's settings, and gives the failure. */
		async function failureOf(name: string) {
			const { question, settings, exchanges } = await recording(`claude/${name}`);
			const outcome = await claude({ apiKey: 'test-key', fetch: playback(exchanges) }).ask(
				question,
				settings,
				{ signal }
			);
			if (outcome.ok) throw new Error('Expected a failure.');
			return outcome.failure;
		}

		it('names no account in its error', async () => {
			const failure = await failureOf('rate-limited');

			expect(failure.error).toMatch(
				/^HTTP 429: This request would exceed the rate limit for your organization \(<id>\) of 50 requests per minute\./
			);
		});

		it.each([
			['rate-limited', 'HTTP 429: This request would exceed the rate limit for your organization'],
			['overloaded', 'HTTP 529: Overloaded'],
			['server-error', 'HTTP 500: Internal server error']
		])('is worth retrying when %s', async (name, error) => {
			const failure = await failureOf(name);

			expect(failure.error).toMatch(new RegExp(`^${error}`));
			expect(failure.retryable).toBe(true);
		});

		it.each([
			['refused-key', 'HTTP 401: invalid x-api-key'],
			['unknown-model', 'HTTP 404: model: claude-nonexistent-1'],
			['invalid-request', 'HTTP 400: This model does not support the effort parameter.'],
			[
				'spend-limit-reached',
				'HTTP 429: You have reached your specified API usage limits. You will regain access on 2027-02-01 at 00:00 UTC.'
			]
		])('is not worth retrying when %s', async (name, error) => {
			const failure = await failureOf(name);

			expect(failure).toEqual({ error, retryable: false });
		});

		it('is worth retrying when the provider cannot be reached', async () => {
			const { question, settings } = await recording('claude/answer-without-search');
			const unreachable = () =>
				Promise.reject(
					new TypeError('fetch failed', {
						cause: Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' })
					})
				);

			const outcome = await claude({ apiKey: 'test-key', fetch: unreachable }).ask(
				question,
				settings,
				{ signal }
			);

			expect(outcome).toMatchObject({ ok: false, failure: { retryable: true } });
		});

		it('is worth retrying when the call is aborted, as by the worker stopping', async () => {
			const { question, settings } = await recording('claude/answer-without-search');
			const stopping = new AbortController();

			const asking = claude({ apiKey: 'test-key', fetch: hanging }).ask(question, settings, {
				signal: stopping.signal
			});
			stopping.abort();

			expect(await asking).toMatchObject({ ok: false, failure: { retryable: true } });
		});
	});

	describe('settings', () => {
		const settings: ProviderSettings = {
			provider: 'claude',
			switchedOn: true,
			model: 'claude-sonnet-5-5',
			effort: 'medium',
			webSearch: true,
			country: 'GB',
			longestAnswer: 16000
		};
		/** The rules the settings break, in English, as the import gives them. */
		const problems = (changed: Partial<ProviderSettings>) =>
			claude({ apiKey: undefined, fetch: playback([]) })
				.checkSettings({ ...settings, ...changed })
				.map((problem) => problemInWords(problem, 'en'));

		it('takes the efforts, countries and longest answers that Claude takes', () => {
			expect(problems({})).toEqual([]);
			expect(problems({ effort: 'max', country: 'SE', longestAnswer: 128000 })).toEqual([]);
			expect(problems({ country: null })).toEqual([]);
		});

		it('refuses an effort that Claude does not take', () => {
			expect(problems({ effort: 'minimal' })).toEqual([
				'Claude takes the efforts low, medium, high, xhigh and max, not "minimal".'
			]);
		});

		it('refuses an effort that the model does not take, where the model is known', () => {
			expect(problems({ model: 'claude-opus-4-6', effort: 'xhigh' })).toEqual([
				'The model claude-opus-4-6 takes the efforts low, medium, high and max, not "xhigh".'
			]);
		});

		it('refuses a model that takes no effort, where the model is known', () => {
			expect(problems({ model: 'claude-haiku-4-5' })).toEqual([
				'The model claude-haiku-4-5 takes no effort, which is always set. Choose another model.'
			]);
		});

		it('takes any of Claude’s efforts for a model it does not know', () => {
			expect(problems({ model: 'claude-future-9', effort: 'xhigh' })).toEqual([]);
		});

		it('refuses a code that is no country', () => {
			expect(problems({ country: 'EU' })).toEqual([
				'There is no country "EU". Give a two-letter country code of ISO 3166-1, such as "GB".'
			]);
			expect(problems({ country: 'UK' })).toHaveLength(1);
		});

		it('refuses a longest answer beyond what Claude gives', () => {
			expect(problems({ longestAnswer: 128001 })).toEqual([
				'The longest answer must be at most 128,000 tokens, the most that Claude gives.'
			]);
		});
	});

	it('fails without asking when its key is not set, as not worth retrying', async () => {
		const { question, settings } = await recording('claude/answer-without-search');
		const fetch = playback([]);

		const outcome = await claude({ apiKey: undefined, fetch }).ask(question, settings, { signal });

		expect(outcome).toEqual({
			ok: false,
			failure: {
				error:
					'No API key is set: enter one in Settings, or set the environment variable AI_VISIBILITY_CLAUDE_API_KEY.',
				own: { failure: 'no-key', variable: 'AI_VISIBILITY_CLAUDE_API_KEY' },
				retryable: false
			}
		});
		expect(fetch.requests).toEqual([]);
	});

	describe('check', () => {
		it('asks a short question about the news, and gives its exchanges with nothing about the account', async () => {
			const { settings, exchanges } = await recording('claude/answer-without-search');
			const { body } = exchanges[0].response;
			const fetch = playback([
				{
					...exchanges[0],
					response: {
						status: 200,
						headers: {
							'content-type': 'application/json',
							'anthropic-organization-id': '00000000-0000-4000-8000-000000000000',
							'request-id': 'req_01',
							'set-cookie': '_cfuvid=abc; path=/',
							'retry-after': '10'
						},
						body
					}
				}
			]);

			const checked = await claude({ apiKey: 'test-key', fetch }).check(settings, { signal });

			expect(checked.question).toBe(
				"What is one of today's main news stories? Answer in one sentence."
			);
			expect(checked.outcome).toMatchObject({ ok: true, answer: { rawResponses: [body] } });
			expect(checked.exchanges).toEqual([
				{
					request: {
						method: 'POST',
						url: 'https://api.anthropic.com/v1/messages',
						body: {
							model: 'claude-sonnet-5-5',
							max_tokens: 16000,
							output_config: { effort: 'medium' },
							messages: [{ role: 'user', content: [{ type: 'text', text: checked.question }] }]
						}
					},
					response: {
						status: 200,
						headers: { 'content-type': 'application/json', 'retry-after': '10' },
						body
					}
				}
			]);
		});

		it('leaves the key out of the exchanges, wherever it turns up', async () => {
			const { settings } = await recording('claude/answer-without-search');
			const fetch = playback([
				{
					request: { method: 'POST', url: 'https://api.anthropic.com/v1/messages', body: null },
					response: {
						status: 401,
						headers: { 'content-type': 'application/json' },
						body: {
							type: 'error',
							error: { type: 'authentication_error', message: 'The key sk-test-key is not valid.' }
						}
					}
				}
			]);

			const checked = await claude({ apiKey: 'sk-test-key', fetch }).check(settings, { signal });

			expect(JSON.stringify(checked)).not.toContain('sk-test-key');
			expect(checked.exchanges[0].response.body).toEqual({
				type: 'error',
				error: { type: 'authentication_error', message: 'The key <API key> is not valid.' }
			});
		});
	});
});
