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

/** The days a year earlier: 365 days before, as the glossary defines it. */
const aYearBefore = ({ first, last }: Days): Days => ({
	first: daysBefore(first, 365),
	last: daysBefore(last, 365)
});

/** The days of the same length that end the day before the days begin. */
const before = ({ first, last }: Days): Days => ({
	first: daysBefore(first, daysFrom(first, last)),
	last: dayBefore(first)
});

/** The filter bar. */
const filters = (page: Page) => page.getByRole('region', { name: 'Filters' });

/** The comparison's select. */
const comparison = (page: Page) => filters(page).getByLabel('Compare with');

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

test('the comparison shows what the fallback chooses, with its days, and says why where it steps down', async ({
	page
}) => {
	const quarter = { first: '2026-01-01', last: '2026-03-31' };
	await page.goto(`/?from=${quarter.first}&to=${quarter.last}`);

	await expect(comparison(page).getByRole('option')).toHaveText([
		'Same dates a year earlier',
		'The previous period',
		'None'
	]);
	await expect(comparison(page)).toHaveValue('year');
	const yearEarlier = aYearBefore(quarter);
	await expect(
		filters(page).getByText(dates(yearEarlier.first, yearEarlier.last), { exact: true })
	).toBeVisible();
	await expect(filters(page).getByText(/^Default:/)).toHaveCount(0);

	// A year earlier holds only answers from before the measurement start.
	const half = { first: '2025-01-06', last: '2025-06-30' };
	await page.goto(`/?from=${half.first}&to=${half.last}`);

	await expect(comparison(page)).toHaveValue('previous');
	const previous = before(half);
	await expect(
		filters(page).getByText(dates(previous.first, previous.last), { exact: true })
	).toBeVisible();
	await expect(
		filters(page).getByText('Default: no answers on the same dates a year earlier.', {
			exact: true
		})
	).toBeVisible();

	// The first quarter with answers.
	await page.goto('/?from=2024-07-01&to=2024-09-30');

	await expect(comparison(page)).toHaveValue('none');
	await expect(
		filters(page).getByText('Default: no answers a year earlier or in the previous period.', {
			exact: true
		})
	).toBeVisible();
	await expect(page).toBeAccessible();
});

test('a comparison chosen goes into the address, and the heading and the cards compare with it', async ({
	page
}) => {
	const quarter = { first: '2026-01-01', last: '2026-03-31' };
	await page.goto(`/?from=${quarter.first}&to=${quarter.last}`, { waitUntil: 'networkidle' });

	await comparison(page).selectOption('The previous period');

	await expect(page).toHaveURL(/\/\?from=2026-01-01&to=2026-03-31&cmp=prev$/);
	await expect(comparison(page)).toHaveValue('previous');
	const previous = before(quarter);
	await expect(
		filters(page).getByText(dates(previous.first, previous.last), { exact: true })
	).toBeVisible();
	await expect(summary(page)).toContainText(
		`compared with ${dates(previous.first, previous.last)}.`
	);
	await expect(card(page, 'Exposure rate')).toContainText('the previous period');

	await comparison(page).selectOption('None');

	await expect(page).toHaveURL(/\/\?from=2026-01-01&to=2026-03-31&cmp=none$/);
	await expect(summary(page)).toContainText(', with no comparison.');
	await expect(card(page, 'Exposure rate')).toContainText('No comparison');
	await expect(filters(page).getByText(dates(previous.first, previous.last))).toHaveCount(0);

	await comparison(page).selectOption('Same dates a year earlier');

	await expect(page).toHaveURL(/\/\?from=2026-01-01&to=2026-03-31&cmp=year$/);
	await expect(card(page, 'Exposure rate')).toContainText('a year earlier');
});

test('a comparison chosen with no answers says so, and a notice offers the other kind in one click where it has answers', async ({
	page
}) => {
	const half = { first: '2025-01-06', last: '2025-06-30' };
	const yearEarlier = aYearBefore(half);
	await page.goto(`/?from=${half.first}&to=${half.last}&cmp=year`, { waitUntil: 'networkidle' });

	await expect(comparison(page)).toHaveValue('year');
	await expect(
		filters(page).getByText(dates(yearEarlier.first, yearEarlier.last), { exact: true })
	).toBeVisible();
	await expect(filters(page).getByText('no answers', { exact: true })).toBeVisible();
	await expect(filters(page).getByText(/^Default:/)).toHaveCount(0);
	await expect(
		page.getByText(
			`No answers on the same dates a year earlier (${dates(yearEarlier.first, yearEarlier.last)}), so there is no change to show.`,
			{ exact: true }
		)
	).toBeVisible();
	await expect(page).toBeAccessible();

	await page.getByRole('button', { name: 'Compare with the previous period' }).click();

	await expect(page).toHaveURL(/\/\?from=2025-01-06&to=2025-06-30&cmp=prev$/);
	await expect(comparison(page)).toHaveValue('previous');
	await expect(comparison(page)).toBeFocused();
	await expect(page.getByText(/^No answers on the same dates/)).toHaveCount(0);
	await expect(card(page, 'Exposure rate')).toContainText('the previous period');
});

