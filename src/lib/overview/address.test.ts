import { describe, expect, test } from 'vitest';
import { overviewQuery, readOverviewAddress, type FilterOptions } from './address.ts';

// The Overview's address: what its query string chooses, on a given day, in
// an installation whose first day with a counted answer is given, and whose
// settings give the providers, groups and competitors below.

/** The providers and groups the filters can choose from, in the order of the settings. */
const options: FilterOptions = {
	providers: [
		{ provider: 'claude', name: 'Claude', model: 'claude-sonnet-5-5' },
		{ provider: 'chatgpt', name: 'ChatGPT', model: 'gpt-6.2-astra' },
		{ provider: 'gemini', name: 'Gemini', model: 'gemini-3.8-flash' }
	],
	groupings: [
		{
			grouping: 'Area',
			groups: [
				{ group: 'Payroll', questions: 2 },
				{ group: 'Tax', questions: 1 }
			]
		},
		{
			grouping: 'Place',
			groups: [
				{ group: 'Leeds', questions: 1 },
				{ group: 'York', questions: 2 },
				{ group: 'Whole country', questions: 1 }
			]
		},
		// Names that hold the characters that separate the names in the address.
		{
			grouping: 'Size; staff',
			groups: [
				{ group: '1–9: micro', questions: 1 },
				{ group: 'A|B, 100%', questions: 1 }
			]
		}
	],
	questions: [
		{
			id: '9a1b2c3d-4e5f-4a6b-8c7d-8e9f0a1b2c3d',
			text: 'Who runs the payroll for a café in Leeds?',
			status: 'active',
			groups: [
				{ grouping: 'Area', group: 'Payroll' },
				{ grouping: 'Place', group: 'Leeds' }
			]
		},
		{
			id: 'ab2c3d4e-5f6a-4b7c-9d8e-9f0a1b2c3d4e',
			text: 'Which firm is best?',
			status: 'paused',
			groups: []
		},
		{
			id: 'bc3d4e5f-6a7b-4c8d-8e9f-0a1b2c3d4e5f',
			text: 'Who does the tax in York?',
			status: 'archived',
			groups: [
				{ grouping: 'Area', group: 'Tax' },
				{ grouping: 'Place', group: 'York' }
			]
		}
	]
};

/** The ids of the questions, in the order of the settings. */
const [leeds, best, york] = options.questions.map((q) => q.id);

/** The ids of the competitors, in the order of the settings: eight of them. */
const competitors = [
	'0d4b5a2e-1f3c-4e6a-9b7d-2c8e1f0a3b51',
	'1e5c6b3f-2a4d-4f7b-8c8e-3d9f2a1b4c62',
	'2f6d7c4a-3b5e-4a8c-9d9f-4eaa3b2c5d73',
	'3a7e8d5b-4c6f-4b9d-8eaa-5fbb4c3d6e84',
	'4b8f9e6c-5d7a-4cae-9fbb-6acc5d4e7f95',
	'5c9aaf7d-6e8b-4dbf-8acc-7bdd6e5f8aa6',
	'6daab08e-7f9c-4eca-9bdd-8cee7f6a9bb7',
	'7ebbc19f-8aad-4fdb-8cee-9dff8a7bacc8'
];

/** The own brand's id, which is not a competitor's. */
const ownBrand = '8fccd2a0-9bbe-4aec-9dff-aeaa9b8cbdd9';

/** Reads the query on 13 December 2026, with answers from 1 July 2024 on. */
const read = (
	query: string,
	today = '2026-12-13',
	firstDayWithAnswers: string | null = '2024-07-01'
) =>
	readOverviewAddress(
		new URLSearchParams(query),
		{ today, firstDayWithAnswers },
		options,
		competitors
	);

