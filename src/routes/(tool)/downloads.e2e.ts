import type { Browser, Page } from '@playwright/test';
import type { Detail } from '#lib/server/writers/table.ts';
import { downloadFrom, readCsv, readExcel, readJson, timeIn } from '#test/browser/downloads.ts';
import { card } from '#test/browser/overview.ts';
import {
	cites,
	competitors,
	countedIn,
	exposes,
	fromProviders,
	groupsOf,
	inGroups,
	kinds,
	lastDay,
	markdown,
	mentions,
	ownBrand,
	storedAnswers,
	type Days,
	type StoredAnswer
} from '#test/browser/measurement.ts';
import { expect, test } from '#test/browser/signed-in.ts';
import { newClientAddress, type App } from '#test/browser/test.ts';
import { addTestUser, signIn, type TestUser } from '#test/browser/users.ts';

// The Overview's Download menu, over the measurement from 1 July 2024 to
// 29 June 2026 that test/browser/measurement.ts describes, with the
// administrator signed in. Each test opens the Overview with an explicit
// period in its address, once the page has hydrated, and checks what a file
// holds against that description of the answers.
test.use({ template: 'measurement' });

/** The first quarter of 2026, when Claude, ChatGPT and Gemini all answered, and a run was started by hand. */
const quarter = { first: '2026-01-01', last: '2026-03-31' };

/** The answers of the first quarter of 2026 from Claude and Gemini to the questions in Area's Accounting. */
const filtered = () =>
	storedAnswers
		.filter(countedIn(quarter))
		.filter(fromProviders('claude', 'gemini'))
		.filter(inGroups(['Accounting']));

/** The address of the Overview of the first quarter of 2026, filtered as `filtered` is. */
const filteredAddress = `/?from=${quarter.first}&to=${quarter.last}&prov=claude,gemini&g=Area:Accounting`;

/** The Overview at the address, once the page has hydrated, so that its controls work. */
async function open(page: Page, address: string) {
	await page.goto(address, { waitUntil: 'networkidle' });
}

/** The headings of the daily counts, in English, with the measurement's groupings. */
const headings = [
	'day',
	'provider',
	'question id',
	'question',
	'Area',
	'Place',
	'tracked brand id',
	'tracked brand',
	'own',
	'answers',
	'mentions',
	'citations',
	'exposures'
];

/** The grouping of each of the measurement's groups. */
const groupingOf: Record<string, string> = {
	Accounting: 'Area',
	Payroll: 'Area',
	Leeds: 'Place',
	York: 'Place'
};

/** The tracked brands, in the order of the settings with the own brand first. */
const trackedBrands = [ownBrand, ...competitors];

/**
 * The rows that the daily counts of the answers hold, without the ids: for
 * each day, provider and question with answers, a row of each tracked
 * brand, as the file writes it. Their order is not given.
 */
function dailyCountsOf(answers: StoredAnswer[]): string[][] {
	const byKey = new Map<string, StoredAnswer[]>();
	for (const a of answers) {
		const key = `${a.day} ${a.provider} ${a.question}`;
		byKey.set(key, [...(byKey.get(key) ?? []), a]);
	}
	return [...byKey.values()].flatMap((those) => {
		const { day, provider, question } = those[0];
		const groupIn = (grouping: string) =>
			groupsOf[question].find((g) => groupingOf[g] === grouping) ?? '';
		return trackedBrands.map((brand) => [
			day,
			provider,
			question,
			groupIn('Area'),
			groupIn('Place'),
			brand,
			brand === ownBrand ? '1' : '0',
			String(those.length),
			String(those.filter(mentions(brand)).length),
			String(those.filter(cites(brand)).length),
			String(those.filter(exposes(brand)).length)
		]);
	});
}

/** A file's rows without the ids of the questions and the tracked brands. */
const withoutIds = (records: string[][]) =>
	records.map(([day, provider, , question, area, place, , ...rest]) => [
		day,
		provider,
		question,
		area,
		place,
		...rest
	]);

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
 * which no other has, and that they are oldest first by day, with each day,
 * provider and question's tracked brands in the order of the settings.
 */