test('a comparison chosen with no answers offers no other kind that has none either', async ({
	page
}) => {
	await page.goto('/?from=2024-07-01&to=2024-09-30&cmp=year');

	await expect(
		page.getByText(
			`No answers on the same dates a year earlier (${dates('2023-07-02', '2023-10-01')}), so there is no change to show.`,
			{ exact: true }
		)
	).toBeVisible();
	await expect(page.getByRole('button', { name: /^Compare with/ })).toHaveCount(0);

	await page.goto('/?from=2024-07-01&to=2024-09-30&cmp=prev');

	await expect(
		page.getByText(
			`No answers in the previous period (${dates('2024-03-31', '2024-06-30')}), so there is no change to show.`,
			{ exact: true }
		)
	).toBeVisible();
	await expect(filters(page).getByText('no answers', { exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: /^Compare with/ })).toHaveCount(0);
});

test('a comparison that begins before the first day with answers says from which day it has answers', async ({
	page
}) => {
	// The previous period, which the fallback chooses, begins on 2 April 2024.
	const half = { first: '2024-10-01', last: '2025-03-31' };
	const previous = before(half);
	expect(previous.first).toBe('2024-04-02');
	await page.goto(`/?from=${half.first}&to=${half.last}`);

	await expect(comparison(page)).toHaveValue('previous');
	await expect(
		filters(page).getByText(dates(previous.first, previous.last), { exact: true })
	).toBeVisible();
	await expect(
		filters(page).getByText('answers from 1 Jul 2024 only', { exact: true })
	).toBeVisible();

	// A year earlier begins on 1 June 2024.
	await page.goto('/?from=2025-06-01&to=2025-08-31');

	await expect(comparison(page)).toHaveValue('year');
	await expect(
		filters(page).getByText(dates('2024-06-01', '2024-08-31'), { exact: true })
	).toBeVisible();
	await expect(
		filters(page).getByText('answers from 1 Jul 2024 only', { exact: true })
	).toBeVisible();

	await page.goto('/?from=2026-01-01&to=2026-03-31');

	await expect(filters(page).getByText(/^answers from/)).toHaveCount(0);
});

test.describe('by keyboard', () => {
	test('the days are chosen by typing them, with Enter or by leaving the field', async ({
		page
	}) => {
		await page.goto('/?from=2026-01-01&to=2026-03-31', { waitUntil: 'networkidle' });

		// Days whose day and month are alike, whichever of the two the browser's
		// date field takes first, and then the year.
		await filters(page).getByLabel('First day').focus();
		await page.keyboard.type('10102025');

		// The browser changes the day at every key, but nothing is chosen until Enter.
		await expect(filters(page).getByLabel('First day')).toHaveValue('2025-10-10');
		await expect(page).toHaveURL(/\/\?from=2026-01-01&to=2026-03-31$/);
		await page.keyboard.press('Enter');

		await expect(page).toHaveURL(/\/\?from=2025-10-10&to=2026-03-31$/);
		await expect(filters(page).getByLabel('First day')).toBeFocused();

		await filters(page).getByLabel('Last day').focus();
		await page.keyboard.type('12122025');
		await expect(page).toHaveURL(/\/\?from=2025-10-10&to=2026-03-31$/);
		await filters(page).getByLabel('Last day').blur();

		await expect(page).toHaveURL(/\/\?from=2025-10-10&to=2025-12-12$/);
		await expect(summary(page)).toContainText(`${range('10 Oct', '12 Dec 2025')} (64 days)`);
	});

	test('the presets, the comparison and the notice’s offer are chosen with the keys', async ({
		page
	}) => {
		await page.goto('/?from=2026-01-01&to=2026-03-31', { waitUntil: 'networkidle' });

		await filters(page).getByRole('button', { name: 'Custom' }).focus();
		await page.keyboard.press('Enter');
		const menu = page.getByRole('menu', { name: 'Period presets' });
		await expect(menu.getByRole('menuitemradio', { name: /^Last 28 days/ })).toBeFocused();
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('ArrowDown');
		await expect(menu.getByRole('menuitemradio', { name: /^This quarter/ })).toBeFocused();
		await page.keyboard.press('Enter');

		await expect(page).toHaveURL(/\/\?p=tq$/);
		await expect(menu).toBeHidden();
		await expect(filters(page).getByRole('button', { name: 'This quarter' })).toBeFocused();

		await page.goto('/?from=2026-01-01&to=2026-03-31', { waitUntil: 'networkidle' });
		// A letter chooses the option it begins, in a select that is closed.
		await comparison(page).focus();
		await page.keyboard.press('t');

		await expect(page).toHaveURL(/\/\?from=2026-01-01&to=2026-03-31&cmp=prev$/);
		await expect(comparison(page)).toHaveValue('previous');
		await expect(comparison(page)).toBeFocused();

		await page.goto('/?from=2025-01-06&to=2025-06-30&cmp=year', { waitUntil: 'networkidle' });
		await page.getByRole('button', { name: 'Compare with the previous period' }).focus();
		await page.keyboard.press('Enter');

		await expect(page).toHaveURL(/\/\?from=2025-01-06&to=2025-06-30&cmp=prev$/);
		await expect(comparison(page)).toBeFocused();
	});
});

