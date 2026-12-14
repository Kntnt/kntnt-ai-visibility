import { describe, expect, it } from 'vitest';
import { problemInWords } from '#lib/settings-errors.ts';
import { hanging, playback, recording } from '#test/playback.ts';
import type { ProviderSettings } from '../settings/settings.ts';
import { gemini } from './gemini.ts';
import { urlOf, type Fetch } from './http.ts';

const signal = new AbortController().signal;

/** The redirects that the answer in `gemini/answer-with-search` cites. */
const googleNews =
	'https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQG30mT_zJBYDtT-_Ket6feEIvOFNEnrsNvb6L9ysh0LzyYibvZCH9uZr2pk-7qDdTjXWgwhutcviCUf55nO-g0oe6JFkwL2b53F_96JNOM=';
const cbsNews =
	'https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQH7K6f2HplnH03BaFnjqJjwtnJj7sCSZzYVv-hrx9gc5LHnIXD-q_4RFquoxSlRm2zyRJczzhcupNI_jws_DRW6ISSHcCIB5I1tPvaF6vLIKVwrCMo=';

describe('Gemini', () => {
	it('asks the question alone, with the settings and no search tool when web search is off, and gives the answer', async () => {
		const { question, settings, exchanges } = await recording('gemini/answer-without-search');
		const fetch = playback(exchanges);

		const outcome = await gemini({ apiKey: 'test-key', fetch }).ask(question, settings, { signal });

		expect(fetch.requests).toEqual([
			{
				method: 'POST',
				url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
				body: {
					generationConfig: { maxOutputTokens: 16000, thinkingConfig: { thinkingLevel: 'medium' } },
					contents: [{ role: 'user', parts: [{ text: question }] }]
				}
			}
		]);
		expect(outcome).toEqual({
			ok: true,
			answer: {
				text: "I cannot provide today's news stories because I do not have access to real-time information or live internet updates.",
				sourceReferences: [],
				modelAskedFor: 'gemini-3.8-flash',
				modelThatAnswered: 'gemini-3.8-flash',
				finishReason: 'stop',
				rawFinishReason: 'STOP',
				usage: { inputTokens: 17, outputTokens: 344, searches: 0 },
				rawResponses: [exchanges[0].response.body]
			}
		});
	});

	it('offers Google Search, not forced, and gives the sources the answer cites, as Google’s redirects', async () => {
		const { question, settings, exchanges } = await recording('gemini/answer-with-search');
		const fetch = playback(exchanges);

		const outcome = await gemini({ apiKey: 'test-key', fetch }).ask(question, settings, { signal });

		expect(fetch.requests[0].body).toEqual({
			generationConfig: { maxOutputTokens: 16000, thinkingConfig: { thinkingLevel: 'medium' } },
			contents: [{ role: 'user', parts: [{ text: question }] }],
			tools: [{ googleSearch: {} }]
		});
		expect(outcome).toEqual({
			ok: true,
			answer: {
				text: 'In international politics, Israeli Prime Minister Benjamin Netanyahu faces a pivotal vote that could see his government replaced by a new coalition led by centrist politician Gadi Eisenkot.',
				sourceReferences: [
					{
						title: 'google.com',
						url: googleNews,
						redirect: { followed: true, finalUrl: 'https://news.google.com/' }
					},
					{
						title: 'cbsnews.com',
						url: cbsNews,
						redirect: { followed: true, finalUrl: 'https://www.cbsnews.com/world/' }
					}
				],
				modelAskedFor: 'gemini-3.8-flash',
				modelThatAnswered: 'gemini-3.8-flash',
				finishReason: 'stop',
				rawFinishReason: 'STOP',
				usage: { inputTokens: 200, outputTokens: 492, searches: 1 },
				rawResponses: [exchanges[0].response.body]
			}
		});
	});

	it('follows each of Google’s redirects at the call, and gives where it led beside it', async () => {
		const { question, settings, exchanges } = await recording('gemini/answer-with-search');
		const fetch = playback(exchanges);

		const outcome = await gemini({ apiKey: 'test-key', fetch }).ask(question, settings, { signal });

		expect(fetch.requests.slice(1)).toEqual([
			{ method: 'GET', url: googleNews, body: null },
			{ method: 'GET', url: cbsNews, body: null }
		]);
		expect(outcome).toMatchObject({
			ok: true,
			answer: {
				sourceReferences: [
					{
						title: 'google.com',
						url: googleNews,
						redirect: { followed: true, finalUrl: 'https://news.google.com/' }
					},
					{
						title: 'cbsnews.com',
						url: cbsNews,
						redirect: { followed: true, finalUrl: 'https://www.cbsnews.com/world/' }
					}
				],
				rawResponses: [exchanges[0].response.body]
			}
		});
	});

	it('keeps a redirect that no longer works as it is, marked as not followed, and still gives the answer', async () => {
		const { question, settings, exchanges } = await recording('gemini/redirect-expired');

		const outcome = await gemini({ apiKey: 'test-key', fetch: playback(exchanges) }).ask(
			question,
			settings,
			{ signal }
		);

		expect(outcome).toMatchObject({
			ok: true,
			answer: {
				sourceReferences: [
					{ title: 'google.com', url: googleNews, redirect: { followed: false } },
					{
						title: 'cbsnews.com',
						url: cbsNews,
						redirect: { followed: true, finalUrl: 'https://www.cbsnews.com/world/' }
					}
				]
			}
		});
	});

	it('gives up a redirect that takes too long, after a time limit of its own, and still gives the answer', async () => {
		const { question, settings, exchanges } = await recording('gemini/answer-with-search');
		const answering = playback(exchanges.filter((e) => e.request.url !== googleNews));
		const fetch: Fetch = (input, init) =>
			urlOf(input) === googleNews ? hanging(input, init) : answering(input, init);

		const outcome = await gemini({ apiKey: 'test-key', fetch, redirectTimeLimit: 50 }).ask(
			question,
			settings,
			{ signal }
		);

		expect(outcome).toMatchObject({
			ok: true,
			answer: {
				sourceReferences: [
					{ title: 'google.com', url: googleNews, redirect: { followed: false } },
					{
						title: 'cbsnews.com',
						url: cbsNews,
						redirect: { followed: true, finalUrl: 'https://www.cbsnews.com/world/' }
					}
				]
			}
		});
	});

	it('gives up a redirect that leads back to itself through another of Google’s, and still gives the answer', async () => {
		const { question, settings, exchanges } = await recording('gemini/redirect-loop');
		const fetch = playback(exchanges);

		const outcome = await gemini({ apiKey: 'test-key', fetch }).ask(question, settings, { signal });

		expect(fetch.requests.slice(1).map((r) => r.url)).toEqual([
			googleNews,
			cbsNews,
			'https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQbuiltLoop'
		]);
		expect(outcome).toMatchObject({
			ok: true,
			answer: {
				sourceReferences: [
					{ title: 'google.com', url: googleNews, redirect: { followed: false } },
					{
						title: 'cbsnews.com',
						url: cbsNews,
						redirect: { followed: true, finalUrl: 'https://www.cbsnews.com/world/' }
					}
				]
			}
		});
	});

	it('follows only Google’s own redirects, and gives any other address as it is', async () => {
		const { question, settings, exchanges } = await recording('gemini/answer-with-search');
		const [answer, , toCbsNews] = structuredClone(exchanges);
		const body = answer.response.body as {
			candidates: { groundingMetadata: { groundingChunks: { web: { uri: string } }[] } }[];
		};
		body.candidates[0].groundingMetadata.groundingChunks[0].web.uri = 'https://news.example/today';
		const fetch = playback([answer, toCbsNews]);

		const outcome = await gemini({ apiKey: 'test-key', fetch }).ask(question, settings, { signal });

		expect(fetch.requests.slice(1).map((r) => r.url)).toEqual([cbsNews]);
		if (!outcome.ok) throw new Error('Expected an answer.');
		expect(outcome.answer.sourceReferences).toEqual([
			{ title: 'google.com', url: 'https://news.example/today' },
			{
				title: 'cbsnews.com',
				url: cbsNews,
				redirect: { followed: true, finalUrl: 'https://www.cbsnews.com/world/' }
			}
		]);
	});

	it('gives the sources in the order the answer first cites them, each once, and leaves out those it does not cite', async () => {
		const { question, settings, exchanges } = await recording('gemini/answer-with-search');
		const response = structuredClone(exchanges[0].response);
		const body = response.body as { candidates: { groundingMetadata: unknown }[] };
		const chunk = (site: string) => ({
			web: {
				uri: `https://vertexaisearch.cloud.google.com/grounding-api-redirect/${site}`,
				title: site
			}
		});
		body.candidates[0].groundingMetadata = {
			groundingChunks: [chunk('a.example'), chunk('b.example'), chunk('c.example')],
			groundingSupports: [
				{ segment: { endIndex: 10, text: 'First part' }, groundingChunkIndices: [2] },
				{
					segment: { startIndex: 11, endIndex: 22, text: 'second part' },
					groundingChunkIndices: [0, 2]
				}
			],
			webSearchQueries: ['first search', 'second search']
		};
		const fetch = playback([{ ...exchanges[0], response }]);

		const outcome = await gemini({ apiKey: 'test-key', fetch }).ask(question, settings, { signal });

		expect(outcome).toMatchObject({
			ok: true,
			answer: {
				sourceReferences: [
					{
						title: 'c.example',
						url: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/c.example'
					},
					{
						title: 'a.example',
						url: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/a.example'
					}
				],
				usage: { searches: 2 }
			}
		});
	});

	it('keeps every response of an answer that Gemini continued over several requests', async () => {
		const { question, settings, exchanges } = await recording('gemini/long-answer');
		const fetch = playback(exchanges);
		const [first, second] = exchanges.map((e) => e.response.body);

		const outcome = await gemini({ apiKey: 'test-key', fetch }).ask(question, settings, { signal });

		expect(fetch.requests.filter((r) => r.method === 'POST').map((r) => r.body)).toEqual([
			exchanges[0].request.body,
			{ ...(exchanges[0].request.body as object), continuationToken: 'built-continuation-token' }
		]);
		expect(outcome).toEqual({
			ok: true,
			answer: {
				text:
					'Chapter 1. Before Gutenberg, books in Europe were copied by hand. ' +
					"Chapter 2. Gutenberg's press spread across Europe within fifty years.",
				sourceReferences: [
					{
						title: 'a.example',
						url: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQbuiltA',
						redirect: { followed: true, finalUrl: 'https://a.example/printing' }
					},
					{
						title: 'b.example',
						url: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQbuiltB',
						redirect: { followed: true, finalUrl: 'https://b.example/gutenberg' }
					}
				],
				modelAskedFor: 'gemini-4-argon',
				modelThatAnswered: 'gemini-4-argon',
				finishReason: 'stop',
				rawFinishReason: 'STOP',
				usage: { inputTokens: 120 + 32888, outputTokens: 2768 + 30000 + 1500 + 4000, searches: 3 },
				rawResponses: [first, second]
			}
		});
	});

	it.each([
		['an answer Gemini blocked', 'blocked-answer', 'SAFETY'],
		['a question Gemini blocked before answering', 'blocked-question', 'PROHIBITED_CONTENT']
	])('gives %s as a refusal with no text, and the reason', async (_, name, reason) => {
		const { question, settings, exchanges } = await recording(`gemini/${name}`);

		const outcome = await gemini({ apiKey: 'test-key', fetch: playback(exchanges) }).ask(
			question,
			settings,
			{ signal }
		);

		expect(outcome).toEqual({
			ok: true,
			answer: {
				text: '',
				sourceReferences: [],
				modelAskedFor: 'gemini-3.8-flash',
				modelThatAnswered: 'gemini-3.8-flash',
				finishReason: 'content-filter',
				rawFinishReason: reason,
				usage: { inputTokens: 17, outputTokens: 0, searches: 0 },
				rawResponses: [exchanges[0].response.body]
			}
		});
	});

	describe('a failure', () => {
		/** Asks with the recording's settings, and gives the failure. */
		async function failureOf(name: string) {
			const { question, settings, exchanges } = await recording(`gemini/${name}`);
			const outcome = await gemini({ apiKey: 'test-key', fetch: playback(exchanges) }).ask(
				question,
				settings,
				{ signal }
			);
			if (outcome.ok) throw new Error('Expected a failure.');
			return outcome.failure;
		}

		it('names no project in its error', async () => {
			const failure = await failureOf('permission-denied');

			expect(failure.error).toMatch(
				/^HTTP 403: Generative Language API has not been used in project <id> before or it is disabled\. /
			);
			expect(failure.error).toContain('overview?project=<id> then retry.');
			expect(failure.error).not.toMatch(/\d{6,}/);
		});

		it('is given in one line', async () => {
			const failure = await failureOf('rate-limited');

			expect(failure.error).toBe(
				'HTTP 429: You exceeded your current quota, please check your plan and billing details. ' +
					'For more information on this error, head to: https://ai.google.dev/gemini-api/docs/rate-limits. ' +
					'To monitor your current usage, head to: https://ai.dev/rate-limit. ' +
					'* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_paid_tier_input_token_count, limit: 1000000, model: gemini-3.8-flash ' +
					'Please retry in 21.5s.'
			);
		});

		it.each([
			['rate-limited', 'HTTP 429: You exceeded your current quota'],
			['overloaded', 'HTTP 503: The model is overloaded. Please try again later.'],
			['server-error', 'HTTP 500: An internal error has occurred.']
		])('is worth retrying when %s', async (name, error) => {
			const failure = await failureOf(name);

			expect(failure.error.startsWith(error)).toBe(true);
			expect(failure.retryable).toBe(true);
		});

		it.each([
			['refused-key', 'HTTP 400: API key not valid. Please pass a valid API key.'],
			[
				'unknown-model',
				'HTTP 404: models/gemini-nonexistent-1 is not found for API version v1beta, or is not supported for generateContent. Call ModelService.ListModels to see the list of available models and their supported methods.'
			],
			[
				'invalid-request',
				'HTTP 400: Thinking level XHIGH is not supported for this model. Please retry with other thinking level.'
			],
			[
				'credits-depleted',
				'HTTP 429: Your prepayment credits are depleted. Please go to AI Studio at https://ai.studio/projects to manage your project and billing. Learn more at https://ai.google.dev/gemini-api/docs/billing#prepay.'
			]
		])('is not worth retrying when %s', async (name, error) => {
			const failure = await failureOf(name);

			expect(failure).toEqual({ error, retryable: false });
		});

		it('is not worth retrying when the key’s project may not use the API', async () => {
			const failure = await failureOf('permission-denied');

			expect(failure.retryable).toBe(false);
		});

		it('is worth retrying when the call is aborted, as by the worker stopping', async () => {
			const { question, settings } = await recording('gemini/answer-without-search');
			const stopping = new AbortController();

			const asking = gemini({ apiKey: 'test-key', fetch: hanging }).ask(question, settings, {
				signal: stopping.signal
			});
			stopping.abort();

			expect(await asking).toMatchObject({ ok: false, failure: { retryable: true } });
		});
	});

	describe('settings', () => {
		const settings: ProviderSettings = {
			provider: 'gemini',
			switchedOn: true,
			model: 'gemini-3.8-flash',
			effort: 'medium',
			webSearch: true,
			country: null,
			longestAnswer: 16000
		};
		/** The rules the settings break, in English, as the import gives them. */
		const problems = (changed: Partial<ProviderSettings>) =>
			gemini({ apiKey: undefined, fetch: playback([]) })
				.checkSettings({ ...settings, ...changed })
				.map((problem) => problemInWords(problem, 'en'));

		it('takes the efforts that Gemini takes, with no country', () => {
			expect(problems({})).toEqual([]);
			expect(problems({ effort: 'high', webSearch: false })).toEqual([]);
			expect(problems({ model: 'gemini-3.5-flash', effort: 'minimal' })).toEqual([]);
			expect(problems({ model: 'gemini-4-hydrogen', effort: 'xhigh' })).toEqual([]);
		});

		it('refuses any country, since Gemini takes none', () => {
			expect(problems({ country: 'GB' })).toEqual([
				'Gemini takes no country, since its web search cannot be told one. Leave the country out.'
			]);
		});

		it('refuses an effort that Gemini does not take', () => {
			expect(problems({ effort: 'max' })).toEqual([
				'Gemini takes the efforts minimal, low, medium, high and xhigh, not "max".'
			]);
		});

		it('refuses an effort that the model does not take, where the model is known', () => {
			expect(problems({ effort: 'minimal' })).toEqual([
				'The model gemini-3.8-flash takes the efforts low, medium and high, not "minimal".'
			]);
		});

		it('refuses a model that takes no effort, where the model is known', () => {
			expect(problems({ model: 'gemini-2.5-flash-lite' })).toEqual([
				'The model gemini-2.5-flash-lite takes no effort, which is always set. Choose another model.'
			]);
		});

		it('takes any of Gemini’s efforts for a model it does not know', () => {
			expect(problems({ model: 'gemini-future-9', effort: 'xhigh' })).toEqual([]);
		});
	});

	it('checks with a short question, and gives every exchange of the call, the redirects it followed included', async () => {
		const { settings, exchanges } = await recording('gemini/long-answer');
		const fetch = playback(exchanges);

		const checked = await gemini({ apiKey: 'test-key', fetch }).check(settings, { signal });

		expect(fetch.requests[0].body).toMatchObject({
			contents: [{ role: 'user', parts: [{ text: checked.question }] }]
		});
		expect(checked.exchanges.map((e) => e.response)).toEqual(exchanges.map((e) => e.response));
		const answers = exchanges.filter((e) => e.request.method === 'POST');
		expect(checked.outcome).toMatchObject({
			ok: true,
			answer: { rawResponses: answers.map((e) => e.response.body) }
		});
	});

	it('fails without asking when its key is not set, as not worth retrying', async () => {
		const { question, settings } = await recording('gemini/answer-without-search');
		const fetch = playback([]);

		const outcome = await gemini({ apiKey: undefined, fetch }).ask(question, settings, { signal });

		expect(outcome).toEqual({
			ok: false,
			failure: {
				error:
					'No API key is set: enter one in Settings, or set the environment variable AI_VISIBILITY_GEMINI_API_KEY.',
				own: { failure: 'no-key', variable: 'AI_VISIBILITY_GEMINI_API_KEY' },
				retryable: false
			}
		});
		expect(fetch.requests).toEqual([]);
	});

	it('gives the model that answered as the response names it, not the model asked for', async () => {
		const { question, settings, exchanges } = await recording('gemini/cut-off');

		const outcome = await gemini({ apiKey: 'test-key', fetch: playback(exchanges) }).ask(
			question,
			settings,
			{ signal }
		);

		expect(outcome).toMatchObject({
			ok: true,
			answer: { modelAskedFor: 'gemini-3.5-flash', modelThatAnswered: 'gemini-3.6-flash' }
		});
	});

	it('gives an answer cut off at the longest answer allowed, with the reason it ended', async () => {
		const { question, settings, exchanges } = await recording('gemini/cut-off');
		const fetch = playback(exchanges);

		const outcome = await gemini({ apiKey: 'test-key', fetch }).ask(question, settings, { signal });

		expect(fetch.requests[0].body).toMatchObject({
			generationConfig: { maxOutputTokens: 20, thinkingConfig: { thinkingLevel: 'minimal' } }
		});
		expect(outcome).toMatchObject({
			ok: true,
			answer: {
				text: 'As of today, rescuers in Texas are continuing search and recovery operations following severe severe',
				finishReason: 'length',
				rawFinishReason: 'MAX_TOKENS',
				usage: { inputTokens: 17, outputTokens: 16, searches: 0 }
			}
		});
	});
});
