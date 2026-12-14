import { setTimeout } from 'node:timers/promises';
import type {
	Answer,
	AskOptions,
	Checked,
	Declaration,
	Failure,
	Outcome,
	Provider
} from '../src/worker/providers.ts';
import type { ProviderProblem } from '../src/lib/settings-errors.ts';
import type { ProviderSettings } from '../src/worker/settings/settings.ts';

/**
 * What a fake provider is to give for one call: an answer, with the fields a
 * test cares about, a failure, or nothing until released.
 */
export type Scripted = { answer: Partial<Answer> } | { failure: Failure } | { stuck: true };

/** An answer with these fields; the fake fills in the rest. */
export const answer = (fields: Partial<Answer> = {}): Scripted => ({ answer: fields });

/** A failure with this error, not worth retrying unless it says so. */
export const failure = (error: string, { retryable = false } = {}): Scripted => ({
	failure: { error, retryable }
});

/**
 * A call that never ends by itself, not even when it is aborted, as one that a
 * worker which crashed was making: nothing comes of it until `release()`, and
 * then a plain answer.
 */
export const stuck = (): Scripted => ({ stuck: true });

export interface FakeProviderOptions {
	/** The provider's name; by default, "Fake". */
	name?: string;
	concurrency?: number;
	/** The provider's own rules for its settings; by default it takes any. */
	checkSettings?: (settings: ProviderSettings) => ProviderProblem[];
	/** What it declares for its card, in place of the fake's own. */
	declared?: Partial<Declaration>;
	/** How long each call takes, in real milliseconds, so that calls can overlap. */
	callTime?: number;
}

/**
 * A provider that the tests put in place of the real ones. It implements the
 * same interface, never touches the network, and gives what the test scripts
 * for each question; a question with nothing scripted gets a plain answer.
 */
export class FakeProvider implements Provider {
	name: string;
	concurrency: number;
	declared: Declaration;
	/** The questions it has been asked, in the order it was asked them, with the key where a call gave one. */
	readonly asked: { question: string; settings: ProviderSettings; apiKey?: string }[] = [];
	/** The most calls it has had at once. */
	mostAtOnce = 0;

	#rules: (settings: ProviderSettings) => ProviderProblem[];
	#callTime: number;
	#scripts = new Map<string, Scripted[]>();
	#atOnce = 0;
	#released = Promise.withResolvers<void>();

	constructor({
		name = 'Fake',
		concurrency = 4,
		checkSettings = () => [],
		declared = {},
		callTime = 0
	}: FakeProviderOptions = {}) {
		this.name = name;
		this.concurrency = concurrency;
		this.declared = {
			efforts: ['low', 'medium', 'high'],
			takesCountry: true,
			longestAnswer: { least: 1, most: null },
			defaults: {
				switchedOn: true,
				model: 'fake-model',
				effort: 'medium',
				webSearch: true,
				country: null,
				longestAnswer: 16_000
			},
			...declared
		};
		this.#rules = checkSettings;
		this.#callTime = callTime;
	}

	/** Makes the calls of the question give these, one per call, in order. Calls beyond them get a plain answer. */
	gives(question: string, ...outcomes: Scripted[]): void {
		this.#scripts.set(question, [...(this.#scripts.get(question) ?? []), ...outcomes]);
	}

	/** Lets the calls that are stuck end, each with a plain answer. */
	release(): void {
		this.#released.resolve();
	}

	checkSettings(settings: ProviderSettings): ProviderProblem[] {
		return this.#rules(settings);
	}

	async ask(
		question: string,
		settings: ProviderSettings,
		{ signal, apiKey }: AskOptions
	): Promise<Outcome> {
		this.asked.push({ question, settings, ...(apiKey === undefined ? {} : { apiKey }) });
		this.mostAtOnce = Math.max(this.mostAtOnce, ++this.#atOnce);
		try {
			if (this.#callTime > 0) await setTimeout(this.#callTime, undefined, { signal });
			const scripted = this.#scripts.get(question)?.shift() ?? answer();
			if ('failure' in scripted) return { ok: false, failure: scripted.failure };
			if ('stuck' in scripted) await this.#released.promise;
			const fields = 'answer' in scripted ? scripted.answer : {};
			return { ok: true, answer: { ...plainAnswer(question, settings), ...fields } };
		} finally {
			this.#atOnce--;
		}
	}

	/** Asks a question of its own, and gives each raw response of an answer as an exchange. */
	async check(settings: ProviderSettings, options: AskOptions): Promise<Checked> {
		const question = 'What is the capital of the United Kingdom?';
		const outcome = await this.ask(question, settings, options);
		const exchanges = outcome.ok
			? outcome.answer.rawResponses.map((body) => ({
					request: { method: 'POST', url: 'https://provider.example/ask', body: { question } },
					response: { status: 200, headers: { 'content-type': 'application/json' }, body }
				}))
			: [];
		return { question, outcome, exchanges };
	}
}

function plainAnswer(question: string, settings: ProviderSettings): Answer {
	return {
		text: `An answer to "${question}".`,
		sourceReferences: [],
		modelAskedFor: settings.model,
		modelThatAnswered: settings.model,
		finishReason: 'stop',
		rawFinishReason: 'end_turn',
		usage: { inputTokens: 10, outputTokens: 100, searches: 0 },
		rawResponses: [{ question }]
	};
}
