import type { Page } from '@playwright/test';
import { dayBefore, daysBefore, daysFrom } from '#lib/days.ts';
import {
	countedIn,
	exposes,
	ownBrand,
	storedAnswers,
	type Days
} from '#test/browser/measurement.ts';
import { expect, test } from '#test/browser/signed-in.ts';

// The filter bar's period and comparison, over the measurement from 1 July
// 2024 to 29 June 2026 that test/browser/measurement.ts describes, with the
// administrator signed in. Each test opens the Overview with an explicit
// period in its address, once the page has hydrated, which it has when the
// browser has loaded all it needs, and counts the figures it expects in that
// description.
test.use({ template: 'measurement' });

/** Dates as the page writes a range of them in English, with thin spaces around the dash. */
const range = (first: string, last: string) => `${first}\u2009–\u2009${last}`;

/**
 * Yesterday in the organisation's time zone, the last day a period can hold,
 * which the tests of what moves with the days read from today's date.
 */
const yesterday = () =>
	dayBefore(new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' }));

/** Days as the page writes a range of them in English, as `Intl` writes it. */
const dates = (first: string, last: string) =>
	new Intl.DateTimeFormat('en-GB', {
		day: 'numeric',
		month: 'short',
		year: 'numeric',
		timeZone: 'UTC'
	}).formatRange(new Date(`${first}T00:00:00Z`), new Date(`${last}T00:00:00Z`));

/** The filter bar. */
const filters = (page: Page) => page.getByRole('region', { name: 'Filters' });

/** The heading's sentence, which says which period and comparison the page shows. */
const summary = (page: Page) => page.getByText(/^How often AI assistants/);

/** A card, by its metric's name. */
const card = (page: Page, name: string) => page.getByRole('region', { name });

/** The basis line of the exposure rate's card, for the answers counted in the days. */
function basisLine(days: Days): string {
	const answers = storedAnswers.filter(countedIn(days));
	return `Basis: ${answers.length} answers · ${answers.filter(exposes(ownBrand)).length} mention or cite`;
}

test('the first and last day choose the period, which the address, the heading and the figures follow, as days of one’s own', async ({
	page
}) => {
	await page.goto('/?from=2026-01-01&to=2026-03-31', { waitUntil: 'networkidle' });

	const first = filters(page).getByLabel('First day');
	const last = filters(page).getByLabel('Last day');
	await expect(first).toHaveValue('2026-01-01');
	await expect(last).toHaveValue('2026-03-31');
	await expect(filters(page).getByRole('button', { name: 'Custom' })).toBeVisible();

	await first.fill('2025-10-01');

	const chosen = { first: '2025-10-01', last: '2026-03-31' };
	expect(daysFrom(chosen.first, chosen.last)).toBe(182);
	await expect(page).toHaveURL(/\/\?from=2025-10-01&to=2026-03-31$/);
	await expect(summary(page)).toContainText(`${range('1 Oct 2025', '31 Mar 2026')} (182 days)`);
	await expect(card(page, 'Exposure rate')).toContainText(basisLine(chosen));
	await expect(filters(page).getByRole('button', { name: 'Custom' })).toBeVisible();

	await last.fill('2025-12-31');

	await expect(page).toHaveURL(/\/\?from=2025-10-01&to=2025-12-31$/);
	await expect(summary(page)).toContainText(`${range('1 Oct', '31 Dec 2025')} (92 days)`);
	await expect(card(page, 'Exposure rate')).toContainText(
		basisLine({ first: '2025-10-01', last: '2025-12-31' })
	);
});

test('a day before the first day with answers, or after yesterday, is moved inside those days, and a reversed range is swapped', async ({
	page
}) => {
	await page.goto('/?from=2026-01-01&to=2026-03-31', { waitUntil: 'networkidle' });

	const first = filters(page).getByLabel('First day');
	const last = filters(page).getByLabel('Last day');
	await expect(first).toHaveAttribute('min', '2024-07-01');
	await expect(last).toHaveAttribute('max', yesterday());

	await first.fill('2020-01-01');

	await expect(page).toHaveURL(/\/\?from=2024-07-01&to=2026-03-31$/);
	await expect(first).toHaveValue('2024-07-01');

	await last.fill('2099-12-31');

	await expect(page).toHaveURL(new RegExp(`/\\?from=2024-07-01&to=${yesterday()}$`));
	await expect(last).toHaveValue(yesterday());

	await page.goto('/?from=2026-01-01&to=2026-03-31', { waitUntil: 'networkidle' });
	await first.fill('2026-05-31');

	await expect(page).toHaveURL(/\/\?from=2026-03-31&to=2026-05-31$/);
	await expect(first).toHaveValue('2026-03-31');
	await expect(last).toHaveValue('2026-05-31');
	await expect(summary(page)).toContainText(`${range('31 Mar', '31 May 2026')} (62 days)`);
});

test('a day moved inside the days with answers to the day the period already has is shown as that day', async ({
	page
}) => {
	await page.goto('/?from=2024-07-01&to=2024-09-30', { waitUntil: 'networkidle' });

	const first = filters(page).getByLabel('First day');
	await first.fill('2020-01-01');

	await expect(first).toHaveValue('2024-07-01');
	await expect(page).toHaveURL(/\/\?from=2024-07-01&to=2024-09-30$/);
});

test('the menu of presets shows each preset’s days, and a preset chosen changes the address and the figures', async ({
	page
}) => {
	const last = yesterday();
	const lastDays = { first: daysBefore(last, 27), last };
	await page.goto('/?from=2026-01-01&to=2026-03-31', { waitUntil: 'networkidle' });

	await filters(page).getByRole('button', { name: 'Custom' }).click();

	const menu = page.getByRole('menu', { name: 'Period presets' });
	const items = menu.getByRole('menuitemradio');
	/** A preset's item: its name, then its days. */
	const item = (name: string, first: string) => `${name} ${dates(first, last)}`;
	await expect(items).toHaveText([
		item('Last 28 days', lastDays.first),
		item('Last 90 days', daysBefore(last, 89)),
		/^\s*This quarter/,
		/^\s*Last quarter/,
		item('Year to date', `${last.slice(0, 4)}-01-01`),
		/^\s*Last 12 months/
	]);
	await expect(menu.getByRole('menuitemradio', { checked: true })).toHaveCount(0);
	await expect(menu).toContainText(
		'Or type the first and last day: the period goes up to yesterday at most.'
	);
	await expect(page).toBeAccessible();

	await items.first().click();

	await expect(page).toHaveURL(/\/\?p=28$/);
	await expect(menu).toBeHidden();
	await expect(filters(page).getByRole('button', { name: 'Last 28 days' })).toBeVisible();
	await expect(filters(page).getByLabel('First day')).toHaveValue(lastDays.first);
	await expect(filters(page).getByLabel('Last day')).toHaveValue(last);
	await expect(summary(page)).toContainText(`${dates(lastDays.first, last)} (28 days)`);
	await expect(card(page, 'Exposure rate')).toContainText(basisLine(lastDays));

	await filters(page).getByRole('button', { name: 'Last 28 days' }).click();
	await expect(menu.getByRole('menuitemradio', { checked: true })).toHaveText(
		item('Last 28 days', lastDays.first)
	);
	await menu.getByRole('menuitemradio', { name: /^Last 90 days/ }).click();

	await expect(page).toHaveURL(/\/$/);
	await expect(filters(page).getByRole('button', { name: 'Last 90 days' })).toBeVisible();
	await expect(summary(page)).toContainText(`${dates(daysBefore(last, 89), last)} (90 days)`);
});

test('days that are a preset’s show as that preset', async ({ page }) => {
	const last = yesterday();
	await page.goto('/', { waitUntil: 'networkidle' });

	await filters(page).getByLabel('First day').fill(daysBefore(last, 27));

	await expect(page).toHaveURL(/\/\?p=28$/);
	await expect(filters(page).getByRole('button', { name: 'Last 28 days' })).toBeVisible();

	await filters(page).getByLabel('First day').fill(daysBefore(last, 28));

	await expect(page).toHaveURL(new RegExp(`/\\?from=${daysBefore(last, 28)}&to=${last}$`));
	await expect(filters(page).getByRole('button', { name: 'Custom' })).toBeVisible();
});
