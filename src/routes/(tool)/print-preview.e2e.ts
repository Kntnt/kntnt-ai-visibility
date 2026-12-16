import type { Locator, Page } from '@playwright/test';
import { changeRecordsIn } from '#test/browser/measurement.ts';
import { a4, readPdf } from '#test/browser/pdf.ts';
import { expect, test } from '#test/browser/signed-in.ts';

// The Overview's print preview, over the measurement, whose organisation is
// Example Ltd, with the administrator signed in. These tests also run in
// Firefox and WebKit, whose layout of the pages may differ from Chromium's.
test.use({ template: 'measurement' });
// Room for the layout's wait in openPreview, and for what a test does after it.
test.describe.configure({ timeout: 60_000 });

/** The day the browser prints on, which its clock is set to, in its own time zone. */
const printedOn = new Date('2026-12-13T10:00:00');

/** Opens a page, once it has hydrated, in a browser whose clock says `printedOn`. */
async function open(page: Page, path: string) {
	await page.clock.setFixedTime(printedOn);
	await page.goto(path, { waitUntil: 'networkidle' });
}

/**
 * Waits until the preview's pages, which show one by one, are all laid out.
 * In WebKit on CI's runner, a long table takes longer than an assertion's 5 seconds.
 */
async function laidOut(pages: Locator) {
	await expect(pages).toHaveAttribute('aria-busy', 'false', { timeout: 20_000 });
}

/** Opens the print preview with the Overview's Print button, once its pages are laid out. */
async function openPreview(page: Page): Promise<Locator> {
	await page.getByRole('button', { name: 'Print', exact: true }).click();
	const preview = page.getByRole('dialog', { name: 'Print preview' });
	await laidOut(preview.getByRole('region', { name: 'The pages' }));
	return preview;
}

/** The preview's pages, each named by its number. */
const pagesOf = (preview: Locator) => preview.getByRole('group', { name: /^Page \d+ of \d+$/ });

test('the Print button shows the Overview’s pages full-screen, each with the tool’s own header and footer', async ({
	page
}) => {
	await open(page, '/?from=2026-01-01&to=2026-03-31');

	const preview = await openPreview(page);

	await expect(preview).toContainText(
		'The Overview as it prints: A4 portrait, with the tool’s own header and footer on every page.'
	);
	expect(await preview.boundingBox()).toEqual({ x: 0, y: 0, ...page.viewportSize()! });
	const pages = pagesOf(preview);
	const count = await pages.count();
	expect(count).toBeGreaterThan(1);
	for (let i = 0; i < count; i++) {
		const shown = pages.nth(i);
		await expect(shown).toHaveAccessibleName(`Page ${i + 1} of ${count}`);
		await expect(shown).toContainText('Konzilo AI Visibility · Example Ltd');
		await expect(shown).toContainText('Overview');
		await expect(shown).toContainText(
			'The tool measures what the providers’ APIs answer. A person using the ChatGPT, Claude or Gemini apps may get another answer.'
		);
		await expect(shown).toContainText('Printed 13 Dec 2026');
	}
});

/**
 * The text of the preview's pages, page by page, without the margins, which
 * repeat the header and footer. Read in the page, since Firefox crashes as
 * Playwright reads it with `allInnerTexts`.
 */
const textOf = (preview: Locator): Promise<string> =>
	preview.evaluate((element) =>
		Array.from(element.querySelectorAll<HTMLElement>('.pagedjs_page_content'))
			.map((content) => content.innerText)
			.join('\n')
	);

/** Checks that a text holds the parts given, each after the one before. */
function expectInOrder(text: string, parts: (string | RegExp)[]) {
	let from = 0;
	for (const part of parts) {
		const pattern =
			typeof part === 'string' ? new RegExp(part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) : part;
		const found = pattern.exec(text.slice(from));
		expect(
			found,
			`${String(part)} after …${text.slice(Math.max(0, from - 80), from)}`
		).not.toBeNull();
		from += found!.index + found![0].length;
	}
}