describe('the period', () => {
	test('is by default the last 90 days, up to yesterday', () => {
		expect(read('')).toEqual({
			preset: '90',
			period: { first: '2026-09-14', last: '2026-12-12' },
			comparison: undefined,
			providers: [],
			question: undefined,
			groups: [],
			show: [],
			metric: 'exposure',
			tab: 'question',
			grouping: undefined
		});
	});

	test.for([
		['28', '2026-11-15', '2026-12-12'],
		['tq', '2026-10-01', '2026-12-12'],
		['lq', '2026-07-01', '2026-09-30'],
		['ytd', '2026-01-01', '2026-12-12'],
		['12m', '2025-12-13', '2026-12-12']
	])('p=%s gives %s to %s', ([preset, first, last]) => {
		expect(read(`p=${preset}`)).toMatchObject({ preset, period: { first, last } });
	});

	test.for([
		['tq', '2026-12-31', '2026-12-31'],
		['lq', '2026-10-01', '2026-12-31'],
		['ytd', '2026-12-31', '2026-12-31'],
		['12m', '2026-01-01', '2026-12-31'],
		['28', '2026-12-04', '2026-12-31']
	])(
		'on the first day of a year, p=%s gives %s to %s, since no day of the new year has passed',
		([preset, first, last]) => {
			expect(read(`p=${preset}`, '2027-01-01')).toMatchObject({ period: { first, last } });
		}
	);

	test('the last 12 months up to 29 February begin on 1 March a year earlier', () => {
		expect(read('p=12m', '2028-03-01').period).toEqual({ first: '2027-03-01', last: '2028-02-29' });
	});

	test('is the days given by from and to, which make it a custom period', () => {
		expect(read('from=2025-01-06&to=2025-06-30')).toEqual({
			preset: null,
			period: { first: '2025-01-06', last: '2025-06-30' },
			comparison: undefined,
			providers: [],
			question: undefined,
			groups: [],
			show: [],
			metric: 'exposure',
			tab: 'question',
			grouping: undefined
		});
	});

	test('takes a day given alone in place of that end of the default period, or of the preset given', () => {
		expect(read('from=2026-11-01')).toMatchObject({
			preset: null,
			period: { first: '2026-11-01', last: '2026-12-12' }
		});
		expect(read('to=2026-11-30')).toMatchObject({
			preset: null,
			period: { first: '2026-09-14', last: '2026-11-30' }
		});
		expect(read('p=lq&to=2026-08-31')).toMatchObject({
			preset: null,
			period: { first: '2026-07-01', last: '2026-08-31' }
		});
	});

	test.for([
		'p=90',
		'p=7',
		'p=',
		'from=2026-13-01',
		'to=2026-02-30',
		'from=1%20Jan%202026',
		'to=2026-1-5'
	])('falls back to the default for the invalid %s', (query) => {
		expect(read(query)).toMatchObject({
			preset: '90',
			period: { first: '2026-09-14', last: '2026-12-12' }
		});
	});

	test('moves a day before the first day with answers, or after yesterday, inside that range', () => {
		expect(read('from=2020-01-01&to=2024-09-30').period).toEqual({
			first: '2024-07-01',
			last: '2024-09-30'
		});
		expect(read('from=2026-11-01&to=2027-06-30').period).toEqual({
			first: '2026-11-01',
			last: '2026-12-12'
		});
		expect(read('from=2030-01-01&to=2031-01-01').period).toEqual({
			first: '2026-12-12',
			last: '2026-12-12'
		});
		expect(read('p=12m', '2024-10-01').period).toEqual({ first: '2024-07-01', last: '2024-09-30' });
	});

	test('swaps a reversed range', () => {
		expect(read('from=2025-06-30&to=2025-01-06').period).toEqual({
			first: '2025-01-06',
			last: '2025-06-30'
		});
		expect(read('from=2026-12-01&to=2020-01-01').period).toEqual({
			first: '2024-07-01',
			last: '2026-12-01'
		});
	});

	test('is the preset whose days from and to give', () => {
		expect(read('from=2026-11-15&to=2026-12-12')).toEqual({
			preset: '28',
			period: { first: '2026-11-15', last: '2026-12-12' },
			comparison: undefined,
			providers: [],
			question: undefined,
			groups: [],
			show: [],
			metric: 'exposure',
			tab: 'question',
			grouping: undefined
		});
		expect(read('from=2026-07-01&to=2026-09-30')).toMatchObject({ preset: 'lq' });
		expect(read('p=12m&from=2026-01-01')).toMatchObject({ preset: 'ytd' });
		expect(read('from=2026-09-14&to=2026-12-12')).toMatchObject({ preset: '90' });
	});

	test('is the preset whose days, moved inside the days with answers, from and to give', () => {
		expect(read('from=2020-01-01&to=2024-09-30', '2024-10-01')).toMatchObject({
			preset: 'lq',
			period: { first: '2024-07-01', last: '2024-09-30' }
		});
	});

	test('reaches back without a limit in an installation with no counted answer', () => {
		expect(read('from=2020-01-01&to=2020-03-31', '2026-12-13', null).period).toEqual({
			first: '2020-01-01',
			last: '2020-03-31'
		});
	});
});

