import type { Page } from '@playwright/test';
import { dayAfter, daysBefore, daysFrom } from '#lib/days.ts';
import { newcombe, wilson } from '#lib/server/intervals.ts';
import { downloadFrom, readCsv, readExcel, readJson } from '#test/browser/downloads.ts';
import { numberFormats } from '#test/excel.ts';
import {
	cites,
	competitors,
	countedIn,
	exposes,
	fromProviders,
	groupsOf,
	inGroups,
	mentions,
	ownBrand,
	questions,
	storedAnswers,
	type Days,
	type StoredAnswer
} from '#test/browser/measurement.ts';
import { expect, test } from '#test/browser/signed-in.ts';

// The figures file of the Overview's Download menu, over the measurement from
// 1 July 2024 to 29 June 2026 that test/browser/measurement.ts describes, with
// the administrator signed in. The values a file should hold are reckoned
// from that description of the answers, with the margins of error by the
// methods that the interval module's own tests check against their papers.
test.use({ template: 'measurement' });

/** The Overview at the address, once the page has hydrated, so that its controls work. */
async function open(page: Page, address: string) {
	await page.goto(address, { waitUntil: 'networkidle' });
}

/** The headings of the figures, in English. */
const headings = [
	'breakdown',
	'question id',
	'question',
	'provider',
	'grouping',
	'group',
	'day',
	'tracked brand id',
	'tracked brand',
	'metric',
	'answers with a hit',
	'basis',
	'rate',
	'rate lower bound',
	'rate upper bound',
	'comparison',
	'comparison answers with a hit',
	'comparison basis',
	'comparison rate',
	'change',
	'change lower bound',
	'change upper bound',
	'clear'
];

/** The tracked brands, in the order of the settings with the own brand first. */
const trackedBrands = [ownBrand, ...competitors];

/** Each metric, in the order of the interface, with what makes an answer a hit of it of a brand. */
const metrics = [
	['exposure', exposes],
	['mention', mentions],
	['citation', cites]
] as const;

/** The groupings, with their groups, in the order of the settings. */
const groupings: [string, string[]][] = [
	['Area', ['Accounting', 'Payroll']],
	['Place', ['Leeds', 'York']]
];

/** What the values are compared with: a kind of comparison and its window. */
interface Compared {
	kind: 'year' | 'previous';
	window: Days;
}

/**
 * The cells of a value, as the file writes them: the answers with a hit and
 * the basis, the rate and its margin of error; the comparison's kind,
 * answers with a hit, basis and rate, where it has answers; and, where the
 * value has one, the change, as a difference of the rates, with its margin
 * of error and whether it is clear.
 */
function valueCells(
	now: StoredAnswer[],
	then: StoredAnswer[] | null,
	hit: (a: StoredAnswer) => boolean,
	kind: Compared['kind'] | undefined,
	withChange: boolean
): string[] {
	const [withHit, basis] = [now.filter(hit).length, now.length];
	const value =
		basis === 0
			? [withHit, basis, '', '', '']
			: [withHit, basis, withHit / basis, wilson(withHit, basis).low, wilson(withHit, basis).high];
	const none = ['', '', '', ''];
	if (then === null || then.length === 0) return [...value, ...none, ...none].map(String);
	const [thenWithHit, thenBasis] = [then.filter(hit).length, then.length];
	const compared = [kind, thenWithHit, thenBasis, thenWithHit / thenBasis];
	if (!withChange || basis === 0) return [...value, ...compared, ...none].map(String);
	const { low, high } = newcombe(withHit, basis, thenWithHit, thenBasis);
	const change = [
		withHit / basis - thenWithHit / thenBasis,
		low,
		high,
		low > 0 || high < 0 ? 1 : 0
	];
	return [...value, ...compared, ...change].map(String);
}

/**
 * The rows that the figures of the period hold, compared as given, of the
 * answers that the filter lets through, without the ids of the questions
 * and the tracked brands, each as the file writes it: the own brand's
 * values in total; of what has answers in the period or the comparison,
 * every tracked brand's, and the own brand's by question, by provider and
 * by group; and every tracked brand's daily values. Their order is not given.
 */
