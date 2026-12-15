import type { Browser, Page } from '@playwright/test';
import { downloadFrom, readCsv } from '#test/browser/downloads.ts';
import {
	cites,
	competitors,
	countedIn,
	exposes,
	fromProviders,
	groupsOf,
	inGroups,
	lastDay,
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
	await open(
		page,
		`/?from=${quarter.first}&to=${quarter.last}&prov=claude,gemini&g=Area:Accounting`
	);
	await expect(page.getByRole('button', { name: 'Print' })).toBeVisible();

	const file = await downloadFrom(page, 'Daily counts', 'CSV');

	expect(file.name).toBe('example-daily-counts-2026-01-01-to-2026-03-31.csv');
	const records = rowsOf(file.bytes);
	const answers = storedAnswers
		.filter(countedIn(quarter))
		.filter(fromProviders('claude', 'gemini'))
		.filter(inGroups(['Accounting']));
	expect(sorted(withoutIds(records))).toEqual(sorted(dailyCountsOf(answers)));
	expectOrderedWithIds(records);
	// The run by hand is among them, on its day.
	expect(records.some((r) => r[0] === '2026-03-11')).toBe(true);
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
	const administrators = await downloadFrom(page, 'Daily counts', 'CSV');
	const grace = await addTestUser(app, { name: 'Grace Hopper', password });
	const observer = await signedInElsewhere(browser, app, grace, 'sv-SE');
	const linus = await addTestUser(app, { name: 'Linus Torvalds', role: 'integrator', password });
	const integrator = await signedInElsewhere(browser, app, linus, 'en-GB');
	await open(observer, address);
	await open(integrator, address);
	await expect(observer.getByRole('heading', { level: 1 })).toHaveText('Översikt');

	const observers = await downloadFrom(observer, 'Antal per dag', 'CSV');
	const integrators = await downloadFrom(integrator, 'Daily counts', 'CSV');

	for (const theirs of [observers, integrators]) {
		expect(theirs.name).toBe(administrators.name);
		expect(theirs.bytes.equals(administrators.bytes)).toBe(true);
	}
	const answers = storedAnswers.filter(countedIn({ first: '2025-09-01', last: '2025-10-31' }));
	expect(sorted(withoutIds(rowsOf(observers.bytes)))).toEqual(sorted(dailyCountsOf(answers)));
	const figures = await downloadFrom(page, 'Figures', 'CSV');
	for (const [theirs, name] of [
		[observer, 'Siffrorna'],
		[integrator, 'Figures']
	] as const) {
		const downloaded = await downloadFrom(theirs, name, 'CSV');
		expect(downloaded.name).toBe(figures.name);
		expect(downloaded.bytes.equals(figures.bytes)).toBe(true);
	}
	await observer.context().close();
	await integrator.context().close();
});

test('the menu and its file are reached by keyboard, and pass the accessibility check in both themes', async ({
	page
}) => {
	await open(page, `/?from=${quarter.first}&to=${quarter.last}`);
	const button = page.getByRole('button', { name: 'Download' });
	await button.focus();

	await page.keyboard.press('Enter');

	const menu = page.getByRole('menu');
	await expect(menu.getByRole('menuitem').first()).toBeFocused();
	await expect(page).toBeAccessible();
	const csv = menu
		.getByRole('group', { name: 'Daily counts' })
		.getByRole('menuitem', { name: 'CSV' });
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

	test('the menu is in Swedish, and passes the accessibility check in both themes', async ({
		page
	}) => {
		await open(page, `/?from=${quarter.first}&to=${quarter.last}`);

		await page.getByRole('button', { name: 'Ladda ner' }).click();

		const menu = page.getByRole('menu');
		for (const file of ['Siffrorna', 'Antal per dag']) {
			const group = menu.getByRole('group', { name: file });
			await expect(group.getByRole('menuitem', { name: 'CSV' })).toBeVisible();
		}
		await expect(page).toBeAccessible();
	});
});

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