function expectOrderedWithIds(records: string[][]) {
	for (const [id, name] of [
		[2, 3],
		[6, 7]
	]) {
		const pairs = new Set(records.map((r) => `${r[id]} ${r[name]}`));
		expect(new Set(records.map((r) => r[id])).size).toBe(pairs.size);
		expect(new Set(records.map((r) => r[name])).size).toBe(pairs.size);
		for (const r of records) expect(r[id]).toMatch(/^[0-9a-f-]{36}$/);
	}
	const days = records.map((r) => r[0]);
	expect(days).toEqual(days.toSorted());
	for (let i = 0; i < records.length; i += trackedBrands.length) {
		expect(records.slice(i, i + trackedBrands.length).map((r) => r[7])).toEqual(trackedBrands);
	}
}

test('the Download menu, beside Print, gives the daily counts of the period and filters the Overview shows, as CSV', async ({
	page
}) => {
	await open(page, filteredAddress);
	await expect(page.getByRole('button', { name: 'Print' })).toBeVisible();

	const file = await downloadFrom(page, 'Daily counts', 'CSV');

	expect(file.name).toBe('example-daily-counts-2026-01-01-to-2026-03-31.csv');
	const records = rowsOf(file.bytes);
	expect(sorted(withoutIds(records))).toEqual(sorted(dailyCountsOf(filtered())));
	expectOrderedWithIds(records);
	// The run by hand is among them, on its day.
	expect(records.some((r) => r[0] === '2026-03-11')).toBe(true);
});

/** What an Excel file of the quarter's answers from Claude and Gemini in Area's Accounting says it holds, in English. */
const aboutTheQuarter = (file: string) => [
	['Organisation', 'Example Ltd'],
	['File', file],
	['Period', '1 Jan\u2009–\u200931 Mar 2026'],
	['Comparison', 'None'],
	['Providers', 'claude and gemini'],
	['Groups', 'Area: Accounting'],
	['Questions', 'All'],
	['Time zone', 'Europe/London'],
	['Made', expect.stringMatching(/^\d{1,2} [A-Z][a-z]{2,3} \d{4}, \d\d:\d\d$/)],
	['Texts cut', 'None']
];

/** What a JSON file of the quarter's answers from Claude and Gemini in Area's Accounting says at its top. */
const headOfTheQuarter = (file: string) => ({
	version: 1,
	organisation: { slug: 'example', name: 'Example Ltd', timeZone: 'Europe/London' },
	file,
	period: quarter,
	comparison: null,
	filters: {
		providers: ['claude', 'gemini'],
		groups: [{ grouping: 'Area', group: 'Accounting' }],
		question: null
	},
	madeAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/)
});

test('the Download menu gives the daily counts as Excel and as JSON too, each with the same rows as CSV, and saying what it holds', async ({
	page
}) => {
	await open(page, filteredAddress);

	const excel = await downloadFrom(page, 'Daily counts', 'Excel');
	const json = await downloadFrom(page, 'Daily counts', 'JSON');

	expect(excel.name).toBe('example-daily-counts-2026-01-01-to-2026-03-31.xlsx');
	expect(json.name).toBe('example-daily-counts-2026-01-01-to-2026-03-31.json');
	const sheets = await readExcel(excel.bytes);
	const { head, records } = readJson(json.bytes);
	for (const [first, ...rows] of [sheets.records, records]) {
		expect(first).toEqual(headings);
		expect(sorted(withoutIds(rows))).toEqual(sorted(dailyCountsOf(filtered())));
		expectOrderedWithIds(rows);
	}
	expect(sheets.sheets).toEqual(['Daily counts', 'About this file']);
	expect(sheets.about).toEqual(aboutTheQuarter('Daily counts'));
	expect(head).toEqual({
		...headOfTheQuarter('daily-counts'),
		columns: headings.map((name, i) => ({
			name,
			holds: i === 0 ? 'day' : i >= 8 ? 'number' : 'text'
		}))
	});
});

/** The headings of the answers, in English, with the measurement's groupings and tracked brands. */
const answerHeadings = [
	'answer id',
	'day',
	'time',
	'provider',
	'model asked for',
	'model that answered',
	'effort',
	'web search',
	'country',
	'run started by',
	'ended',
	'question id',
	'question',
	'asked as',
	'Area',
	'Place',
	'text',
	'source references',
	...trackedBrands.flatMap((brand) => [`mention: ${brand}`, `citation: ${brand}`])
];

/**
 * The rows that the answers file holds of the answers, oldest first by day
 * and time, as the file writes them, without the ids of the answers and
 * the questions.
 */
