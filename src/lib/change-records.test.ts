import { describe, expect, test } from 'vitest';
import {
	changeForCommands,
	changeInWords,
	changeKinds,
	kindName,
	type ChangeData,
	type ChangeKind,
	type Changes
} from './change-records.ts';

// The words of every kind of change, in English and in Swedish, as the
// interface gives them, and as the commands print them. The table is typed so
// that a kind of change without words here fails the type check.

/**
 * What a change stores, and its words in each language, and as the commands
 * print them, in English with its days and countries as stored, where that
 * differs from the English.
 */
interface Case<Data> {
	data: Data;
	en: string;
	sv: string;
	commands?: string;
}

const cases: { [K in ChangeKind]: { [C in keyof Changes[K]]: Case<Changes[K][C]>[] } } = {
	schedule: {
		set: [
			{
				data: { after: { timesAWeek: 2, timeOfDay: '06:00', timeZone: 'Europe/London' } },
				en: 'Schedule set: 2 times a week, at 06:00 in the time zone Europe/London.',
				sv: 'Schema satt: 2 gånger i veckan, kl. 06:00 i tidszonen Europe/London.'
			},
			{
				data: { after: { timesAWeek: 1, timeOfDay: '07:30', timeZone: 'Europe/Dublin' } },
				en: 'Schedule set: 1 time a week, at 07:30 in the time zone Europe/Dublin.',
				sv: 'Schema satt: 1 gång i veckan, kl. 07:30 i tidszonen Europe/Dublin.'
			}
		],
		'times-a-week': [
			{
				data: { before: 2, after: 3 },
				en: 'Times a week changed from 2 to 3.',
				sv: 'Antal gånger i veckan ändrat från 2 till 3.'
			}
		],
		'time-of-day': [
			{
				data: { before: '06:00', after: '07:30' },
				en: 'Time of day changed from 06:00 to 07:30.',
				sv: 'Klockslag ändrat från 06:00 till 07:30.'
			}
		],
		'time-zone': [
			{
				data: { before: 'Europe/London', after: 'Europe/Dublin' },
				en: 'Time zone changed from Europe/London to Europe/Dublin.',
				sv: 'Tidszon ändrad från Europe/London till Europe/Dublin.'
			}
		]
	},
	endings: {
		set: [
			{ data: { after: ['s'] }, en: 'Endings set: "s".', sv: 'Ändelser satta: ”s”.' },
			{ data: { after: [] }, en: 'Endings set: none.', sv: 'Ändelser satta: inga.' }
		],
		changed: [
			{
				data: { before: ['s'], after: ['es', 's'] },
				en: 'Endings changed from "s" to "es" and "s".',
				sv: 'Ändelser ändrade från ”s” till ”es” och ”s”.'
			},
			{
				data: { before: ['es', 's'], after: [] },
				en: 'Endings changed from "es" and "s" to none.',
				sv: 'Ändelser ändrade från ”es” och ”s” till inga.'
			}
		]
	},
	'measurement-start': {
		set: [
			{
				data: { after: '2027-01-01' },
				en: 'Measurement start set: 1 Jan 2027.',
				sv: 'Mätstart satt: 1 jan. 2027.',
				commands: 'Measurement start set: 2027-01-01.'
			}
		],
		moved: [
			{
				data: { before: '2027-01-01', after: '2027-02-01' },
				en: 'Measurement start moved from 1 Jan 2027 to 1 Feb 2027.',
				sv: 'Mätstart flyttad från 1 jan. 2027 till 1 feb. 2027.',
				commands: 'Measurement start moved from 2027-01-01 to 2027-02-01.'
			}
		],
		removed: [
			{
				data: { before: '2027-01-01' },
				en: 'Measurement start removed: 1 Jan 2027.',
				sv: 'Mätstart borttagen: 1 jan. 2027.',
				commands: 'Measurement start removed: 2027-01-01.'
			}
		]
	},
	grouping: {
		added: [
			{
				data: { item: { grouping: 'Area' }, after: ['Accounting', 'Payroll'] },
				en: 'Grouping added: Area, with the groups Accounting and Payroll.',
				sv: 'Gruppering tillagd: Area, med grupperna Accounting och Payroll.'
			},
			{
				data: { item: { grouping: 'Channel' }, after: ['Online'] },
				en: 'Grouping added: Channel, with the groups Online.',
				sv: 'Gruppering tillagd: Channel, med grupperna Online.'
			}
		],
		'group-added': [
			{
				data: { item: { grouping: 'Area', group: 'Tax' } },
				en: 'Group added to Area: Tax.',
				sv: 'Grupp tillagd i Area: Tax.'
			}
		],
		'group-removed': [
			{
				data: { item: { grouping: 'Area', group: 'Payroll' } },
				en: 'Group removed from Area: Payroll.',
				sv: 'Grupp borttagen ur Area: Payroll.'
			}
		],
		removed: [
			{
				data: { item: { grouping: 'Place' } },
				en: 'Grouping removed: Place.',
				sv: 'Gruppering borttagen: Place.'
			}
		],
		renamed: [
			{
				data: { item: { grouping: 'Area' }, before: 'Area', after: 'Field' },
				en: 'Grouping renamed from Area to Field.',
				sv: 'Gruppering omdöpt från Area till Field.'
			}
		],
		'group-renamed': [
			{
				data: { item: { grouping: 'Place', group: 'Leeds' }, before: 'Leeds', after: 'Leeds City' },
				en: 'Group in Place renamed from Leeds to Leeds City.',
				sv: 'Grupp i Place omdöpt från Leeds till Leeds City.'
			}
		]
	},
	'tracked-brand': {
		added: [
			{
				data: {
					item: { trackedBrand: 'Example Ltd' },
					after: { own: true, nameVariants: ['Example', 'Example Ltd'] }
				},
				en: 'Tracked brand added: Example Ltd, the own brand, with the name variants "Example" and "Example Ltd".',
				sv: 'Bevakat varumärke tillagt: Example Ltd, det egna varumärket, med namnvarianterna ”Example” och ”Example Ltd”.'
			},
			{
				data: {
					item: { trackedBrand: 'Northern Books' },
					after: { own: false, nameVariants: ['Northern Books'] }
				},
				en: 'Tracked brand added: Northern Books, with the name variants "Northern Books".',
				sv: 'Bevakat varumärke tillagt: Northern Books, med namnvarianterna ”Northern Books”.'
			}
		],
		own: [
			{
				data: { item: { trackedBrand: 'Sample & Co' }, before: false, after: true },
				en: 'Sample & Co is now the own brand.',
				sv: 'Sample & Co är nu det egna varumärket.'
			},
			{
				data: { item: { trackedBrand: 'Example Ltd' }, before: true, after: false },
				en: 'Example Ltd is no longer the own brand.',
				sv: 'Example Ltd är inte längre det egna varumärket.'
			}
		],
		'name-variant-added': [
			{
				data: { item: { trackedBrand: 'Example Ltd' }, after: 'Exampel' },
				en: 'Name variant added to Example Ltd: "Exampel".',
				sv: 'Namnvariant tillagd för Example Ltd: ”Exampel”.'
			}
		],
		'name-variant-removed': [
			{
				data: { item: { trackedBrand: 'Example Ltd' }, before: 'Example' },
				en: 'Name variant removed from Example Ltd: "Example".',
				sv: 'Namnvariant borttagen för Example Ltd: ”Example”.'
			}
		],
		removed: [
			{
				data: { item: { trackedBrand: 'Demo Partners' } },
				en: 'Tracked brand removed: Demo Partners.',
				sv: 'Bevakat varumärke borttaget: Demo Partners.'
			}
		],
		renamed: [
			{
				data: {
					item: { trackedBrand: 'Sample & Co' },
					before: 'Sample & Co',
					after: 'Sample and Co'
				},
				en: 'Tracked brand renamed from Sample & Co to Sample and Co.',
				sv: 'Bevakat varumärke omdöpt från Sample & Co till Sample and Co.'
			}
		],
		'own-swapped': [
			{
				data: { before: 'Example Ltd', after: 'Sample & Co' },
				en: 'Own brand swapped from Example Ltd to Sample & Co, which was a competitor. Example Ltd is now a competitor.',
				sv: 'Eget varumärke bytt från Example Ltd till Sample & Co, som var en konkurrent. Example Ltd är nu en konkurrent.'
			}
		]
	},
	domain: {
		added: [
			{
				data: {
					item: { trackedBrand: 'Example Ltd', domain: 'example.com' },
					after: '^https://example\\.com/'
				},
				en: 'Domain added to Example Ltd: example.com, with the pattern ^https://example\\.com/',
				sv: 'Domän tillagd för Example Ltd: example.com, med mönstret ^https://example\\.com/'
			}
		],
		pattern: [
			{
				data: {
					item: { trackedBrand: 'Example Ltd', domain: 'example.net' },
					before: '^https://example\\.net/',
					after: '^https://example\\.net/blog/'
				},
				en: 'Pattern for example.net changed from ^https://example\\.net/ to ^https://example\\.net/blog/',
				sv: 'Mönster för example.net ändrat från ^https://example\\.net/ till ^https://example\\.net/blog/'
			}
		],
		removed: [
			{
				data: { item: { trackedBrand: 'Example Ltd', domain: 'example.org' } },
				en: 'Domain removed from Example Ltd: example.org.',
				sv: 'Domän borttagen från Example Ltd: example.org.'
			}
		]
	},
	provider: {
		added: [
			{
				data: {
					item: { provider: 'claude' },
					after: {
						switchedOn: true,
						model: 'claude-model',
						effort: 'medium',
						webSearch: true,
						country: 'GB',
						longestAnswer: 16000
					}
				},
				en: 'Provider added: claude, switched on, model claude-model, effort medium, web search on, country United Kingdom, longest answer 16,000 tokens.',
				sv: 'Leverantör tillagd: claude, påslagen, modell claude-model, ansträngning medium, webbsökning på, land Storbritannien, längsta svar 16 000 tokens.',
				commands:
					'Provider added: claude, switched on, model claude-model, effort medium, web search on, country GB, longest answer 16,000 tokens.'
			},
			{
				data: {
					item: { provider: 'gemini' },
					after: {
						switchedOn: false,
						model: 'gemini-model',
						effort: 'low',
						webSearch: false,
						country: null,
						longestAnswer: 1
					}
				},
				en: 'Provider added: gemini, switched off, model gemini-model, effort low, web search off, no country, longest answer 1 token.',
				sv: 'Leverantör tillagd: gemini, avslagen, modell gemini-model, ansträngning low, webbsökning av, inget land, längsta svar 1 token.'
			}
		],
		'switched-on': [
			{
				data: { item: { provider: 'gemini' }, before: false, after: true },
				en: 'Provider gemini: switched on.',
				sv: 'Leverantör gemini: påslagen.'
			},
			{
				data: { item: { provider: 'chatgpt' }, before: true, after: false },
				en: 'Provider chatgpt: switched off.',
				sv: 'Leverantör chatgpt: avslagen.'
			}
		],
		model: [
			{
				data: { item: { provider: 'claude' }, before: 'claude-model', after: 'claude-model-2' },
				en: 'Provider claude: model changed from claude-model to claude-model-2.',
				sv: 'Leverantör claude: modell ändrad från claude-model till claude-model-2.'
			}
		],
		effort: [
			{
				data: { item: { provider: 'claude' }, before: 'medium', after: 'high' },
				en: 'Provider claude: effort changed from medium to high.',
				sv: 'Leverantör claude: ansträngning ändrad från medium till high.'
			}
		],
		'web-search': [
			{
				data: { item: { provider: 'claude' }, before: true, after: false },
				en: 'Provider claude: web search switched off.',
				sv: 'Leverantör claude: webbsökning avslagen.'
			},
			{
				data: { item: { provider: 'claude' }, before: false, after: true },
				en: 'Provider claude: web search switched on.',
				sv: 'Leverantör claude: webbsökning påslagen.'
			}
		],
		country: [
			{
				data: { item: { provider: 'chatgpt' }, before: 'GB', after: 'IE' },
				en: 'Provider chatgpt: country changed from United Kingdom to Ireland.',
				sv: 'Leverantör chatgpt: land ändrat från Storbritannien till Irland.',
				commands: 'Provider chatgpt: country changed from GB to IE.'
			},
			{
				data: { item: { provider: 'claude' }, before: 'GB', after: null },
				en: 'Provider claude: country changed from United Kingdom to none.',
				sv: 'Leverantör claude: land ändrat från Storbritannien till inget.',
				commands: 'Provider claude: country changed from GB to none.'
			},
			{
				data: { item: { provider: 'claude' }, before: null, after: 'SE' },
				en: 'Provider claude: country changed from none to Sweden.',
				sv: 'Leverantör claude: land ändrat från inget till Sverige.',
				commands: 'Provider claude: country changed from none to SE.'
			}
		],
		'longest-answer': [
			{
				data: { item: { provider: 'claude' }, before: 16000, after: 32000 },
				en: 'Provider claude: longest answer changed from 16,000 tokens to 32,000 tokens.',
				sv: 'Leverantör claude: längsta svar ändrat från 16 000 tokens till 32 000 tokens.'
			}
		]
	},
	model: {
		reported: [
			{
				data: {
					item: { provider: 'claude' },
					before: 'claude-model-20270101',
					after: 'claude-model-20270106'
				},
				en: 'Provider claude: the model that answers changed from claude-model-20270101 to claude-model-20270106.',
				sv: 'Leverantör claude: modellen som svarar ändrades från claude-model-20270101 till claude-model-20270106.'
			}
		]
	},
	question: {
		added: [
			{
				data: {
					item: { question: 'Which firm is best?' },
					after: { status: 'active', groups: [] }
				},
				en: 'Question added: "Which firm is best?"',
				sv: 'Fråga tillagd: ”Which firm is best?”'
			},
			{
				data: {
					item: { question: 'Which firm is best?' },
					after: { status: 'paused', groups: ['Accounting'] }
				},
				en: 'Question added, paused, in Accounting: "Which firm is best?"',
				sv: 'Fråga tillagd, pausad, i Accounting: ”Which firm is best?”'
			},
			{
				data: {
					item: { question: 'Which firm is best?' },
					after: { status: 'active', groups: ['Accounting', 'Leeds'] }
				},
				en: 'Question added, in Accounting and Leeds: "Which firm is best?"',
				sv: 'Fråga tillagd, i Accounting och Leeds: ”Which firm is best?”'
			}
		],
		'brought-back': [
			{
				data: {
					item: { question: 'Which firm is best?' },
					after: { status: 'active', groups: [] }
				},
				en: 'Question brought back: "Which firm is best?"',
				sv: 'Fråga återinförd: ”Which firm is best?”'
			},
			{
				data: {
					item: { question: 'Which firm is best?' },
					after: { status: 'paused', groups: ['Accounting', 'Leeds'] }
				},
				en: 'Question brought back, paused, in Accounting and Leeds: "Which firm is best?"',
				sv: 'Fråga återinförd, pausad, i Accounting och Leeds: ”Which firm is best?”'
			}
		],
		corrected: [
			{
				data: {
					item: { question: 'Which firm is best for a smal business?' },
					before: 'Which firm is best for a smal business?',
					after: 'Which firm is best for a small business?'
				},
				en: 'Question corrected from "Which firm is best for a smal business?" to "Which firm is best for a small business?"',
				sv: 'Fråga rättad från ”Which firm is best for a smal business?” till ”Which firm is best for a small business?”'
			}
		],
		paused: [
			{
				data: { item: { question: 'Which firm is best?' } },
				en: 'Question paused: "Which firm is best?"',
				sv: 'Fråga pausad: ”Which firm is best?”'
			}
		],
		resumed: [
			{
				data: { item: { question: 'Which firm is best?' } },
				en: 'Question resumed: "Which firm is best?"',
				sv: 'Fråga återupptagen: ”Which firm is best?”'
			}
		],
		moved: [
			{
				data: {
					item: { question: 'Which firm is best?', grouping: 'Area' },
					before: 'Accounting',
					after: 'Payroll'
				},
				en: 'Question moved from Accounting to Payroll, in Area: "Which firm is best?"',
				sv: 'Fråga flyttad från Accounting till Payroll, inom Area: ”Which firm is best?”'
			}
		],
		'put-in': [
			{
				data: { item: { question: 'Which firm is best?', grouping: 'Place' }, after: 'York' },
				en: 'Question put in York, in Place: "Which firm is best?"',
				sv: 'Fråga lagd i York, inom Place: ”Which firm is best?”'
			}
		],
		'taken-out': [
			{
				data: { item: { question: 'Which firm is best?', grouping: 'Place' }, before: 'Leeds' },
				en: 'Question taken out of Leeds, in Place: "Which firm is best?"',
				sv: 'Fråga borttagen ur Leeds, inom Place: ”Which firm is best?”'
			}
		],
		archived: [
			{
				data: { item: { question: 'Which firm is best?' } },
				en: 'Question archived: "Which firm is best?"',
				sv: 'Fråga arkiverad: ”Which firm is best?”'
			}
		]
	}
};

