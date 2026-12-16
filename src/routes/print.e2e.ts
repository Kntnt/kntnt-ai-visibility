import type { Page } from '@playwright/test';
import { a4, mm, readPdf } from '#test/browser/pdf.ts';
import { expect, test } from '#test/browser/signed-in.ts';

// Every page as it prints, with print media emulated, over the measurement,
// whose organisation is Example Ltd, with the administrator signed in unless
// a test says otherwise.
test.use({ template: 'measurement' });

/** The day the browser prints on, which its clock is set to, in its own time zone. */
const printedOn = new Date('2026-12-13T10:00:00');

/** The tool's own header and footer, which only a printout shows. */
const printedHeader = (page: Page) => page.locator('[data-print="header"]');
const printedFooter = (page: Page) => page.locator('[data-print="footer"]');

/** Opens a page, once it has hydrated, in a browser whose clock says `printedOn`. */
async function open(page: Page, path: string) {
	await page.clock.setFixedTime(printedOn);
	return page.goto(path, { waitUntil: 'networkidle' });
}

/**
 * Checks that the page shows the tool's own header and footer only when it
 * prints: the header with the tool, the organisation and the view, and the
 * footer with what the tool measures and the day it was printed. It leaves
 * the page printing.
 */
async function expectPrintedFrame(page: Page, view: string) {
	await expect(printedHeader(page)).toBeHidden();
	await expect(printedFooter(page)).toBeHidden();

	await page.emulateMedia({ media: 'print' });

	await expect(printedHeader(page)).toBeVisible();
	await expect(printedHeader(page)).toContainText('Konzilo AI Visibility');
	await expect(printedHeader(page)).toContainText('Example Ltd');
	await expect(printedHeader(page)).toContainText(view);
	await expect(printedFooter(page)).toBeVisible();
	await expect(printedFooter(page)).toContainText(
		'The tool measures what the providers’ APIs answer. A person using the ChatGPT, Claude or Gemini apps may get another answer.'
	);
	await expect(printedFooter(page)).toContainText('Printed 13 Dec 2026');
}

test.describe('signed out', () => {
	test.use({ storageState: { cookies: [], origins: [] } });

	test('sign-in prints with the tool’s own header and footer, without the theme button or the form', async ({
		page
	}) => {
		await open(page, '/sign-in');
		const theme = page.getByRole('button', { name: 'Theme: Auto' });
		const email = page.getByLabel('Email');
		const signIn = page.getByRole('button', { name: 'Sign in' });
		await expect(theme).toBeVisible();
		await expect(email).toBeVisible();

		await expectPrintedFrame(page, 'Sign in');

		await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
		await expect(theme).toBeHidden();
		await expect(email).toBeHidden();
		await expect(page.getByLabel('Password')).toBeHidden();
		await expect(signIn).toBeHidden();
	});

	test('an error page prints with the tool’s own header and footer, without the theme button', async ({
		page
	}) => {
		await open(page, '/no-such-page');
		const theme = page.getByRole('button', { name: 'Theme: Auto' });
		await expect(theme).toBeVisible();

		await expectPrintedFrame(page, 'Page not found');

		await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
		await expect(theme).toBeHidden();
	});
});

test('Settings prints with the tool’s own header and footer, every section, the settings as text and the users with their roles, without the page’s header, its menu or any control', async ({
	page
}) => {
	await open(page, '/settings');
	const menu = page.getByRole('main').getByRole('navigation', { name: 'Sections' });
	const section = (name: string) => page.getByRole('region', { name, exact: true });
	const organisation = section('Organisation');
	const schedule = section('Schedule');
	const users = section('Users');
	// On screen, the section chosen alone, the first, with its fields.
	const left = [
		page.getByRole('banner'),
		menu,
		organisation.getByRole('textbox', { name: 'Name' }),
		organisation.getByRole('combobox', { name: 'Time zone' })
	];
	for (const part of left) await expect(part).toBeVisible();
	for (const part of [schedule, users, section('Add a user')]) await expect(part).toBeHidden();
	const printed = [
		organisation.getByText('Name: Example Ltd'),
		organisation.getByText('Time zone: Europe/London'),
		organisation.getByText('Measurement start: 1 Jul 2024')
	];
	for (const part of printed) await expect(part).toBeHidden();

	await expectPrintedFrame(page, 'Settings');

	for (const part of left) await expect(part).toBeHidden();
	for (const part of printed) await expect(part).toBeVisible();
	await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
	for (const name of ['Providers', 'Tracked brands', 'Questions', 'Groupings']) {
		await expect(section(name)).toBeVisible();
	}
	await expect(organisation.getByText('example', { exact: true })).toBeVisible();
	await expect(schedule.getByText('Times a week: 5')).toBeVisible();
	await expect(schedule.getByText('Time of day: 06:00')).toBeVisible();
	await expect(schedule).toContainText(/About [\d,]+ calls a month/);
	await expect(users.getByRole('row', { name: /Ada Lovelace/ })).toContainText('Administrator');
	await expect(users.getByRole('combobox', { name: 'Role of Ada Lovelace' })).toBeHidden();
	await expect(section('Add a user')).toBeHidden();
	await expect(page.getByRole('main').getByRole('button')).toHaveCount(0);
});