test('the pages hold the title with the filters, the cards, Over time, every table in the metric and sort shown, the change records and how to read them, in that order', async ({
	page
}) => {
	await open(page, '/?from=2026-01-01&to=2026-03-31&m=M&t=brand');
	await page
		.getByRole('group', { name: 'Competitors' })
		.getByRole('button', { name: 'Clearbook' })
		.click();
	await expect(page).toHaveURL(/show=/);
	const breakdown = page.getByRole('region', { name: 'Breakdown' });
	// The brand table by name, Z to A.
	await breakdown.getByRole('button', { name: /^Brand/ }).click();
	await breakdown.getByRole('button', { name: /^Brand/ }).click();
	await expect(breakdown.getByRole('columnheader', { name: /^Brand/ })).toHaveAttribute(
		'aria-sort',
		'descending'
	);

	const preview = await openPreview(page);

	expectInOrder(await textOf(preview), [
		'AI visibility of Example Ltd',
		/Period\s+1 Jan\s–\s31 Mar 2026/,
		/Compare with\s+Same dates a year earlier, 1 Jan\s–\s31 Mar 2025/,
		/Providers\s+All/,
		/Questions\s+All/,
		/Competitors in the charts\s+Clearbook/,
		'Exposure rate',
		'Mention rate',
		'Citation rate',
		'Over time',
		'Example Ltd',
		'Clearbook',
		'The comparison curve and the 95% interval are hidden while competitors are shown.',
		'By question · Mention rate',
		'By brand · Mention rate',
		'Tally Partners',
		'Sample & Co',
		'Northwind Ledger',
		'Harrow & Finch',
		'Fenwick Payroll',
		/Example Ltd\s+own brand/,
		'Demo Partners',
		'Clearbook',
		'Brightside Books',
		'By provider · Mention rate',
		'By group: Area · Mention rate',
		'By group: Place · Mention rate',
		'5 change records in this period',
		'How to read this report',
		'Exposure rate: the share of answers that mention or cite Example Ltd.',
		'Mention rate: the share of answers that name Example Ltd',
		'Citation rate: the share of answers with a web address or source reference',
		'±',
		'parentheses'
	]);
});

test('a table carried onto a new page is headed “(continued)”, repeats its header, and keeps at least three rows on each page', async ({
	page
}) => {
	// The exposure rate's chart as a table: a row for each of the 64 days, too many for one page.
	await open(page, '/?from=2026-01-27&to=2026-03-31');
	await page.getByRole('button', { name: 'Show as a table' }).first().click();

	const preview = await openPreview(page);

	const days = (on: Locator) =>
		on.getByRole('table').filter({ has: page.getByRole('columnheader', { name: 'Day' }) });
	const pages = await pagesOf(preview).all();
	const withDays = [];
	for (const shown of pages) if ((await days(shown).count()) > 0) withDays.push(shown);
	expect(withDays.length).toBeGreaterThan(1);
	let rows = 0;
	for (const [i, shown] of withDays.entries()) {
		const table = days(shown);
		await expect(table.getByRole('columnheader', { name: 'Day' })).toBeVisible();
		const count = await table.locator('tbody tr').count();
		expect(count).toBeGreaterThanOrEqual(3);
		rows += count;
		await expect(
			shown.getByRole('heading', { name: 'Exposure rate (continued)', exact: true })
		).toHaveCount(i === 0 ? 0 : 1);
	}
	expect(rows).toBe(64);
});

test('the preview asks to switch off the browser’s own headers and footers in Firefox and Safari, which print them over its pages, but not in Chrome', async ({
	page,
	browserName
}) => {
	await open(page, '/?from=2026-01-01&to=2026-03-31');

	const preview = await openPreview(page);

	const tip = preview.getByText(
		'In the print dialog, switch off “Headers and footers” (in Safari: “Print headers and footers”), so the browser adds no lines of its own.',
		{ exact: true }
	);
	if (browserName === 'chromium') await expect(tip).toHaveCount(0);
	else await expect(tip).toBeVisible();
});

test('the preview’s Print prints its pages, each on a sheet of A4 without margins of the browser’s own', async ({
	page,
	browserName
}) => {
	await page.addInitScript(() => {
		(window as Window & { printed?: number }).printed = 0;
		window.print = () => (window as Window & { printed?: number }).printed!++;
	});
	await open(page, '/?from=2026-01-01&to=2026-03-31');
	const preview = await openPreview(page);
	const count = await pagesOf(preview).count();
	// The first line of each page, as the preview shows it.
	const firstLines = await preview.evaluate((element) =>
		Array.from(element.querySelectorAll<HTMLElement>('.pagedjs_page_content')).map((content) =>
			content.innerText.trim().split('\n')[0].replace(/\s+/g, ' ')
		)
	);

	await preview.getByRole('button', { name: 'Print', exact: true }).click();

	expect(await page.evaluate(() => (window as Window & { printed?: number }).printed)).toBe(1);
	await expect(preview).toBeVisible();
	// Only Chromium prints a PDF, from the page as it is, the preview open.
	if (browserName !== 'chromium') return;
	const pages = await readPdf(await page.pdf({ preferCSSPageSize: true }));
	expect(pages).toHaveLength(count);
	for (const [i, { width, height, text }] of pages.entries()) {
		expect(Math.abs(width - a4.width)).toBeLessThan(2);
		expect(Math.abs(height - a4.height)).toBeLessThan(2);
		expect(text).toContain('Konzilo AI Visibility · Example Ltd');
		expect(text).toContain(`Page ${i + 1} of ${count}`);
		expect(text).toContain('Printed 13 Dec 2026');
		expect(text).toContain(firstLines[i]);
		expect(text).not.toContain('Print preview');
	}
});