test.describe('in Swedish', () => {
	test.use({ locale: 'sv-SE' });

	test('the period, its presets, the comparison, its lines and the notice are in Swedish', async ({
		page
	}) => {
		await page.goto('/?from=2025-01-06&to=2025-06-30&cmp=year', { waitUntil: 'networkidle' });

		const bar = page.getByRole('region', { name: 'Filter' });
		await expect(bar.getByRole('group', { name: 'Period' })).toBeVisible();
		await expect(bar.getByLabel('Första dagen')).toHaveValue('2025-01-06');
		await expect(bar.getByLabel('Sista dagen')).toHaveValue('2025-06-30');
		const select = bar.getByLabel('Jämför med');
		await expect(select.getByRole('option')).toHaveText([
			'Samma datum ett år tidigare',
			'Perioden innan',
			'Ingen'
		]);
		await expect(bar.getByText('7 jan.–30 juni 2024', { exact: true })).toBeVisible();
		await expect(bar.getByText('inga svar', { exact: true })).toBeVisible();
		await expect(
			page.getByText(
				'Inga svar på samma datum ett år tidigare (7 jan.–30 juni 2024), så det finns ingen förändring att visa.',
				{ exact: true }
			)
		).toBeVisible();
		await expect(page).toBeAccessible();

		await page.getByRole('button', { name: 'Jämför med perioden innan' }).click();

		await expect(page).toHaveURL(/\/\?from=2025-01-06&to=2025-06-30&cmp=prev$/);
		await expect(select).toHaveValue('previous');

		await page.goto('/?from=2024-10-01&to=2025-03-31', { waitUntil: 'networkidle' });

		await expect(bar.getByText('2 apr.–30 sep. 2024', { exact: true })).toBeVisible();
		await expect(bar.getByText('svar först från 1 juli 2024', { exact: true })).toBeVisible();
		await expect(
			bar.getByText('Standard: inga svar på samma datum ett år tidigare.', { exact: true })
		).toBeVisible();

		await bar.getByRole('button', { name: 'Egen period' }).click();

		const menu = page.getByRole('menu', { name: 'Snabbval för perioden' });
		await expect(menu.getByRole('menuitemradio')).toHaveText([
			/Senaste 28 dagarna/,
			/Senaste 90 dagarna/,
			/Det här kvartalet/,
			/Förra kvartalet/,
			/Hittills i år/,
			/Senaste 12 månaderna/
		]);
		await expect(menu).toContainText(
			'Eller skriv in första och sista dagen: perioden går som längst till i går.'
		);
		await expect(page).toBeAccessible();
		await menu.getByRole('menuitemradio', { name: /^Senaste 28 dagarna/ }).click();

		await expect(page).toHaveURL(/\/\?p=28$/);
		await expect(bar.getByRole('button', { name: 'Senaste 28 dagarna' })).toBeVisible();

		await page.goto('/?from=2024-07-01&to=2024-09-30');

		await expect(select).toHaveValue('none');
		await expect(
			bar.getByText('Standard: inga svar ett år tidigare eller under perioden innan.', {
				exact: true
			})
		).toBeVisible();
	});
});