function figuresOf(
	period: Days,
	comparison: Compared | null,
	filter: (a: StoredAnswer) => boolean
): string[][] {
	const counted = (days: Days) => storedAnswers.filter(countedIn(days)).filter(filter);
	const inPeriod = counted(period);
	const inComparison = comparison === null ? null : counted(comparison.window);
	const answered = (pick: (a: StoredAnswer) => boolean) =>
		inPeriod.some(pick) || (inComparison?.some(pick) ?? false);
	const rows: string[][] = [];
	/** Adds the rows of each metric of the brand, of what the row is of, from the answers picked. */
	const add = (
		of: string[],
		brand: string,
		pick: (a: StoredAnswer) => boolean,
		[now, then]: readonly [StoredAnswer[], StoredAnswer[] | null] = [inPeriod, inComparison],
		withChange = true
	) => {
		for (const [metric, hitOf] of metrics) {
			rows.push([
				...of,
				brand,
				metric,
				...valueCells(
					now.filter(pick),
					then?.filter(pick) ?? null,
					hitOf(brand),
					comparison?.kind,
					withChange
				)
			]);
		}
	};
	const all = () => true;

	add(['total', '', '', '', '', ''], ownBrand, all);
	if (answered(all)) {
		for (const brand of trackedBrands) add(['brand', '', '', '', '', ''], brand, all);
	}
	for (const question of Object.values(questions)) {
		const pick = (a: StoredAnswer) => a.question === question;
		if (answered(pick)) add(['question', question, '', '', '', ''], ownBrand, pick);
	}
	for (const provider of ['claude', 'chatgpt', 'gemini']) {
		const pick = (a: StoredAnswer) => a.provider === provider;
		if (answered(pick)) add(['provider', '', provider, '', '', ''], ownBrand, pick);
	}
	for (const [grouping, groups] of groupings) {
		for (const group of [...groups, null]) {
			const pick = (a: StoredAnswer) =>
				group === null
					? !groups.some((g) => groupsOf[a.question].includes(g))
					: groupsOf[a.question].includes(group);
			if (answered(pick)) add(['group', '', '', grouping, group ?? '', ''], ownBrand, pick);
		}
	}
	// Each day's 28 days, and the comparison's day's, the same number of days earlier.
	const earlier = comparison?.kind === 'year' ? 365 : daysFrom(period.first, period.last);
	const upTo = (day: string) => counted({ first: daysBefore(day, 27), last: day });
	for (let day = period.first; day <= period.last; day = dayAfter(day)) {
		const days = [upTo(day), comparison === null ? null : upTo(daysBefore(day, earlier))] as const;
		for (const brand of trackedBrands) {
			add(['daily', '', '', '', '', day], brand, all, days, false);
		}
	}
	return rows;
}

/** A file's rows without the ids of the questions and the tracked brands. */
const withoutIds = (records: string[][]) =>
	records.map((r) => [...r.slice(0, 1), ...r.slice(2, 7), ...r.slice(8)]);

/** Rows in an order of their own, so that two lists of them can be compared. */
const sorted = (rows: string[][]) => rows.map((row) => row.join('\t')).sort();

/** A file's rows, after its headings, which it checks. */
function rowsOf(bytes: Buffer): string[][] {
	const [first, ...records] = readCsv(bytes.toString('utf8'));
	expect(first).toEqual(headings);
	return records;
}

/**
 * Checks that the rows give each question and each tracked brand one id,
 * which no other has; that the breakdowns follow each other in their order;
 * and that the daily values are oldest first, each day's tracked brands in
 * the order of the settings, and each brand's metrics in theirs.
 */
function expectOrderedWithIds(records: string[][]) {
	for (const [id, name] of [
		[1, 2],
		[7, 8]
	]) {
		const named = records.filter((r) => r[name] !== '');
		const pairs = new Set(named.map((r) => `${r[id]} ${r[name]}`));
		expect(new Set(named.map((r) => r[id])).size).toBe(pairs.size);
		expect(new Set(named.map((r) => r[name])).size).toBe(pairs.size);
		for (const r of named) expect(r[id]).toMatch(/^[0-9a-f-]{36}$/);
	}
	const breakdowns = records.map((r) => r[0]).filter((b, i, all) => b !== all[i - 1]);
	expect(breakdowns).toEqual(['total', 'brand', 'question', 'provider', 'group', 'daily']);
	const daily = records.filter((r) => r[0] === 'daily');
	expect(daily.map((r) => r[6])).toEqual(daily.map((r) => r[6]).toSorted());
	const ofADay = trackedBrands.flatMap((brand) => metrics.map(([metric]) => `${brand} ${metric}`));
	for (let i = 0; i < daily.length; i += ofADay.length) {
		expect(daily.slice(i, i + ofADay.length).map((r) => `${r[8]} ${r[9]}`)).toEqual(ofADay);
	}
}

test('the Download menu gives the figures of the period, comparison and filters that the Overview shows, as CSV, every value whatever the Overview shows at the moment', async ({
	page
}) => {
	const quarter = { first: '2026-01-01', last: '2026-03-31' };
	await open(
		page,
		`/?from=${quarter.first}&to=${quarter.last}&cmp=year&prov=claude,chatgpt&g=Area:Accounting&t=provider&m=C`
	);

	const file = await downloadFrom(page, 'Figures', 'CSV');

	expect(file.name).toBe('example-figures-2026-01-01-to-2026-03-31.csv');
	const records = rowsOf(file.bytes);
	const yearEarlier = {
		kind: 'year',
		window: { first: '2025-01-01', last: '2025-03-31' }
	} as const;
	const filter = (a: StoredAnswer) =>
		fromProviders('claude', 'chatgpt')(a) && inGroups(['Accounting'])(a);
	expect(sorted(withoutIds(records))).toEqual(sorted(figuresOf(quarter, yearEarlier, filter)));
	expectOrderedWithIds(records);
});

