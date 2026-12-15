import type { Locator, Page } from '@playwright/test';
import { dayAfter, daysBefore } from '#lib/days.ts';
import { trackedBrand } from '#lib/server/db/schema.ts';
import {
	competitors,
	countedIn,
	exposes,
	mentions,
	ownBrand,
	storedAnswers,
	type StoredAnswer
} from '#test/browser/measurement.ts';
import { expect, test } from '#test/browser/signed-in.ts';
import type { App } from '#test/browser/test.ts';
import { interval, percent } from '#test/browser/overview.ts';

// The competitors' curves in the Overview's charts, over the measurement of
// two years that test/browser/measurement.ts describes, with the
// administrator signed in. Each test counts the figures it expects in that
// description: a day's value is the share of the answers in the 28 days up
// to that day.
test.use({ template: 'measurement' });

type Hit = (brand: string) => (a: StoredAnswer) => boolean;

/** The answers counted in the 28 days up to a day, and those of them with a hit of the brand. */
function windowUpTo(day: string, hit: Hit, brand: string) {
	const answers = storedAnswers.filter(countedIn({ first: daysBefore(day, 27), last: day }));
	return { basis: answers.length, withHit: answers.filter(hit(brand)).length };
}

/** The days from one to another, both included, oldest first. */
function daysOf(first: string, last: string): string[] {
	const days = [first];
	while (days.at(-1)! < last) days.push(dayAfter(days.at(-1)!));
	return days;
}

/** A day as the page writes it in English, such as "31 Mar 2026". */
const dateOf = (day: string) =>
	new Intl.DateTimeFormat('en-GB', {
		day: 'numeric',
		month: 'short',
		year: 'numeric',
		timeZone: 'UTC'
	}).format(new Date(`${day}T00:00:00Z`));