describe('the comparison', () => {
	test.for([
		['year', 'year'],
		['prev', 'previous'],
		['none', 'none']
	])('cmp=%s chooses %s', ([key, comparison]) => {
		expect(read(`cmp=${key}`).comparison).toBe(comparison);
	});

	test.for(['previous', 'YEAR', 'fallback', ''])(
		'is left to the fallback for the invalid cmp=%s',
		(value) => {
			expect(read(`cmp=${value}`).comparison).toBeUndefined();
		}
	);
});

describe('the providers', () => {
	test('are all by default', () => {
		expect(read('').providers).toEqual([]);
	});

	test('are those prov names, in the order of the settings', () => {
		expect(read('prov=gemini,claude').providers).toEqual(['claude', 'gemini']);
		expect(read('prov=chatgpt').providers).toEqual(['chatgpt']);
	});

	test('are all where prov names every one', () => {
		expect(read('prov=gemini,claude,chatgpt').providers).toEqual([]);
	});

	test.for(['prov=', 'prov=claude,openai', 'prov=claude,claude', 'prov=Claude', 'prov=claude,'])(
		'fall back to all for the invalid %s',
		(query) => {
			expect(read(query).providers).toEqual([]);
		}
	);
});

describe('the groups', () => {
	test('are none by default, so that every question counts', () => {
		expect(read('').groups).toEqual([]);
	});

	test('are those g names, grouping by grouping, each in the order of the settings', () => {
		expect(read('g=Place:Leeds;Area:Tax|Payroll').groups).toEqual([
			{ grouping: 'Area', groups: ['Payroll', 'Tax'] },
			{ grouping: 'Place', groups: ['Leeds'] }
		]);
		expect(read('g=Place:Whole+country').groups).toEqual([
			{ grouping: 'Place', groups: ['Whole country'] }
		]);
	});

	test.for([
		'g=',
		'g=Area',
		'g=Area:',
		'g=Area:Leeds',
		'g=Region:Leeds',
		'g=Area:Tax;Area:Payroll',
		'g=Area:Tax|Tax',
		'g=Area:Tax|',
		'g=Area:Tax;',
		'g=Area:Tax;Place:Nowhere'
	])('fall back to none for the invalid %s', (query) => {
		expect(read(query).groups).toEqual([]);
	});

	test('keep names that hold the characters that separate them', () => {
		const choice = {
			...read(''),
			groups: [{ grouping: 'Size; staff', groups: ['1–9: micro', 'A|B, 100%'] }]
		};

		expect(read(overviewQuery(choice).slice(1)).groups).toEqual(choice.groups);
	});
});

describe('the question', () => {
	test('is none by default, so that every question counts', () => {
		expect(read('').question).toBeUndefined();
	});

	test('is the one whose id q gives, a paused or archived one too', () => {
		expect(read(`q=${leeds}`).question).toBe(leeds);
		expect(read(`q=${best}`).question).toBe(best);
		expect(read(`q=${york}`).question).toBe(york);
	});

	test('leaves out the groups that g names, since one question excludes them', () => {
		expect(read(`q=${york}&g=Area:Tax`)).toMatchObject({ question: york, groups: [] });
	});

	test.for([
		['an unknown id', '9a0b1c2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d'],
		['a competitor’s id', competitors[0]],
		['an id in capitals', leeds.toUpperCase()],
		['two ids', `${leeds},${best}`],
		['nothing', '']
	])('falls back to none for q with %s, and keeps the groups g names', ([, value]) => {
		expect(read(`q=${value}&g=Area:Tax`)).toMatchObject({
			question: undefined,
			groups: [{ grouping: 'Area', groups: ['Tax'] }]
		});
	});
});

describe('the competitors shown', () => {
	test('are by default none', () => {
		expect(read('').show).toEqual([]);
	});

	test('are the competitors whose ids show gives, in its order', () => {
		expect(read(`show=${competitors[2]}`).show).toEqual([competitors[2]]);
		expect(read(`show=${competitors[5]},${competitors[0]},${competitors[3]}`).show).toEqual([
			competitors[5],
			competitors[0],
			competitors[3]
		]);
		expect(read(`show=${competitors.slice(0, 7).join(',')}`).show).toEqual(competitors.slice(0, 7));
	});

	test.for([
		['an unknown id', `${competitors[0]},9a0b1c2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d`],
		['the own brand', `${ownBrand}`],
		['eight competitors', competitors.join(',')],
		['a competitor twice', `${competitors[1]},${competitors[1]}`],
		['an empty id', `${competitors[1]},`],
		['nothing', '']
	])('fall back to none for show with %s', ([, value]) => {
		expect(read(`show=${value}`).show).toEqual([]);
	});

	test('fall back to none in an installation with no competitors', () => {
		const query = new URLSearchParams(`show=${competitors[0]}`);
		const today = { today: '2026-12-13', firstDayWithAnswers: '2024-07-01' };
		expect(readOverviewAddress(query, today, options, []).show).toEqual([]);
		expect(readOverviewAddress(query, today, options).show).toEqual([]);
	});
});