function answerRowsOf(answers: StoredAnswer[]): string[][] {
	const flag = (holds: boolean) => (holds ? '1' : '0');
	return answers
		.toSorted((a, b) => a.day.localeCompare(b.day) || a.askedAt.localeCompare(b.askedAt))
		.map((a) => {
			const groupIn = (grouping: string) =>
				groupsOf[a.question].find((g) => groupingOf[g] === grouping) ?? '';
			return [
				a.day,
				a.askedAt,
				a.provider,
				a.model,
				a.model,
				// Every answer the template stores was asked with medium effort.
				'medium',
				flag(a.webSearch),
				a.country ?? '',
				a.trigger,
				a.finishReason,
				a.question,
				a.askedAs ?? a.question,
				groupIn('Area'),
				groupIn('Place'),
				a.text,
				a.sourceReferences.map((r) => r.url).join('\n'),
				...trackedBrands.flatMap((brand) => [flag(mentions(brand)(a)), flag(cites(brand)(a))])
			];
		});
}

/** The answers file's rows, after its headings, which it checks. */
function answerRowsIn(bytes: Buffer): string[][] {
	const [first, ...records] = readCsv(bytes.toString('utf8'));
	expect(first).toEqual(answerHeadings);
	return records;
}

/**
 * The rows of the answers file without the ids of the answers and the
 * questions, once it has checked that each answer has an id of its own and
 * each question one id, which no other has.
 */
function withoutAnswerIds(records: string[][]): string[][] {
	const answerIds = records.map((r) => r[0]);
	expect(new Set(answerIds).size).toBe(records.length);
	for (const id of answerIds) expect(id).toMatch(/^[0-9a-f-]{36}$/);
	const pairs = new Set(records.map((r) => `${r[11]} ${r[12]}`));
	expect(new Set(records.map((r) => r[11])).size).toBe(pairs.size);
	expect(new Set(records.map((r) => r[12])).size).toBe(pairs.size);
	return records.map(([, ...rest]) => rest.toSpliced(10, 1));
}

test('the Download menu gives the answers of the period and filters the Overview shows, as CSV, as many as its basis', async ({
	page
}) => {
	await open(page, filteredAddress);
	const answers = filtered();
	await expect(card(page, 'Exposure rate')).toContainText(`Basis: ${answers.length} answers`);

	const file = await downloadFrom(page, 'Answers', 'CSV');

	expect(file.name).toBe('example-answers-2026-01-01-to-2026-03-31.csv');
	const records = answerRowsIn(file.bytes);
	expect(records).toHaveLength(answers.length);
	expect(withoutAnswerIds(records)).toEqual(answerRowsOf(answers));
	// The run by hand's answer in Markdown is among them, whole, cut off at the length limit.
	expect(records.find((r) => r[16] === markdown)?.slice(9, 11)).toEqual(['hand', 'length']);
});