/** The competitors' colours, in the order of their slots, as CSS gives them in each theme. */
const colours = {
	light: ['#b57c00', '#e74d8c', '#ec4647', '#ea570c', '#008a17', '#6a4ce2', '#00997b'],
	dark: ['#d28e05', '#e35590', '#eb6263', '#e76624', '#0aac23', '#9887ef', '#00a888']
};
const rgb = (hex: string) =>
	`rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;

const quarter = { first: '2026-01-01', last: '2026-03-31' };
const metrics = ['Exposure rate', 'Mention rate', 'Citation rate'];

const overTime = (page: Page) => page.getByRole('region', { name: /^(Over time|Över tid)$/ });
const group = (page: Page) =>
	overTime(page).getByRole('group', { name: /^(Competitors|Konkurrenter)$/ });
const toggles = (page: Page) => group(page).getByRole('button');
const toggle = (page: Page, name: string) => group(page).getByRole('button', { name, exact: true });
const chart = (page: Page, name: string) => page.getByRole('figure', { name });
const curves = (figure: Locator | Page) => figure.locator('[data-mark="competitor"]');
const labels = (figure: Locator) => figure.locator('[data-mark="label"]');
const toasts = (page: Page) => page.getByRole('region', { name: /^(Notifications|Aviseringar)/ });
const hiddenNote =
	'The comparison curve and the 95% interval are hidden while competitors are shown.';
const bandNote = 'The 95% interval is hidden while competitors are shown.';
const anyNote = /hidden while competitors are shown/;

/** The key to the own brand's curve, in the legend. */
const ownKey = (page: Page) =>
	overTime(page)
		.locator('p')
		.filter({ hasText: /^\s*Example Ltd/ });

/** How a key draws its mark: the colour it fills, and how thick the edges above and below it are. */
const swatchOf = (key: Locator) =>
	key.locator('[aria-hidden="true"]').evaluate((swatch) => {
		const style = getComputedStyle(swatch);
		return { fill: style.backgroundColor, edges: style.borderTopWidth };
	});

/** The colour of a mark in a chart, as CSS gives it. */
const colourOf = (figure: Locator, mark: string, property: 'fill' | 'stroke') =>
	figure
		.locator(`[data-mark="${mark}"]`)
		.first()
		.evaluate((element, property) => getComputedStyle(element)[property], property);

/** The ids of the tracked brands, by name. */
async function idsOf(app: App): Promise<Record<string, string>> {
	const rows = await app.database.db
		.select({ id: trackedBrand.id, name: trackedBrand.name })
		.from(trackedBrand);
	return Object.fromEntries(rows.map(({ id, name }) => [name, id]));
}

/** The ids that the page's address shows, by `show`, in their order. */
const shownIn = (page: Page) => new URL(page.url()).searchParams.get('show')?.split(',') ?? [];

/** The colours of the competitors' curves in a chart, by name, as CSS gives them. */
const curveColours = (figure: Locator) =>
	curves(figure).evaluateAll((paths): Record<string, string> =>
		Object.fromEntries(
			paths.map((p) => [p.getAttribute('data-brand') ?? '', getComputedStyle(p).stroke])
		)
	);

/** Draws the page in a theme, and waits for its colours to change to the theme's. */
async function drawIn(page: Page, theme: 'light' | 'dark') {
	await page.evaluate(async (theme) => {
		document.documentElement.setAttribute('data-theme', theme);
		await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined)));
	}, theme);
}

/** The texts of the cells of a table's rows, each row's apart, with any white space as a space. */
const rowsOf = (table: Locator) =>
	table
		.getByRole('row')
		.evaluateAll((rows) =>
			rows.map((row) =>
				[...row.querySelectorAll('th, td')].map((cell) =>
					(cell as HTMLElement).innerText.replace(/\s/g, ' ').trim()
				)
			)
		);

test('the legend has the own brand first, always shown, and then a toggle for each competitor, in the order of the settings, all off', async ({
	page
}) => {
	await page.goto(`/?from=${quarter.first}&to=${quarter.last}`);

	const text = await overTime(page).innerText();
	expect(text.indexOf('Example Ltd, with its 95% interval')).toBeGreaterThan(-1);
	expect(text.indexOf('Example Ltd, with its 95% interval')).toBeLessThan(
		text.indexOf(competitors[0])
	);
	await expect(toggles(page)).toHaveText(competitors);
	for (const each of await toggles(page).all()) {
		await expect(each).toHaveAttribute('aria-pressed', 'false');
	}
	await expect(curves(page)).toHaveCount(0);
	await expect(overTime(page)).not.toContainText(anyNote);
	await expect(page).toBeAccessible();
});

test('a click on a competitor shows its curve in all three charts, in the first colour after the own brand’s, and puts it in the address; a second click hides it', async ({
	page,
	app
}) => {
	const ids = await idsOf(app);
	await page.goto(`/?from=${quarter.first}&to=${quarter.last}`, { waitUntil: 'networkidle' });

	await toggle(page, 'Clearbook').click();
	await expect(toggle(page, 'Clearbook')).toHaveAttribute('aria-pressed', 'true');
	await expect.poll(() => shownIn(page)).toEqual([ids['Clearbook']]);
	expect(new URL(page.url()).searchParams.get('from')).toBe(quarter.first);
	for (const metric of metrics) {
		await expect(curves(chart(page, metric))).toHaveCount(1);
		expect(await curveColours(chart(page, metric))).toEqual({ Clearbook: rgb(colours.light[0]) });
	}
	await expect(page).toBeAccessible();

	await toggle(page, 'Clearbook').click();
	await expect(toggle(page, 'Clearbook')).toHaveAttribute('aria-pressed', 'false');
	await expect.poll(() => shownIn(page)).toEqual([]);
	await expect(curves(page)).toHaveCount(0);
});

test('each competitor switched on takes the lowest free colour and keeps it until it is hidden, the same in all three charts, in light and dark', async ({
	page,
	app
}) => {
	const ids = await idsOf(app);
	await page.goto(`/?from=${quarter.first}&to=${quarter.last}`, { waitUntil: 'networkidle' });

	for (const [i, name] of ['Sample & Co', 'Clearbook', 'Tally Partners'].entries()) {
		await toggle(page, name).click();
		await expect(curves(chart(page, 'Citation rate'))).toHaveCount(i + 1);
	}
	// Hiding the first frees its colour, which the next one switched on takes.
	await toggle(page, 'Sample & Co').click();
	await expect(curves(chart(page, 'Citation rate'))).toHaveCount(2);
	await toggle(page, 'Demo Partners').click();
	await expect(curves(chart(page, 'Citation rate'))).toHaveCount(3);

	const slots = { 'Demo Partners': 0, Clearbook: 1, 'Tally Partners': 2 };
	for (const theme of ['light', 'dark'] as const) {
		await drawIn(page, theme);
		for (const metric of metrics) {
			expect(await curveColours(chart(page, metric)), `${metric}, ${theme}`).toEqual(
				Object.fromEntries(
					Object.entries(slots).map(([name, slot]) => [name, rgb(colours[theme][slot])])
				)
			);
		}
	}

	// The address lists them in the order of their colours, so opening it afresh gives each its colour again.
	expect(shownIn(page)).toEqual(Object.keys(slots).map((name) => ids[name]));
	await page.reload({ waitUntil: 'networkidle' });
	for (const name of Object.keys(slots)) {
		await expect(toggle(page, name)).toHaveAttribute('aria-pressed', 'true');
	}
	expect(await curveColours(chart(page, 'Mention rate'))).toEqual(
		Object.fromEntries(Object.entries(slots).map(([n, slot]) => [n, rgb(colours.light[slot])]))
	);
});

test('at most seven competitors show at once, and an eighth is refused with a toast', async ({
	page,
	app
}) => {
	const ids = await idsOf(app);
	const seven = competitors.slice(0, 7);
	await page.goto(
		`/?from=${quarter.first}&to=${quarter.last}&show=${seven.map((name) => ids[name]).join(',')}`,
		{ waitUntil: 'networkidle' }
	);
	for (const metric of metrics) {
		expect(await curveColours(chart(page, metric))).toEqual(
			Object.fromEntries(seven.map((name, slot) => [name, rgb(colours.light[slot])]))
		);
	}

	await toggle(page, competitors[7]).click();
	await expect(toasts(page)).toContainText('At most seven competitors at a time: hide one first.');
	await expect(toggle(page, competitors[7])).toHaveAttribute('aria-pressed', 'false');
	await expect(curves(chart(page, 'Exposure rate'))).toHaveCount(7);
	expect(shownIn(page)).toEqual(seven.map((name) => ids[name]));
	await expect(page).toBeAccessible();
});

test('the comparison curve and the own brand’s band are hidden while any competitor is shown, with a note, and Hide all competitors brings them back', async ({
	page,
	app
}) => {
	const ids = await idsOf(app);
	await page.goto(`/?from=${quarter.first}&to=${quarter.last}`, { waitUntil: 'networkidle' });
	await expect(page.locator('[data-mark="comparison"]')).toHaveCount(3);
	await expect(page.locator('[data-mark="band"]')).toHaveCount(3);
	await expect(page.locator('[data-mark="band-edge"]')).toHaveCount(6);
	// The key shows the own brand's curve with its band and the band's edges.
	const figure = chart(page, 'Mention rate');
	const ownColour = await colourOf(figure, 'own', 'stroke');
	await expect(ownKey(page)).toHaveText('Example Ltd, with its 95% interval');
	expect(await swatchOf(ownKey(page))).toEqual({
		fill: await colourOf(figure, 'band', 'fill'),
		edges: '1px'
	});

	await toggle(page, 'Harrow & Finch').click();
	await toggle(page, 'Northwind Ledger').click();
	await expect(curves(chart(page, 'Mention rate'))).toHaveCount(2);
	await expect(page.locator('[data-mark="comparison"]')).toHaveCount(0);
	await expect(page.locator('[data-mark="band"]')).toHaveCount(0);
	await expect(page.locator('[data-mark="band-edge"]')).toHaveCount(0);
	// The key shows the own brand's curve alone, a plain line in its colour.
	await expect(ownKey(page)).toHaveText('Example Ltd');
	expect(await swatchOf(ownKey(page))).toEqual({ fill: ownColour, edges: '0px' });
	await expect(overTime(page)).toContainText(`${hiddenNote} Hide all competitors`);
	// The key no longer names the comparison's curve.
	await expect(overTime(page).getByRole('listitem')).toHaveText(['Change record']);
	await expect(page).toBeAccessible();

	await overTime(page).getByRole('link', { name: 'Hide all competitors' }).click();
	await expect(toggles(page).first()).toBeFocused();
	await expect(curves(page)).toHaveCount(0);
	await expect(page.locator('[data-mark="comparison"]')).toHaveCount(3);
	await expect(page.locator('[data-mark="band"]')).toHaveCount(3);
	await expect(page.locator('[data-mark="band-edge"]')).toHaveCount(6);
	await expect(ownKey(page)).toHaveText('Example Ltd, with its 95% interval');
	await expect(overTime(page)).not.toContainText(anyNote);
	await expect.poll(() => shownIn(page)).toEqual([]);
	expect(new URL(page.url()).searchParams.get('to')).toBe(quarter.last);
	for (const each of await toggles(page).all()) {
		await expect(each).toHaveAttribute('aria-pressed', 'false');
	}

	// Without a comparison, there is no curve to hide, so the note names the band alone.
	await page.goto(`/?from=${quarter.first}&to=${quarter.last}&cmp=none&show=${ids['Clearbook']}`);
	await expect(curves(chart(page, 'Mention rate'))).toHaveCount(1);
	await expect(page.locator('[data-mark="band"]')).toHaveCount(0);
	await expect(ownKey(page)).toHaveText('Example Ltd');
	await expect(overTime(page)).toContainText(`${bandNote} Hide all competitors`);
	await overTime(page).getByRole('link', { name: 'Hide all competitors' }).click();
	await expect(page.locator('[data-mark="band"]')).toHaveCount(3);
	await expect(overTime(page)).not.toContainText(anyNote);
});

test('the crosshair’s tooltip lists the competitors shown, highest first, and the table has a column for each, in the order of the settings', async ({
	page,
	app
}) => {
	const ids = await idsOf(app);
	// In the second quarter of 2025, Fenwick Payroll is mentioned, and Harrow & Finch never is.
	const period = { first: '2025-04-01', last: '2025-06-30' };
	const shown = ['Harrow & Finch', 'Fenwick Payroll'];
	await page.goto(
		`/?from=${period.first}&to=${period.last}&show=${shown.map((name) => ids[name]).join(',')}`,
		{ waitUntil: 'networkidle' }
	);

	const figure = chart(page, 'Mention rate');
	await figure.getByRole('application').focus();
	const tooltip = figure.getByRole('tooltip');
	await expect(tooltip).toContainText('30 Jun 2025');
	const own = windowUpTo(period.last, mentions, ownBrand);
	const fenwick = windowUpTo(period.last, mentions, 'Fenwick Payroll');
	const harrow = windowUpTo(period.last, mentions, 'Harrow & Finch');
	expect([fenwick.withHit > 0, harrow.withHit]).toEqual([true, 0]);
	// The previous period, the 91 days before, has its last day on 31 March 2025.
	const compared = windowUpTo('2025-03-31', mentions, ownBrand);
	expect(
		(await tooltip.locator(':scope > div').allInnerTexts()).map((t) => t.replace(/\s+/g, ' '))
	).toEqual([
		'30 Jun 2025 Mention rate, the 28 days up to this day',
		`${percent(own)} Example Ltd ${interval(own)} · basis ${own.basis}`,
		`${percent(fenwick)} Fenwick Payroll`,
		`${percent(harrow)} Harrow & Finch`,
		`${percent(compared)} The previous period 31 Mar 2025 · basis ${compared.basis}`
	]);
	await expect(figure.getByRole('status')).toContainText(
		`Fenwick Payroll, ${percent(fenwick)}. Harrow & Finch, ${percent(harrow)}.`
	);

	await figure.getByRole('button', { name: 'Show as a table' }).click();
	expect(await rowsOf(figure.getByRole('table'))).toEqual([
		[
			'Day',
			'Example Ltd',
			'95% interval',
			'Basis',
			'The previous period',
			'Harrow & Finch',
			'Fenwick Payroll'
		],
		...daysOf(period.first, period.last)
			.reverse()
			.map((day, i) => {
				const now = windowUpTo(day, mentions, ownBrand);
				return [
					dateOf(day),
					percent(now),
					interval(now),
					String(now.basis),
					percent(windowUpTo(daysBefore('2025-03-31', i), mentions, ownBrand)),
					percent(windowUpTo(day, mentions, 'Harrow & Finch')),
					percent(windowUpTo(day, mentions, 'Fenwick Payroll'))
				];
			})
	]);
	await expect(page).toBeAccessible();
});

test('with one to three competitors shown, each curve has its name at its end, unless the names crowd', async ({
	page,
	app
}) => {
	const ids = await idsOf(app);
	await page.setViewportSize({ width: 1280, height: 1000 });
	const show = (period: { first: string; last: string }, names: string[]) =>
		page.goto(
			`/?from=${period.first}&to=${period.last}&show=${names.map((n) => ids[n]).join(',')}`,
			{ waitUntil: 'networkidle' }
		);

	await show(quarter, ['Clearbook']);
	for (const metric of metrics) await expect(labels(chart(page, metric))).toHaveText(['Clearbook']);

	// The name stands beside the end of its curve, at the height of the last day's value.
	const figure = chart(page, 'Exposure rate');
	await figure.getByRole('application').focus();
	const dot = await figure.locator('[data-mark="dot"]').evaluateAll((dots, colour) => {
		const found = dots.find((d) => getComputedStyle(d).fill === colour)!;
		const box = found.getBoundingClientRect();
		return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
	}, rgb(colours.light[0]));
	const label = (await labels(figure).boundingBox())!;
	expect(Math.abs(label.y + label.height / 2 - dot.y)).toBeLessThan(3);
	expect(label.x - dot.x).toBeGreaterThan(0);
	expect(label.x - dot.x).toBeLessThan(12);
	expect(
		windowUpTo(quarter.last, exposes, 'Clearbook').withHit,
		'Clearbook is exposed on the last day'
	).toBeGreaterThan(0);

	// In the second quarter of 2025, Fenwick Payroll is mentioned and Harrow & Finch is not, but
	// neither is cited, so their names would crowd in the chart of the citation rate.
	await show({ first: '2025-04-01', last: '2025-06-30' }, ['Harrow & Finch', 'Fenwick Payroll']);
	await expect(labels(chart(page, 'Mention rate'))).toHaveText([
		'Harrow & Finch',
		'Fenwick Payroll'
	]);
	await expect(labels(chart(page, 'Citation rate'))).toHaveCount(0);

	// Sample & Co and Demo Partners are always named together, so their curves are one.
	await show(quarter, ['Sample & Co', 'Demo Partners']);
	await expect(curves(chart(page, 'Mention rate'))).toHaveCount(2);
	await expect(page.locator('[data-mark="label"]')).toHaveCount(0);

	await show(quarter, ['Clearbook', 'Harrow & Finch', 'Fenwick Payroll', 'Tally Partners']);
	await expect(curves(chart(page, 'Mention rate'))).toHaveCount(4);
	await expect(page.locator('[data-mark="label"]')).toHaveCount(0);
});

test('the address keeps the competitors shown, and an invalid value of show falls back to none', async ({
	page,
	app
}) => {
	const ids = await idsOf(app);
	const days = `from=${quarter.first}&to=${quarter.last}`;
	await page.goto(`/?${days}&show=${ids['Demo Partners']}`, { waitUntil: 'networkidle' });
	await expect(toggle(page, 'Demo Partners')).toHaveAttribute('aria-pressed', 'true');
	await expect(curves(chart(page, 'Exposure rate'))).toHaveCount(1);

	for (const invalid of [
		ids[ownBrand],
		'not-an-id',
		`${ids['Clearbook']},${ids['Clearbook']}`,
		competitors.map((name) => ids[name]).join(',')
	]) {
		await page.goto(`/?${days}&show=${invalid}`, { waitUntil: 'networkidle' });
		await expect(curves(page)).toHaveCount(0);
		await expect(page.locator('[data-mark="comparison"]')).toHaveCount(3);
		for (const each of await toggles(page).all()) {
			await expect(each).toHaveAttribute('aria-pressed', 'false');
		}
		// The next choice writes the address afresh, without the invalid value.
		await toggle(page, 'Clearbook').click();
		await expect.poll(() => shownIn(page)).toEqual([ids['Clearbook']]);
	}
});

test.describe('in Swedish', () => {
	test.use({ locale: 'sv-SE' });

	test('the toggles, the toast, the note and its link are in Swedish', async ({ page, app }) => {
		const ids = await idsOf(app);
		await page.goto(
			`/?from=${quarter.first}&to=${quarter.last}&show=${competitors
				.slice(0, 7)
				.map((name) => ids[name])
				.join(',')}`,
			{ waitUntil: 'networkidle' }
		);

		await expect(toggles(page)).toHaveText(competitors);
		await expect(overTime(page)).toContainText(
			'Jämförelsekurvan och 95 %-intervallet är dolda medan konkurrenter visas. Dölj alla konkurrenter'
		);
		await expect(overTime(page)).not.toContainText('med sitt 95 %-intervall');
		await toggle(page, competitors[7]).click();
		await expect(toasts(page)).toContainText('Högst sju konkurrenter åt gången: dölj en först.');
		await expect(page).toBeAccessible();

		await overTime(page).getByRole('link', { name: 'Dölj alla konkurrenter' }).click();
		await expect(curves(page)).toHaveCount(0);
		await expect(page.locator('[data-mark="comparison"]')).toHaveCount(3);
		await expect(overTime(page)).toContainText('Example Ltd, med sitt 95 %-intervall');

		await page.goto(`/?from=${quarter.first}&to=${quarter.last}&cmp=none&show=${ids['Clearbook']}`);
		await expect(overTime(page)).toContainText(
			'Medan konkurrenter visas är 95 %-intervallet dolt. Dölj alla konkurrenter'
		);
	});
});