/** The Overview of the first quarter of 2026, compared with a year earlier, of Claude and ChatGPT in Area's Accounting. */
const comparedAddress =
	'/?from=2026-01-01&to=2026-03-31&cmp=year&prov=claude,chatgpt&g=Area:Accounting';

test('the Download menu gives the figures as Excel and as JSON too, with the values of the CSV file, and in Excel the rates and the change as percentages and the days as dates', async ({
	page
}) => {
	await open(page, comparedAddress);
	const csv = rowsOf((await downloadFrom(page, 'Figures', 'CSV')).bytes);

	const excel = await downloadFrom(page, 'Figures', 'Excel');
	const json = await downloadFrom(page, 'Figures', 'JSON');

	expect(excel.name).toBe('example-figures-2026-01-01-to-2026-03-31.xlsx');
	expect(json.name).toBe('example-figures-2026-01-01-to-2026-03-31.json');
	const sheets = await readExcel(excel.bytes);
	expect(sheets.records).toEqual([headings, ...csv]);
	expect(sheets.about[3]).toEqual([
		'Comparison',
		'Same dates a year earlier: 1 Jan\u2009–\u200931 Mar 2025'
	]);
	// The rates, their bounds, the comparison's rate, the change and its bounds, and the day of the first daily value.
	const formats = numberFormats(excel.bytes);
	const daily = csv.findIndex((r) => r[0] === 'daily') + 2;
	for (const column of ['M', 'N', 'O', 'S', 'T', 'U', 'V']) {
		expect(formats.get(`${column}2`), column).toBe('0.0%');
	}
	for (const column of ['L', 'W']) expect(formats.get(`${column}2`), column).toBe('General');
	expect(formats.get(`G${daily}`)).toBe('yyyy-mm-dd');
	const { head, records } = readJson(json.bytes);
	expect(records).toEqual([headings, ...csv]);
	expect(head).toMatchObject({
		file: 'figures',
		period: { first: '2026-01-01', last: '2026-03-31' },
		comparison: { kind: 'year', first: '2025-01-01', last: '2025-03-31' }
	});
	expect(head.columns.filter((c) => c.holds === 'rate').map((c) => c.name)).toEqual([
		'rate',
		'rate lower bound',
		'rate upper bound',
		'comparison rate',
		'change',
		'change lower bound',
		'change upper bound'
	]);
});

test.describe('in Swedish', () => {
	test.use({ locale: 'sv-SE' });

	test('the figures as Excel have their headings in Swedish, with the rates as percentages, which Excel writes with a decimal comma for a Swedish reader', async ({
		page
	}) => {
		await open(page, comparedAddress);

		const excel = await downloadFrom(page, 'Siffrorna', 'Excel');

		const sheets = await readExcel(excel.bytes);
		expect(sheets.sheets).toEqual(['Siffrorna', 'Om filen']);
		expect(sheets.records[0]).toEqual([
			'uppdelning',
			'fråge-id',
			'fråga',
			'leverantör',
			'gruppering',
			'grupp',
			'dag',
			'id för bevakat varumärke',
			'bevakat varumärke',
			'mätetal',
			'svar med träff',
			'underlag',
			'andel',
			'andelens nedre gräns',
			'andelens övre gräns',
			'jämförelse',
			'jämförelsens svar med träff',
			'jämförelsens underlag',
			'jämförelsens andel',
			'förändring',
			'förändringens nedre gräns',
			'förändringens övre gräns',
			'tydlig'
		]);
		// A number format has no decimal mark of its own: Excel writes the reader's.
		expect(numberFormats(excel.bytes).get('M2')).toBe('0.0%');
		expect(sheets.about[3]).toEqual([
			'Jämförelse',
			'Samma datum ett år tidigare: 1 jan.–31 mars 2025'
		]);
	});
});

/** The address of a download of the figures as CSV, with more of the Overview's keys. */
const downloadAddress = (keys: string) => `/download?file=figures&format=csv&${keys}`;

test('the figures compare as the Overview does by default, and leave the comparison and the change empty without one', async ({
	page
}) => {
	// A year earlier holds no answers, but the previous period does.
	const autumn = { first: '2024-09-01', last: '2024-10-31' };
	const previous = {
		kind: 'previous',
		window: { first: '2024-07-02', last: '2024-08-31' }
	} as const;

	const byDefault = await page.request.get(
		downloadAddress(`from=${autumn.first}&to=${autumn.last}`)
	);
	const none = await page.request.get(
		downloadAddress(`from=${autumn.first}&to=${autumn.last}&cmp=none`)
	);

	expect(byDefault.headers()['content-disposition']).toBe(
		`attachment; filename="example-figures-${autumn.first}-to-${autumn.last}.csv"`
	);
	const all = () => true;
	expect(sorted(withoutIds(rowsOf(await byDefault.body())))).toEqual(
		sorted(figuresOf(autumn, previous, all))
	);
	const records = rowsOf(await none.body());
	expect(sorted(withoutIds(records))).toEqual(sorted(figuresOf(autumn, null, all)));
	for (const r of records) expect(r.slice(15).join('')).toBe('');
});