test('Status prints with the tool’s own header and footer, and each of its parts, without the page’s header or Start a run', async ({
	page
}) => {
	await open(page, '/status');
	await expect(page.getByRole('banner')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Start a run' })).toBeVisible();

	await expectPrintedFrame(page, 'Status');

	await expect(page.getByRole('banner')).toBeHidden();
	await expect(page.getByRole('heading', { level: 1, name: 'Status' })).toBeVisible();
	for (const part of ['Runs', 'Failed calls', 'Analysis', /^Use in /]) {
		await expect(page.getByRole('region', { name: part, exact: true })).toBeVisible();
	}
	await expect(page.getByRole('main').getByRole('button')).toHaveCount(0);
});

test('an error page of a user signed in prints with the tool’s own header and footer, without the page’s header', async ({
	page
}) => {
	await open(page, '/no-such-page');
	await expect(page.getByRole('banner')).toBeVisible();

	await expectPrintedFrame(page, 'Page not found');

	await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
	await expect(page.getByRole('banner')).toBeHidden();
});

test('the Overview prints with the tool’s own header and footer, without the page’s header, the filter bar, the Download menu, the page’s footer, the side sheet or any control', async ({
	page
}) => {
	await open(page, '/?from=2026-01-01&to=2026-03-31');
	const exposure = page.getByRole('region', { name: 'Exposure rate' });
	const breakdown = page.getByRole('region', { name: 'Breakdown' });
	const competitors = page.getByRole('group', { name: 'Competitors' });
	const left = [
		page.getByRole('banner'),
		page.getByRole('navigation', { name: 'Views' }),
		page.getByRole('region', { name: 'Filters' }),
		page.getByRole('button', { name: 'Download' }),
		page.getByRole('contentinfo'),
		exposure.getByRole('button', { name: 'What the exposure rate means' }),
		breakdown.getByRole('group', { name: 'Metric' }),
		breakdown.getByRole('tablist', { name: 'Breakdowns' }),
		page.getByRole('button', { name: 'Show as a table' }).first(),
		competitors.getByRole('button', { name: 'Sample & Co' })
	];
	for (const part of left) await expect(part).toBeVisible();

	await expectPrintedFrame(page, 'Overview');

	for (const part of left) await expect(part).toBeHidden();
	// A printout stands on its own, so its heading says whose it is.
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('AI visibility of Example Ltd');
	await expect(exposure).toBeVisible();
	await expect(breakdown).toBeVisible();

	// The side sheet, opened on screen, prints with the page behind it, not over it.
	await page.emulateMedia({ media: 'screen' });
	await exposure.getByRole('button', { name: /^\d+ answers$/ }).click();
	await expect(page.getByRole('dialog')).toBeVisible();
	await page.emulateMedia({ media: 'print' });
	await expect(page.getByRole('dialog')).toBeHidden();
});

test('a competitor shown in the charts prints in their legend, and one hidden does not', async ({
	page
}) => {
	await open(page, '/?from=2026-01-01&to=2026-03-31');
	const competitors = page.getByRole('group', { name: 'Competitors' });
	await competitors.getByRole('button', { name: 'Clearbook' }).click();
	await expect(competitors.getByRole('button', { name: 'Clearbook' })).toHaveAttribute(
		'aria-pressed',
		'true'
	);
	await expect(page.getByRole('link', { name: 'Hide all competitors' })).toBeVisible();

	await page.emulateMedia({ media: 'print' });

	await expect(competitors.getByText('Clearbook')).toBeVisible();
	await expect(competitors.getByText('Sample & Co')).toBeHidden();
	await expect(page.getByRole('link', { name: 'Hide all competitors' })).toBeHidden();
});

/** The colours of the light theme, as the spec's table gives them. */
const light = { background: 'rgb(255, 255, 255)', text: 'rgb(10, 10, 11)' };

for (const theme of ['dark', 'auto'] as const) {
	test(`every tab of the Breakdown card prints, headed, in the light theme, with the theme ${theme}`, async ({
		page,
		app
	}) => {
		await page.context().addCookies([{ name: 'kav-theme', value: theme, url: app.url }]);
		await page.emulateMedia({ colorScheme: 'dark' });
		await open(page, '/?from=2026-01-01&to=2026-03-31&m=M');
		const breakdown = page.getByRole('region', { name: 'Breakdown' });
		await expect(page.locator('body')).not.toHaveCSS('background-color', light.background);
		await expect(breakdown.getByRole('tabpanel')).toHaveCount(1);

		await page.emulateMedia({ media: 'print', colorScheme: 'dark' });

		await expect(page.locator('body')).toHaveCSS('background-color', light.background);
		await expect(page.locator('body')).toHaveCSS('color', light.text);
		await expect(breakdown).toHaveCSS('background-color', light.background);
		const panels = breakdown.getByRole('tabpanel');
		await expect(panels).toHaveCount(4);
		await expect(panels.getByRole('heading', { level: 3 })).toHaveText([
			'By question · Mention rate',
			'By brand · Mention rate',
			'By provider · Mention rate',
			// The table of each grouping.
			'By group: Area · Mention rate',
			'By group: Place · Mention rate'
		]);
		await expect(panels.getByRole('table')).toHaveCount(5);
		for (const table of await panels.getByRole('table').all()) await expect(table).toBeVisible();
	});
}

test('a PDF that Chromium prints from the Overview is A4 portrait, numbers its pages, and repeats a long table’s header on each page', async ({
	page
}) => {
	// The exposure rate's chart as a table: a row for each of the 64 days, too many for one page,
	// and in Chromium on macOS one more than fit on the pages before the last, which keeps three.
	await open(page, '/?from=2026-01-27&to=2026-03-31');
	await page.getByRole('button', { name: 'Show as a table' }).first().click();

	const pages = await readPdf(await page.pdf({ preferCSSPageSize: true }));

	expect(pages.length).toBeGreaterThan(2);
	for (const [i, { width, height, text, textRight }] of pages.entries()) {
		expect(Math.abs(width - a4.width)).toBeLessThan(2);
		expect(Math.abs(height - a4.height)).toBeLessThan(2);
		// Nothing, such as a chart's axis, runs into the right margin.
		expect(textRight).toBeLessThanOrEqual(width - mm(14) + 1);
		expect(text).toContain(`Page ${i + 1} of ${pages.length}`);
		expect(text).toContain('Konzilo AI Visibility · Example Ltd');
		expect(text).toContain('Printed 13 Dec 2026');
	}
	// The other two charts are drawn to the paper's width: each one's time axis ends on the page,
	// with the period's last day.
	const lastDays = pages.flatMap((p) => p.pieces).filter((piece) => piece === '31 Mar');
	expect(lastDays.length).toBeGreaterThanOrEqual(2);
	// A day's row, which alone writes its interval as "from … to …".
	const day = /\d+\.\d% to \d+\.\d%/g;
	const withDays = pages.filter((p) => day.test(p.text));
	expect(withDays.length).toBeGreaterThan(1);
	for (const { text } of withDays) {
		expect(text).toContain('Day Example Ltd 95% interval Basis Same dates a year earlier');
		expect(text.match(day)!.length).toBeGreaterThanOrEqual(3);
	}
});

test.describe('in Swedish', () => {
	test.use({ locale: 'sv-SE' });

	test('the Overview prints in Swedish, its pages numbered in Swedish', async ({ page }) => {
		await open(page, '/?from=2026-01-01&to=2026-03-31');

		await page.emulateMedia({ media: 'print' });

		await expect(printedHeader(page)).toContainText('Översikt');
		await expect(printedFooter(page)).toContainText(
			'Verktyget mäter vad leverantörernas API:er svarar.'
		);
		await expect(printedFooter(page)).toContainText('Utskriven 13 dec. 2026');
		await expect(
			page.getByRole('region', { name: 'Uppdelning' }).getByRole('heading', { level: 3 })
		).toHaveText([
			'Per fråga · Exponeringsgrad',
			'Per varumärke · Exponeringsgrad',
			'Per leverantör · Exponeringsgrad',
			'Per grupp: Area · Exponeringsgrad',
			'Per grupp: Place · Exponeringsgrad'
		]);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(
			'AI-synlighet för Example Ltd'
		);
		const pages = await readPdf(await page.pdf({ preferCSSPageSize: true }));
		for (const [i, { text }] of pages.entries()) {
			expect(text).toContain(`Sida ${i + 1} av ${pages.length}`);
		}
	});
});