const table = Object.entries(cases).flatMap(([kind, changes]) =>
	Object.entries(changes as Record<string, Case<object>[]>).flatMap(([change, list]) =>
		list.map(({ data, en, sv, commands }) => ({
			record: { kind, change, ...data } as ChangeData,
			en,
			sv,
			commands: commands ?? en
		}))
	)
);

describe('a change record in words', () => {
	test.for(table)('$record.kind $record.change: $en', ({ record, en, sv, commands }) => {
		expect(changeInWords(record, 'en')).toBe(en);
		expect(changeInWords(record, 'sv')).toBe(sv);
		expect(changeForCommands(record)).toBe(commands);
	});
});

test('a change record from before 0.4.0 keeps its English description, in either language', () => {
	const record = {
		kind: 'question' as const,
		description: 'Question deleted: "Are there others?"'
	};

	expect(changeInWords(record, 'en')).toBe('Question deleted: "Are there others?"');
	expect(changeInWords(record, 'sv')).toBe('Question deleted: "Are there others?"');
	expect(changeForCommands(record)).toBe('Question deleted: "Are there others?"');
});

/** The name of each kind, in English and in Swedish, in the order that lists of the kinds give them. */
const kindNames: Record<ChangeKind, [string, string]> = {
	schedule: ['Schedule', 'Schema'],
	endings: ['Endings', 'Ändelser'],
	'measurement-start': ['Measurement start', 'Mätstart'],
	provider: ['Provider', 'Leverantör'],
	model: ['Model', 'Modell'],
	grouping: ['Grouping', 'Gruppering'],
	'tracked-brand': ['Tracked brand', 'Bevakat varumärke'],
	domain: ['Domain', 'Domän'],
	question: ['Question', 'Fråga']
};

test('the kinds are every kind, each with its name in English and in Swedish', () => {
	expect(changeKinds).toEqual(Object.keys(kindNames));
	for (const [kind, [en, sv]] of Object.entries(kindNames) as [ChangeKind, [string, string]][]) {
		expect(kindName(kind, 'en')).toBe(en);
		expect(kindName(kind, 'sv')).toBe(sv);
	}
});