test('the Download menu gives the answers as Excel, with their times in the organisation’s time zone, and as JSON, with each hit in detail', async ({
	page
}) => {
	await open(page, filteredAddress);
	const answers = filtered();

	const excel = await downloadFrom(page, 'Answers', 'Excel');
	const json = await downloadFrom(page, 'Answers', 'JSON');

	expect(excel.name).toBe('example-answers-2026-01-01-to-2026-03-31.xlsx');
	expect(json.name).toBe('example-answers-2026-01-01-to-2026-03-31.json');
	const sheets = await readExcel(excel.bytes);
	const [excelHeadings, ...excelRecords] = sheets.records;
	expect(excelHeadings).toEqual(
		answerHeadings.map((h) => (h === 'time' ? 'time (Europe/London)' : h))
	);
	// From 29 March, London is an hour ahead of UTC.
	expect(withoutAnswerIds(excelRecords)).toEqual(
		answerRowsOf(answers).map((row) => row.with(1, timeIn('Europe/London', row[1])))
	);
	expect(excelRecords.find((r) => r[1] === '2026-01-05')?.[2]).toMatch(/^2026-01-05 12:\d\d:00$/);
	expect(excelRecords.find((r) => r[1] === '2026-03-30')?.[2]).toMatch(/^2026-03-30 13:\d\d:00$/);
	expect(sheets.about).toEqual(aboutTheQuarter('Answers'));

	const { head, rows, records } = readJson(json.bytes);
	const [jsonHeadings, ...jsonRecords] = records;
	expect(jsonHeadings).toEqual(answerHeadings);
	expect(withoutAnswerIds(jsonRecords)).toEqual(answerRowsOf(answers));
	expect(head).toMatchObject(headOfTheQuarter('answers'));
	expect(head.columns.at(-1)).toEqual({ name: 'hits', holds: 'detail' });
	// Each answer's hits, by kind and tracked brand, are those it holds.
	const inOrder = answers.toSorted(
		(a, b) => a.day.localeCompare(b.day) || a.askedAt.localeCompare(b.askedAt)
	);
	expect(
		rows.map((row) => new Set((row.hits as Detail).map((h) => `${h.kind} ${h.trackedBrand}`)))
	).toEqual(
		inOrder.map(
			(a) =>
				new Set([
					...a.mentions.map((brand) => `mention ${brand}`),
					...a.citations.map((brand) => `citation ${brand}`)
				])
		)
	);
	// A mention by the name variant found, and a citation by its domain and address.
	const both = rows.find((row) => row.text === kinds.mentionsAndCites.text)?.hits as Detail;
	expect(both).toEqual([
		{
			kind: 'mention',
			trackedBrandId: expect.stringMatching(/^[0-9a-f-]{36}$/),
			trackedBrand: ownBrand,
			nameVariant: 'Example Limited'
		},
		{
			kind: 'citation',
			trackedBrandId: both[0].trackedBrandId,
			trackedBrand: ownBrand,
			domain: 'example.com',
			address: 'https://www.example.com/offices'
		}
	]);
});

test('a download of years of answers starts at once, as a stream, gives each answer from before a correction as it was asked, and leaves out the answers before the measurement start and those awaiting analysis', async ({
	page
}) => {
	const response = await page.request.get(
		`/download?file=answers&format=csv&from=2024-01-01&to=${lastDay}`
	);

	expect(response.status()).toBe(200);
	const all: Days = { first: '2024-07-01', last: lastDay };
	expect(response.headers()).toMatchObject({
		'content-type': 'text/csv; charset=utf-8',
		'content-disposition': `attachment; filename="example-answers-${all.first}-to-${all.last}.csv"`,
		'transfer-encoding': 'chunked'
	});
	const records = withoutAnswerIds(answerRowsIn(await response.body()));
	expect(records).toEqual(answerRowsOf(storedAnswers.filter(countedIn(all))));
	expect(records.some((r) => r[0] === '2024-06-24')).toBe(false);
	expect(records.some((r) => r[0] === lastDay && r[2] === 'chatgpt')).toBe(false);
	const corrected = records.filter((r) => r[10] !== r[11]);
	expect(corrected.map((r) => [r[0], r[10], r[11]])).toEqual([
		[
			'2026-03-11',
			'Who can run the payroll for a café with ten staff in York?',
			'Who can run the payrol for a café with ten staff in York?'
		]
	]);
});

/** A page of another browser context, in the language, with a client's address of its own, and the user signed in. */
async function signedInElsewhere(
	browser: Browser,
	app: App,
	user: TestUser,
	locale: string
): Promise<Page> {
	const context = await browser.newContext({
		baseURL: app.url,
		locale,
		// Not the administrator's session, which the file's tests start with.
		storageState: { cookies: [], origins: [] },
		extraHTTPHeaders: { 'X-Forwarded-For': newClientAddress() }
	});
	const page = await context.newPage();
	await signIn(page, user.email, password);
	return page;
}

const password = 'a password long enough';