test('Escape closes the preview, and gives the Overview back as it was, the focus on its Print button', async ({
	page
}) => {
	await open(page, '/?from=2026-01-01&to=2026-03-31');
	const filters = page.getByRole('region', { name: 'Filters' });

	const preview = await openPreview(page);
	await expect(preview.getByRole('button', { name: 'Print', exact: true })).toBeFocused();
	await page.keyboard.press('Escape');

	await expect(preview).toBeHidden();
	const print = page.getByRole('button', { name: 'Print', exact: true });
	await expect(print).toBeFocused();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Overview');
	await expect(filters).toBeVisible();
	await expect(page.getByRole('heading', { name: 'How to read this report' })).toBeHidden();
	await expect(print).toBeInViewport();

	// It opens again, laid out afresh.
	await print.press('Enter');
	await expect(pagesOf(page.getByRole('dialog', { name: 'Print preview' })).first()).toBeVisible();
});

test('the preview passes the accessibility check in both themes', async ({ page, browserName }) => {
	// Firefox's page crashes as axe-core reads the dialog's ariaLabelledByElements.
	test.skip(browserName === 'firefox', 'Firefox crashes as axe-core names the dialog');
	// A table carried onto new pages, and a competitor in the charts.
	await open(page, '/?from=2026-01-27&to=2026-03-31');
	await page
		.getByRole('group', { name: 'Competitors' })
		.getByRole('button', { name: 'Clearbook' })
		.click();
	await expect(page).toHaveURL(/show=/);
	await page.getByRole('button', { name: 'Show as a table' }).first().click();

	await openPreview(page);

	await expect(page).toBeAccessible();
});

test.describe('in Swedish', () => {
	test.use({ locale: 'sv-SE' });

	test('the preview, its pages, a table carried onto a new page and the change records are in Swedish', async ({
		page,
		browserName
	}) => {
		await open(page, '/?from=2026-01-27&to=2026-03-31');
		await page.getByRole('button', { name: 'Visa som tabell' }).first().click();

		await page.getByRole('button', { name: 'Skriv ut', exact: true }).click();
		const preview = page.getByRole('dialog', { name: 'Förhandsgranskning' });
		await laidOut(preview.getByRole('region', { name: 'Sidorna' }));

		await expect(preview).toHaveAccessibleDescription(
			'Översikten som den skrivs ut: A4 stående, med verktygets eget sidhuvud och egen sidfot på varje sida.'
		);
		const pages = preview.getByRole('group', { name: /^Sida \d+ av \d+$/ });
		const count = await pages.count();
		await expect(pages.first()).toHaveAccessibleName(`Sida 1 av ${count}`);
		await expect(pages.first()).toContainText('AI-synlighet för Example Ltd');
		await expect(pages.first()).toContainText('Utskriven 13 dec. 2026');
		await expect(
			preview.getByRole('heading', { name: 'Exponeringsgrad (fortsättning)', exact: true })
		).not.toHaveCount(0);
		await expect(pages.last()).toContainText('Så läser du rapporten');
		const records = changeRecordsIn({ first: '2026-01-27', last: '2026-03-31' });
		expect(records).toHaveLength(2);
		await expect(preview).toContainText('2 ändringsposter i den här perioden');
		for (const record of records) await expect(preview).toContainText(record.swedish);
		const tip = preview.getByText(
			'Stäng av ”Sidhuvuden och sidfötter” i utskriftsdialogen (i Safari: ”Skriv ut sidhuvuden och sidfötter”), så att webbläsaren inte lägger till egna rader.',
			{ exact: true }
		);
		if (browserName === 'chromium') await expect(tip).toHaveCount(0);
		else await expect(tip).toBeVisible();
	});
});
