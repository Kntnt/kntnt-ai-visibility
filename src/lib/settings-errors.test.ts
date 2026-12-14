import { describe, expect, test } from 'vitest';
import { problemInWords, type Problem } from './settings-errors.ts';

// The words of every rule a change to the settings can break, in English, as
// the commands print them, and in Swedish. The table is typed so that a
// problem without words here fails the type check.

const cases: {
	[P in Problem['problem']]: { problem: Extract<Problem, { problem: P }>; en: string; sv: string };
} = {
	empty: { problem: { problem: 'empty' }, en: 'Must not be empty.', sv: 'Får inte lämnas tomt.' },
	missing: { problem: { problem: 'missing' }, en: 'Missing.', sv: 'Saknas.' },
	id: {
		problem: { problem: 'id' },
		en: 'Give a new id of its own, as a UUID.',
		sv: 'Ange ett nytt id, ett eget, som UUID.'
	},
	'time-zone': {
		problem: { problem: 'time-zone' },
		en: 'There is no such time zone. Give one such as "Europe/London".',
		sv: 'Det finns ingen sådan tidszon. Ange en som ”Europe/Stockholm”.'
	},
	ending: {
		problem: { problem: 'ending', ending: "'s" },
		en: `The ending "'s" holds more than letters. Give letters only, such as "s".`,
		sv: `Ändelsen ”'s” innehåller annat än bokstäver. Ange bara bokstäver, som ”s”.`
	},
	'ending-twice': {
		problem: { problem: 'ending-twice', ending: 's' },
		en: 'The ending "s" is given more than once.',
		sv: 'Ändelsen ”s” anges mer än en gång.'
	},
	day: {
		problem: { problem: 'day' },
		en: 'Give a date as YYYY-MM-DD, such as "2027-01-01".',
		sv: 'Ange ett datum som ÅÅÅÅ-MM-DD, som ”2027-01-01”.'
	},
	'times-a-week': {
		problem: { problem: 'times-a-week' },
		en: 'Give a whole number from 1 to 7.',
		sv: 'Ange ett heltal från 1 till 7.'
	},
	'time-of-day': {
		problem: { problem: 'time-of-day' },
		en: 'Give the time as HH:MM, such as "06:00".',
		sv: 'Ange klockslaget som TT:MM, som ”06:00”.'
	},
	'unknown-provider': {
		problem: { problem: 'unknown-provider', provider: 'eliza', providers: ['claude', 'gemini'] },
		en: 'There is no provider "eliza". The providers are: claude, gemini.',
		sv: 'Det finns ingen leverantör ”eliza”. Leverantörerna är: claude, gemini.'
	},
	'provider-added': {
		problem: { problem: 'provider-added', provider: 'claude' },
		en: 'The provider "claude" is added already.',
		sv: 'Leverantören ”claude” är redan tillagd.'
	},
	'longest-answer': {
		problem: { problem: 'longest-answer' },
		en: 'Give a whole number of at least 1.',
		sv: 'Ange ett heltal som är minst 1.'
	},
	'key-in-env': {
		problem: { problem: 'key-in-env', variable: 'AI_VISIBILITY_CLAUDE_API_KEY' },
		en: 'The key comes from .env, in AI_VISIBILITY_CLAUDE_API_KEY, which wins, so it can’t be entered here.',
		sv: 'Nyckeln kommer från .env, i AI_VISIBILITY_CLAUDE_API_KEY, som går före, så den kan inte anges här.'
	},
	'no-key-secret': {
		problem: { problem: 'no-key-secret' },
		en: 'A key can be entered here only once the key secret, AI_VISIBILITY_KEY_SECRET, is set in .env.',
		sv: 'En nyckel kan anges här först när nyckelhemligheten, AI_VISIBILITY_KEY_SECRET, är satt i .env.'
	},
	'effort-not-taken': {
		problem: {
			problem: 'effort-not-taken',
			provider: 'Claude',
			efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
			effort: 'minimal'
		},
		en: 'Claude takes the efforts low, medium, high, xhigh and max, not "minimal".',
		sv: 'Claude tar ansträngningarna low, medium, high, xhigh och max, inte ”minimal”.'
	},
	'model-takes-no-effort': {
		problem: { problem: 'model-takes-no-effort', model: 'claude-haiku-4-5' },
		en: 'The model claude-haiku-4-5 takes no effort, which is always set. Choose another model.',
		sv: 'Modellen claude-haiku-4-5 tar ingen ansträngning, som alltid anges. Välj en annan modell.'
	},
	'model-effort-not-taken': {
		problem: {
			problem: 'model-effort-not-taken',
			model: 'claude-opus-4-6',
			efforts: ['low', 'medium', 'high', 'max'],
			effort: 'xhigh'
		},
		en: 'The model claude-opus-4-6 takes the efforts low, medium, high and max, not "xhigh".',
		sv: 'Modellen claude-opus-4-6 tar ansträngningarna low, medium, high och max, inte ”xhigh”.'
	},
	'no-search-at-effort': {
		problem: { problem: 'no-search-at-effort', provider: 'ChatGPT', effort: 'minimal' },
		en: 'ChatGPT does not search the web with the effort "minimal". Choose another effort, or switch web search off.',
		sv: 'ChatGPT söker inte på webben med ansträngningen ”minimal”. Välj en annan ansträngning, eller slå av webbsökningen.'
	},
	'unknown-country': {
		problem: { problem: 'unknown-country', country: 'EU' },
		en: 'There is no country "EU". Give a two-letter country code of ISO 3166-1, such as "GB".',
		sv: 'Det finns inget land ”EU”. Ange en landskod med två bokstäver enligt ISO 3166-1, som ”SE”.'
	},
	'takes-no-country': {
		problem: { problem: 'takes-no-country', provider: 'Gemini' },
		en: 'Gemini takes no country, since its web search cannot be told one. Leave the country out.',
		sv: 'Gemini tar inget land, eftersom dess webbsökning inte kan ges något. Utelämna landet.'
	},
	'longest-answer-above-most': {
		problem: { problem: 'longest-answer-above-most', provider: 'Claude', most: 128000 },
		en: 'The longest answer must be at most 128,000 tokens, the most that Claude gives.',
		sv: 'Längsta svar får vara högst 128\u00a0000 tokens, det mesta som Claude ger.'
	},
	'longest-answer-below-least': {
		problem: { problem: 'longest-answer-below-least', provider: 'ChatGPT', least: 16 },
		en: 'The longest answer must be at least 16 tokens, the least that ChatGPT takes.',
		sv: 'Längsta svar måste vara minst 16 tokens, det minsta som ChatGPT tar.'
	},
	'name-taken': {
		problem: { problem: 'name-taken', name: 'Area' },
		en: 'The name "Area" is taken.',
		sv: 'Namnet ”Area” är upptaget.'
	},
	'no-groups': {
		problem: { problem: 'no-groups' },
		en: 'Give at least one group.',
		sv: 'Ange minst en grupp.'
	},
	'no-name-variants': {
		problem: { problem: 'no-name-variants' },
		en: 'Give at least one name variant.',
		sv: 'Ange minst en namnvariant.'
	},
	'name-variant-twice': {
		problem: { problem: 'name-variant-twice', nameVariant: 'Example' },
		en: 'The name variant "Example" is given more than once.',
		sv: 'Namnvarianten ”Example” anges mer än en gång.'
	},
	domain: {
		problem: { problem: 'domain' },
		en: 'Give the domain alone, such as "example.com", with no "https://" and no path.',
		sv: 'Ange bara domänen, som ”example.com”, utan ”https://” och utan sökväg.'
	},
	pattern: {
		problem: { problem: 'pattern', reason: 'Invalid regular expression: /(/u: Unterminated group' },
		en: 'The pattern does not compile: Invalid regular expression: /(/u: Unterminated group.',
		sv: 'Mönstret går inte att tolka: Invalid regular expression: /(/u: Unterminated group.'
	},
	'own-brand-removed': {
		problem: { problem: 'own-brand-removed' },
		en: 'The own brand cannot be removed. Make another tracked brand the own brand first.',
		sv: 'Det egna varumärket kan inte tas bort. Gör först ett annat bevakat varumärke till det egna.'
	},
	'question-taken': {
		problem: { problem: 'question-taken' },
		en: 'Another question has this text.',
		sv: 'En annan fråga har den här texten.'
	},
	'archived-question-taken': {
		problem: { problem: 'archived-question-taken' },
		en: 'An archived question has this text. Bring it back instead.',
		sv: 'En arkiverad fråga har den här texten. Återinför den i stället.'
	},
	'group-of-another-grouping': {
		problem: { problem: 'group-of-another-grouping' },
		en: 'The group is not in this grouping.',
		sv: 'Gruppen hör inte till den här grupperingen.'
	},
	'more-than-a-correction': {
		problem: { problem: 'more-than-a-correction' },
		en: 'This is more than a correction. Tick the box to save it as one anyway, or choose New question.',
		sv: 'Det här är mer än en rättelse. Kryssa i rutan för att ändå spara det som en rättelse, eller välj Ny fråga.'
	}
};

describe('a problem in words', () => {
	test.for(Object.values(cases))('$problem.problem: $en', ({ problem, en, sv }) => {
		expect(problemInWords(problem, 'en')).toBe(en);
		expect(problemInWords(problem, 'sv')).toBe(sv);
	});
});