test('each CSV file is the same, byte for byte, whoever downloads it, an observer or an integrator too, in whatever language', async ({
	page,
	app,
	browser
}) => {
	const address = '/?from=2025-09-01&to=2025-10-31';
	await open(page, address);
	const grace = await addTestUser(app, { name: 'Grace Hopper', password });
	const observer = await signedInElsewhere(browser, app, grace, 'sv-SE');
	const linus = await addTestUser(app, { name: 'Linus Torvalds', role: 'integrator', password });
	const integrator = await signedInElsewhere(browser, app, linus, 'en-GB');
	await open(observer, address);
	await open(integrator, address);
	await expect(observer.getByRole('heading', { level: 1 })).toHaveText('Översikt');

	const answers = storedAnswers.filter(countedIn({ first: '2025-09-01', last: '2025-10-31' }));
	for (const [file, swedish] of [
		['Answers', 'Svaren'],
		['Figures', 'Siffrorna'],
		['Daily counts', 'Antal per dag']
	]) {
		const administrators = await downloadFrom(page, file, 'CSV');
		const observers = await downloadFrom(observer, swedish, 'CSV');
		const integrators = await downloadFrom(integrator, file, 'CSV');

		for (const theirs of [observers, integrators]) {
			expect(theirs.name, file).toBe(administrators.name);
			expect(theirs.bytes.equals(administrators.bytes), file).toBe(true);
		}
		// The figures' rows are checked in figures-file.e2e.ts.
		if (file === 'Answers') {
			expect(withoutAnswerIds(answerRowsIn(observers.bytes))).toEqual(answerRowsOf(answers));
		} else if (file === 'Daily counts') {
			expect(sorted(withoutIds(rowsOf(observers.bytes)))).toEqual(sorted(dailyCountsOf(answers)));
		}
	}
	await observer.context().close();
	await integrator.context().close();
});

test('the menu and its files are reached by keyboard, and pass the accessibility check in both themes', async ({
	page
}) => {
	await open(page, `/?from=${quarter.first}&to=${quarter.last}`);
	const button = page.getByRole('button', { name: 'Download' });
	await button.focus();
	const csvOf = (file: string) =>
		page
			.getByRole('menu')
			.getByRole('group', { name: file })
			.getByRole('menuitem', { name: 'CSV' });

	await page.keyboard.press('Enter');

	await expect(csvOf('Answers')).toBeFocused();
	await expect(page).toBeAccessible();
	const csv = csvOf('Daily counts');
	// Down the menu, item by item, to the daily counts as CSV.
	for (let i = 0; i < 10 && !(await csv.evaluate((item) => item === document.activeElement)); i++) {
		await page.keyboard.press('ArrowDown');
	}
	await expect(csv).toBeFocused();
	const [download] = await Promise.all([
		page.waitForEvent('download'),
		page.keyboard.press('Enter')
	]);
	expect(download.suggestedFilename()).toBe('example-daily-counts-2026-01-01-to-2026-03-31.csv');
});

test.describe('in Swedish', () => {
	test.use({ locale: 'sv-SE' });

	test('the menu is in Swedish, with each file in each format, and passes the accessibility check in both themes', async ({
		page
	}) => {
		await open(page, `/?from=${quarter.first}&to=${quarter.last}`);

		await page.getByRole('button', { name: 'Ladda ner' }).click();

		const menu = page.getByRole('menu');
		for (const file of ['Svaren', 'Siffrorna', 'Antal per dag']) {
			const group = menu.getByRole('group', { name: file });
			await expect(group.getByRole('menuitem')).toHaveText(['CSV', 'Excel', 'JSON']);
		}
		await expect(menu.getByRole('menuitem')).toHaveCount(9);
		await expect(page).toBeAccessible();
	});

	test('an Excel file is in Swedish, its headings and what it says it holds, but a JSON file’s keys are in English', async ({
		page
	}) => {
		await open(page, filteredAddress);

		const excel = await downloadFrom(page, 'Svaren', 'Excel');
		const json = await downloadFrom(page, 'Svaren', 'JSON');

		const sheets = await readExcel(excel.bytes);
		expect(sheets.sheets).toEqual(['Svaren', 'Om filen']);
		expect(sheets.records[0]).toEqual([
			'svars-id',
			'dag',
			'tid (Europe/London)',
			'leverantör',
			'modell som efterfrågades',
			'modell som svarade',
			'ansträngning',
			'webbsökning',
			'land',
			'körning startad av',
			'avslutades',
			'fråge-id',
			'fråga',
			'ställd som',
			'Area',
			'Place',
			'text',
			'källhänvisningar',
			...trackedBrands.flatMap((brand) => [`omnämnande: ${brand}`, `hänvisning: ${brand}`])
		]);
		expect(sheets.about).toEqual([
			['Organisation', 'Example Ltd'],
			['Fil', 'Svaren'],
			['Period', '1 jan.–31 mars 2026'],
			['Jämförelse', 'Ingen'],
			['Leverantörer', 'claude och gemini'],
			['Grupper', 'Area: Accounting'],
			['Frågor', 'Alla'],
			['Tidszon', 'Europe/London'],
			['Gjord', expect.stringMatching(/^\d{1,2} [a-zé]{3,5}\.? \d{4} \d\d:\d\d$/)],
			['Avkortade texter', 'Inga']
		]);
		expect(readJson(json.bytes).records[0]).toEqual(answerHeadings);
	});
});