describe('the breakdown', () => {
	test('shows exposure in the question table by default, with the first grouping in the group table', () => {
		expect(read('')).toMatchObject({ metric: 'exposure', tab: 'question', grouping: undefined });
	});

	test.for([
		['M', 'mention'],
		['C', 'citation']
	])('m=%s chooses the metric %s', ([key, metric]) => {
		expect(read(`m=${key}`).metric).toBe(metric);
	});

	test.for(['E', 'm', 'c', 'mention', ''])('shows exposure for the invalid m=%s', (value) => {
		expect(read(`m=${value}`).metric).toBe('exposure');
	});

	test.for(['brand', 'provider', 'group'])('t=%s chooses that tab', (tab) => {
		expect(read(`t=${tab}`).tab).toBe(tab);
	});

	test.for(['Brand', 'providers', ''])('shows the question table for the invalid t=%s', (value) => {
		expect(read(`t=${value}`).tab).toBe('question');
	});

	test('grp chooses a grouping of the settings other than the first', () => {
		expect(read('grp=Place').grouping).toBe('Place');
		expect(read('grp=Size%3B+staff').grouping).toBe('Size; staff');
	});

	test.for(['grp=Area', 'grp=Region', 'grp=place', 'grp='])(
		'chooses the first grouping for %s',
		(query) => {
			expect(read(query).grouping).toBeUndefined();
		}
	);

	test('keeps a grouping whose name holds the characters that separate names', () => {
		const choice = { ...read(''), grouping: 'Size; staff' };

		expect(read(overviewQuery(choice).slice(1)).grouping).toBe('Size; staff');
	});
});

describe('the address written', () => {
	test.for([
		['', ''],
		['p=90&cmp=fallback', ''],
		['p=28', '?p=28'],
		['p=lq&cmp=prev', '?p=lq&cmp=prev'],
		['cmp=none&p=ytd', '?p=ytd&cmp=none'],
		['to=2025-06-30&from=2025-01-06&cmp=year', '?from=2025-01-06&to=2025-06-30&cmp=year'],
		['from=2025-06-30&to=2020-01-01', '?from=2024-07-01&to=2025-06-30'],
		['p=12m&from=2026-01-01', '?p=ytd'],
		['from=2026-09-14&to=2026-12-12&cmp=prev', '?cmp=prev'],
		['p=7&from=x&cmp=y&other=z', ''],
		['prov=gemini,claude', '?prov=claude,gemini'],
		['prov=claude,chatgpt,gemini', ''],
		['g=Place:Leeds;Area:Tax|Payroll', '?g=Area:Payroll|Tax;Place:Leeds'],
		['g=Place:Whole+country', '?g=Place:Whole+country'],
		['g=Area:Nowhere&prov=openai', ''],
		['g=Area:Tax&prov=claude&cmp=prev&p=28', '?p=28&cmp=prev&prov=claude&g=Area:Tax'],
		[`show=${competitors[0]}`, `?show=${competitors[0]}`],
		[
			`show=${competitors[4]},${competitors[1]}&prov=claude&p=28`,
			`?p=28&prov=claude&show=${competitors[4]},${competitors[1]}`
		],
		[`show=${ownBrand}&cmp=prev`, '?cmp=prev'],
		['m=E&t=question&grp=Area', ''],
		['t=brand', '?t=brand'],
		['grp=Place&t=group&m=C&cmp=prev', '?cmp=prev&m=C&t=group&grp=Place'],
		[`q=${york}`, `?q=${york}`],
		[`g=Area:Tax&q=${best}&prov=claude`, `?prov=claude&q=${best}`],
		[`t=group&q=${leeds}&m=M&cmp=year`, `?cmp=year&q=${leeds}&m=M&t=group`],
		['q=nothing&g=Area:Tax', '?g=Area:Tax'],
		['t=provider&m=M', '?m=M&t=provider'],
		[`t=group&show=${competitors[0]}&m=C`, `?show=${competitors[0]}&m=C&t=group`]
	])('for %s is "%s", leaving out each key at its default', ([query, written]) => {
		expect(overviewQuery(read(query))).toBe(written);
	});
});
