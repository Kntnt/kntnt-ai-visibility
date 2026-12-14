import { describe, expect, it } from 'vitest';
import { playback } from '#test/playback.ts';
import { providersFrom } from '../providers.ts';
import type { ProviderSettings } from '../settings/settings.ts';

// What each adapter declares, which Settings builds the provider's card from,
// seen against the adapter's own checks: a card built from it offers only
// what the provider takes.

const adapters = Object.entries(providersFrom({}, playback([])));

/** A model that the AI SDK's catalogue doesn't know, so that every effort the provider takes is taken. */
const unknownModel = 'a-model-of-tomorrow';

describe.each(adapters)('%s declares for its card', (name, provider) => {
	const { declared } = provider;
	const card = (values: Partial<ProviderSettings> = {}): ProviderSettings => ({
		provider: name,
		...declared.defaults,
		...values
	});

	it('defaults that it takes', () => {
		expect(declared.efforts).toContain(declared.defaults.effort);
		expect(provider.checkSettings(card())).toEqual([]);
	});

	it('efforts that it takes, and no others', () => {
		for (const effort of declared.efforts) {
			const settings = card({ model: unknownModel, effort, webSearch: false });
			expect(provider.checkSettings(settings), effort).toEqual([]);
		}
		expect(provider.checkSettings(card({ model: unknownModel, effort: 'enormous' }))).toHaveLength(
			1
		);
	});

	it('a longest answer within limits that it keeps', () => {
		const { least, most } = declared.longestAnswer;
		expect(provider.checkSettings(card({ longestAnswer: least }))).toEqual([]);
		if (least > 1)
			expect(provider.checkSettings(card({ longestAnswer: least - 1 }))).toHaveLength(1);
		if (most !== null) {
			expect(provider.checkSettings(card({ longestAnswer: most }))).toEqual([]);
			expect(provider.checkSettings(card({ longestAnswer: most + 1 }))).toHaveLength(1);
		}
	});

	it('whether it takes a country', () => {
		const problems = provider.checkSettings(card({ country: 'GB' }));
		expect(problems).toHaveLength(declared.takesCountry ? 0 : 1);
		expect(provider.checkSettings(card({ country: null }))).toEqual([]);
	});
});

describe('the adapters declare', () => {
	it('that Gemini alone takes no country', () => {
		const takingNone = adapters.filter(([, p]) => !p.declared.takesCountry).map(([name]) => name);
		expect(takingNone).toEqual(['gemini']);
	});
});