test('an Excel file too long for a sheet is refused, with a toast that says so, once one has said that it is being made', async ({
	page
}) => {
	await open(page, `/?from=${quarter.first}&to=${quarter.last}`);
	const refusal =
		'The file has more than 1,048,575 rows, more than an Excel sheet holds. Choose a shorter period, or CSV.';
	// No measurement here is that long, so the server's refusal is played.
	let refuse = () => {};
	const refused = new Promise<void>((resolve) => (refuse = resolve));
	await page.route(/\/download\?.*format=xlsx/, async (route) => {
		await refused;
		await route.fulfill({ status: 422, json: { status: 422, message: refusal } });
	});
	let downloads = 0;
	page.on('download', () => downloads++);

	await page.getByRole('button', { name: 'Download' }).click();
	await page
		.getByRole('menu')
		.getByRole('group', { name: 'Answers' })
		.getByRole('menuitem', { name: 'Excel' })
		.click();

	await expect(toasts(page)).toContainText('Making the Excel file…');
	refuse();
	await expect(toasts(page)).toContainText(refusal);
	await expect(toasts(page)).not.toContainText('Making the Excel file…');
	expect(downloads).toBe(0);
});

/** The region of the page that holds its toasts. */
const toasts = (page: Page) => page.getByRole('region', { name: /^(Notifications|Aviseringar)/ });

/** The address of a download of the daily counts as CSV, with more of the Overview's keys. */
const downloadAddress = (keys: string) => `/download?file=daily-counts&format=csv&${keys}`;

test('a download of years starts at once, as a stream, and leaves out the answers before the measurement start and those awaiting analysis', async ({
	page
}) => {
	const response = await page.request.get(downloadAddress(`from=2024-01-01&to=${lastDay}`));

	expect(response.status()).toBe(200);
	const all: Days = { first: '2024-07-01', last: lastDay };
	expect(response.headers()).toMatchObject({
		'content-type': 'text/csv; charset=utf-8',
		'content-disposition': `attachment; filename="example-daily-counts-${all.first}-to-${all.last}.csv"`,
		'transfer-encoding': 'chunked'
	});
	const records = rowsOf(await response.body());
	expect(sorted(withoutIds(records))).toEqual(
		sorted(dailyCountsOf(storedAnswers.filter(countedIn(all))))
	);
	expect(records.some((r) => r[0] === '2024-06-24')).toBe(false);
	expect(records.some((r) => r[0] === lastDay && r[1] === 'chatgpt')).toBe(false);
});

test('a download falls back from a value as the Overview does', async ({ page }) => {
	const period = { first: '2025-01-06', last: '2025-01-31' };

	const response = await page.request.get(
		downloadAddress(
			`from=${period.first}&to=${period.last}&cmp=sideways&prov=claude,nobody&g=Nowhere:Else&q=no-such-question`
		)
	);

	expect(response.headers()['content-disposition']).toBe(
		`attachment; filename="example-daily-counts-${period.first}-to-${period.last}.csv"`
	);
	const records = rowsOf(await response.body());
	expect(sorted(withoutIds(records))).toEqual(
		sorted(dailyCountsOf(storedAnswers.filter(countedIn(period))))
	);
	expect(new Set(records.map((r) => r[1]))).toEqual(new Set(['claude', 'chatgpt']));
});

test('there is no download of a file or in a format that the tool does not have', async ({
	page
}) => {
	for (const keys of ['file=everything&format=csv', 'file=daily-counts&format=pdf', 'format=csv']) {
		const response = await page.request.get(`/download?${keys}`);
		expect(response.status(), keys).toBe(404);
	}
});

test.describe('signed out', () => {
	test.use({ storageState: { cookies: [], origins: [] } });

	test('a visitor is sent to sign in, and downloads nothing', async ({ page }) => {
		const address = downloadAddress(`from=${quarter.first}&to=${quarter.last}`);

		const response = await page.request.get(address, { maxRedirects: 0 });

		expect(response.status()).toBe(303);
		expect(response.headers().location).toBe(`/sign-in?to=${encodeURIComponent(address)}`);
	});
});
