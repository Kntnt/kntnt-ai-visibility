import type { Locator, Page } from '@playwright/test';
import { daysBefore } from '#lib/days.ts';
import { newcombe, wilson } from '#lib/server/intervals.ts';
import {
	cites,
	competitors,
	countedIn,
	exposes,
	fromProviders,
	groupsOf,
	mentions,
	ownBrand,
	storedAnswers,
	type Days,
	type StoredAnswer
} from '#test/browser/measurement.ts';
import { expect, test } from '#test/browser/signed-in.ts';

// The Overview's Breakdown card, over the measurement that
// test/browser/measurement.ts describes, with the administrator signed in.
// Each test counts the figures it expects in that description.
test.use({ template: 'measurement' });

/** The first quarter of 2026, compared with that of 2025, in which Gemini did not answer. */
const quarter = { first: '2026-01-01', last: '2026-03-31' };

/** The days a year earlier: 365 days before, as the glossary defines it. */
const aYearBefore = ({ first, last }: Days): Days => ({
	first: daysBefore(first, 365),
	last: daysBefore(last, 365)
});

/** The Overview of the days, once the page has hydrated, so that its controls work, with more in its address. */
async function open(page: Page, { first, last }: Days, more = '') {
	await page.goto(`/?from=${first}&to=${last}${more}`, { waitUntil: 'networkidle' });
}

/** The metrics, each with its switch's label, what counts as a hit of it, and its name. */
const metrics = [
	{ label: 'Exposure', hit: exposes, name: 'Exposure rate', verb: 'mention or cite' },
	{ label: 'Mention', hit: mentions, name: 'Mention rate', verb: 'mention' },
	{ label: 'Citation', hit: cites, name: 'Citation rate', verb: 'cite' }
] as const;

/** The card, in either language. */
const card = (page: Page) => page.getByRole('region', { name: /^(Breakdown|Uppdelning)$/ });

/** A button of the metric switch, by its label. */
const metricButton = (page: Page, label: string) =>
	card(page).getByRole('group', { name: 'Metric' }).getByRole('button', { name: label });

/** A button of the group table's switch of groupings, by the grouping's name. */
const groupingButton = (page: Page, grouping: string) =>
	card(page).getByRole('group', { name: 'Grouping' }).getByRole('button', { name: grouping });

/** The table of the tab shown. */
const table = (page: Page) => card(page).getByRole('tabpanel').getByRole('table');

/** The rows of the table shown. */
const rows = (page: Page) => table(page).locator('tbody tr');

/** The button in a column's header, by the start of its name. */
const sortButton = (page: Page, column: string) =>
	table(page)
		.getByRole('columnheader', { name: new RegExp(`^${column}`) })
		.getByRole('button');

/** A share as the page writes it in English, such as "42.7%". */
const percent = (share: number) => `${(100 * share).toFixed(1)}%`;

/** A number of points as the page writes it in English, with its sign. */
function points(value: number): string {
	if (Math.abs(value) < 0.05) return '0.0';
	return `${value > 0 ? '+' : '−'}${Math.abs(value).toFixed(1)}`;
}

/** Of these answers and those of the comparison, those with a hit, and whether their change is clear. */
function counted(now: StoredAnswer[], then: StoredAnswer[], hit: (a: StoredAnswer) => boolean) {
	const k = now.filter(hit).length;
	const k0 = then.filter(hit).length;
	const change =
		now.length === 0 || then.length === 0
			? null
			: {
					points: 100 * (k / now.length - k0 / then.length),
					...newcombe(k, now.length, k0, then.length)
				};
	return {
		k,
		n: now.length,
		k0,
		n0: then.length,
		change,
		clear: !!change && (change.low > 0 || change.high < 0)
	};
}

/**
 * What a row writes in its columns after the name: the answers with a hit,
 * the basis, the share, its interval, the comparison's share and the change.
 */
function figures(now: StoredAnswer[], then: StoredAnswer[], hit: (a: StoredAnswer) => boolean) {
	const { k, n, k0, n0, change, clear } = counted(now, then, hit);
	if (n === 0) return ['–', '–', '–', '–', n0 === 0 ? '–' : percent(k0 / n0), '–'];
	const { low, high } = wilson(k, n);
	let changed = '–';
	if (change !== null) {
		const arrow = Math.abs(change.points) < 0.05 ? '→' : change.points > 0 ? '▲' : '▼';
		const text = `${arrow} ${points(change.points)} pp`;
		changed = clear ? text : `(${text})`;
	}
	return [
		String(k),
		String(n),
		percent(k / n),
		`${percent(low)} – ${percent(high)}`,
		n0 === 0 ? '–' : percent(k0 / n0),
		changed
	];
}

/** The answers counted in the days, and in the days a year earlier. */
function answersIn(days: Days) {
	return {
		now: storedAnswers.filter(countedIn(days)),
		then: storedAnswers.filter(countedIn(aYearBefore(days)))
	};
}

/** Checks that the table shown has these rows, each by its name and then its figures. */
async function expectRows(page: Page, expected: { name: string | RegExp; figures: string[] }[]) {
	await expect(rows(page)).toHaveCount(expected.length);
	for (const [i, { name, figures }] of expected.entries()) {
		const cells = rows(page).nth(i).getByRole('cell');
		await expect(cells.first()).toContainText(name);
		await expect(cells).toHaveText([/.*/, ...figures]);
	}
}

/** The names in the first column of the table shown, in order. */
const names = (page: Page) => rows(page).locator('td:first-child');

test('the card is headed Breakdown, with a text that names the metric and the own brand, and shows exposure by question at first', async ({
	page
}) => {
	await open(page, quarter);

	await expect(card(page).getByRole('heading', { level: 2 })).toHaveText('Breakdown');
	await expect(card(page)).toContainText(
		'Exposure rate of Example Ltd, and in the brand table of every tracked brand. Click a count to see the answers behind it.'
	);
	await expect(metricButton(page, 'Exposure')).toHaveAttribute('aria-pressed', 'true');
	await expect(card(page).getByRole('tab')).toHaveText([
		'By question',
		'By brand',
		'By provider',
		'By group'
	]);
	await expect(card(page).getByRole('tab', { name: 'By question' })).toHaveAttribute(
		'aria-selected',
		'true'
	);
	await expect(table(page).getByRole('columnheader')).toHaveText([
		'Question',
		'Answers with a hit',
		'Basis',
		'Share',
		'95% interval',
		'Comparison',
		'Change'
	]);
	await expect(card(page)).toContainText(
		'Share: the answers with a hit divided by the basis, each answer counted once.'
	);

	await metricButton(page, 'Citation').click();
	await expect(card(page)).toContainText('Citation rate of Example Ltd, and in the brand table');
});

test('the brand table holds every tracked brand’s figures for each metric, the own brand first and marked', async ({
	page
}) => {
	await open(page, quarter, '&t=brand');
	const { now, then } = answersIn(quarter);

	for (const { label, hit } of metrics) {
		await metricButton(page, label).click();
		await expect(metricButton(page, label)).toHaveAttribute('aria-pressed', 'true');
		await expectRows(
			page,
			[ownBrand, ...competitors].map((brand) => ({
				name: brand,
				figures: figures(now, then, hit(brand))
			}))
		);
	}

	const own = rows(page).first();
	await expect(own.getByRole('cell').first()).toHaveText(/^Example Ltd\s*own brand$/);
	await expect(own).toHaveCSS('background-color', 'rgb(243, 248, 254)');
	await expect(own.getByRole('cell').first()).toHaveCSS(
		'box-shadow',
		/rgb\(37, 125, 224\) 3px 0px 0px 0px inset$/
	);
	await expect(rows(page).nth(1)).not.toHaveCSS('background-color', 'rgb(243, 248, 254)');
});

test('only the own brand’s change is coloured: a competitor’s clear change is in plain text', async ({
	page
}) => {
	await open(page, quarter, '&t=brand');
	const { now, then } = answersIn(quarter);

	const ownChange = counted(now, then, exposes(ownBrand));
	expect(ownChange.clear && ownChange.change!.points > 0).toBe(true);
	await expect(rows(page).first().getByRole('cell').last().getByRole('button')).toHaveCSS(
		'color',
		'rgb(27, 100, 190)'
	);
	const clearCompetitors = competitors.filter((b) => counted(now, then, exposes(b)).clear);
	expect(clearCompetitors.length).toBeGreaterThan(0);
	for (const brand of clearCompetitors) {
		const changed = rows(page)
			.filter({ has: page.getByRole('cell', { name: brand }) })
			.getByRole('cell')
			.last()
			.getByRole('button');
		await expect(changed).toHaveCSS('color', 'rgb(10, 10, 11)');
		await expect(changed).toHaveCSS('font-weight', '500');
	}
});

test('the provider table holds the providers chosen in the order of the settings, and the group table each group of the grouping chosen, adding up to the total', async ({
	page
}) => {
	await open(page, quarter);
	const { now, then } = answersIn(quarter);

	await card(page).getByRole('tab', { name: 'By provider' }).click();
	await expect(table(page).getByRole('columnheader').first()).toHaveText('Provider');
	for (const { label, hit } of metrics) {
		await metricButton(page, label).click();
		await expectRows(
			page,
			(['claude', 'chatgpt', 'gemini'] as const).map((provider) => ({
				name: { claude: 'Claude', chatgpt: 'ChatGPT', gemini: 'Gemini' }[provider],
				figures: figures(
					now.filter(fromProviders(provider)),
					then.filter(fromProviders(provider)),
					hit(ownBrand)
				)
			}))
		);
	}
	await expect(rows(page).nth(1).getByRole('cell').first()).toHaveText(
		/^ChatGPT\s*gpt-6\.2-astra\s*$/
	);

	await card(page).getByRole('tab', { name: 'By group' }).click();
	await metricButton(page, 'Exposure').click();
	const inGroup = (groups: string[]) => (a: StoredAnswer) =>
		groups.some((g) => groupsOf[a.question].includes(g));
	for (const [grouping, groups] of [
		['Area', ['Accounting', 'Payroll']],
		['Place', ['Leeds', 'York']]
	] as const) {
		if (grouping === 'Place') await groupingButton(page, 'Place').click();
		await expect(groupingButton(page, grouping)).toHaveAttribute('aria-pressed', 'true');
		await expect(table(page).getByRole('columnheader').first()).toHaveText(grouping);
		const none = (a: StoredAnswer) => !inGroup([...groups])(a);
		await expectRows(page, [
			...groups.map((group) => ({
				name: group,
				figures: figures(
					now.filter(inGroup([group])),
					then.filter(inGroup([group])),
					exposes(ownBrand)
				)
			})),
			{ name: 'No group', figures: figures(now.filter(none), then.filter(none), exposes(ownBrand)) }
		]);
		const bases = await rows(page).locator('td:nth-child(3)').allTextContents();
		expect(bases.reduce((sum, basis) => sum + Number(basis), 0)).toBe(now.length);
		await expect(rows(page).last().getByRole('cell').first()).toHaveCSS(
			'color',
			'rgb(113, 113, 122)'
		);
	}
});

test('the provider table names the models that answered in the period, the first until and the next from the day it took over', async ({
	page
}) => {
	await open(page, { first: '2025-12-01', last: '2026-01-31' }, '&t=provider');

	await expect(rows(page).nth(1).getByRole('cell').first()).toHaveText(
		/^ChatGPT\s*gpt-6\.1\s*until 29 Dec\s*gpt-6\.2-astra\s*from 5 Jan\s*$/
	);
	await expect(rows(page).first().getByRole('cell').first()).toHaveText(
		/^Claude\s*claude-sonnet-5-5\s*$/
	);
});

test('the rows are only for what has answers in the period or in the comparison, and a table without any says so', async ({
	page
}) => {
	// Before Gemini answered, but compared with the previous period, when it did not either.
	await open(page, { first: '2025-03-03', last: '2025-03-31' }, '&cmp=prev&t=provider');
	await expect(names(page)).toHaveText([/^Claude/, /^ChatGPT/]);

	// No answers in February 2025, nor in the previous period's January days that it is compared with.
	await open(page, { first: '2025-02-01', last: '2025-02-28' }, '&cmp=none');
	for (const tab of ['By question', 'By brand', 'By provider', 'By group']) {
		await card(page).getByRole('tab', { name: tab }).click();
		await expect(card(page).getByRole('tabpanel')).toContainText(
			'No answers in the period or in the comparison, so the table has no rows.'
		);
	}
});

test('each count opens the side sheet with exactly its answers, and the row in a pill', async ({
	page
}) => {
	await open(page, quarter, '&t=brand');
	const { now } = answersIn(quarter);
	const sheet = page.getByRole('dialog');
	const pills = sheet.getByRole('list', { name: 'What picked the answers' }).getByRole('listitem');
	const items = sheet.getByRole('list', { name: 'Answers', exact: true }).locator('> li');

	// A competitor's answers with a hit, by brand.
	await metricButton(page, 'Citation').click();
	const cited = now.filter(cites('Sample & Co'));
	expect(cited.length).toBeLessThanOrEqual(25);
	await rows(page)
		.nth(1)
		.getByRole('button', { name: String(cited.length), exact: true })
		.first()
		.click();
	await expect(sheet).toHaveAccessibleName('Answers that cite Sample & Co');
	await expect(sheet).toHaveAccessibleDescription(
		`Citation rate · ${cited.length} answers, newest first`
	);
	await expect(pills).toHaveText(['Brand: Sample & Co', '1 Jan – 31 Mar 2026']);
	await expect(items).toHaveCount(cited.length);
	await page.keyboard.press('Escape');
	await expect(sheet).toBeHidden();

	// The basis of a provider's row.
	await card(page).getByRole('tab', { name: 'By provider' }).click();
	const gemini = now.filter(fromProviders('gemini'));
	await rows(page)
		.nth(2)
		.getByRole('button', { name: String(gemini.length), exact: true })
		.click();
	await expect(sheet).toHaveAccessibleName('All answers in the basis');
	await expect(sheet).toHaveAccessibleDescription(
		`Citation rate · ${gemini.length} answers, newest first`
	);
	await expect(pills).toHaveText(['Provider: Gemini', '1 Jan – 31 Mar 2026']);
	await expect(items).toHaveCount(25);
	await expect(items.filter({ hasText: /· (Claude|ChatGPT|claude|chatgpt) ·/ })).toHaveCount(0);
	await page.keyboard.press('Escape');

	// The own brand's answers with a hit in no group of a grouping.
	await card(page).getByRole('tab', { name: 'By group' }).click();
	await groupingButton(page, 'Place').click();
	const noPlace = now.filter(
		(a) => !groupsOf[a.question].some((g) => ['Leeds', 'York'].includes(g))
	);
	const citedNoPlace = noPlace.filter(cites(ownBrand));
	expect(citedNoPlace.length).toBeLessThanOrEqual(25);
	await rows(page).last().getByRole('cell').nth(1).getByRole('button').click();
	await expect(sheet).toHaveAccessibleName('Answers that cite Example Ltd');
	await expect(pills).toHaveText(['Place: no group', '1 Jan – 31 Mar 2026']);
	await expect(items).toHaveCount(citedNoPlace.length);
});

test('sorting by one column and then another keeps the first order among equal values, empty values go last, and each tab keeps its own sort', async ({
	page
}) => {
	await open(page, quarter);
	const { now, then } = answersIn(quarter);
	const brands = [ownBrand, ...competitors];
	const shareOf = (brand: string) => now.filter(mentions(brand)).length;

	await card(page).getByRole('tab', { name: 'By brand' }).click();
	await metricButton(page, 'Mention').click();
	// The first click sorts a number descending, stably from the order of the settings.
	await sortButton(page, 'Share').click();
	const byShare = [...brands].sort((a, b) => shareOf(b) - shareOf(a));
	await expect(names(page)).toHaveText(
		byShare.map((b) => new RegExp(`^${b.replace(/[&]/g, '\\$&')}`))
	);
	await expect(table(page).getByRole('columnheader', { name: /^Share/ })).toHaveAttribute(
		'aria-sort',
		'descending'
	);

	// The comparison's shares, highest first, those equal in the order by share.
	const comparisonOf = (brand: string) => then.filter(mentions(brand)).length;
	await sortButton(page, 'Comparison').click();
	const byComparison = [...byShare].sort((a, b) => comparisonOf(b) - comparisonOf(a));
	await expect(names(page)).toHaveText(byComparison.map((b) => new RegExp(`^${b}`)));

	// The basis is the same for every brand, so the order stays.
	await sortButton(page, 'Basis').click();
	await expect(names(page)).toHaveText(byComparison.map((b) => new RegExp(`^${b}`)));

	// The name ascending first, and a second click reverses it.
	await sortButton(page, 'Brand').click();
	const byName = [...brands].sort((a, b) => a.localeCompare(b, 'en-GB'));
	await expect(names(page)).toHaveText(byName.map((b) => new RegExp(`^${b}`)));
	await sortButton(page, 'Brand').click();
	await expect(names(page)).toHaveText([...byName].reverse().map((b) => new RegExp(`^${b}`)));
	await expect(table(page).getByRole('columnheader', { name: /^Brand/ })).toHaveAttribute(
		'aria-sort',
		'descending'
	);

	// Gemini has no comparison, so it sorts last either way.
	await card(page).getByRole('tab', { name: 'By provider' }).click();
	await expect(
		table(page).getByRole('columnheader', { name: /^Brand|^Provider/ })
	).not.toHaveAttribute('aria-sort');
	await expect(names(page)).toHaveText([/^Claude/, /^ChatGPT/, /^Gemini/]);
	await sortButton(page, 'Comparison').click();
	await expect(names(page).last()).toHaveText(/^Gemini/);
	await sortButton(page, 'Comparison').click();
	await expect(names(page).last()).toHaveText(/^Gemini/);
	await expect(table(page).getByRole('columnheader', { name: /^Comparison/ })).toHaveAttribute(
		'aria-sort',
		'ascending'
	);

	// The brand table kept its own sort.
	await card(page).getByRole('tab', { name: 'By brand' }).click();
	await expect(names(page)).toHaveText([...byName].reverse().map((b) => new RegExp(`^${b}`)));
});

test('the address keeps the metric, the tab and the grouping, each left out at its default, and arrow keys move between the tabs', async ({
	page
}) => {
	await open(page, quarter);
	const here = `/?from=${quarter.first}&to=${quarter.last}`;

	await metricButton(page, 'Mention').click();
	await expect(page).toHaveURL(new RegExp(`${escape(here)}&m=M$`));
	await card(page).getByRole('tab', { name: 'By group' }).click();
	await groupingButton(page, 'Place').click();
	await expect(page).toHaveURL(new RegExp(`${escape(here)}&m=M&t=group&grp=Place$`));

	await page.reload({ waitUntil: 'networkidle' });
	await expect(metricButton(page, 'Mention')).toHaveAttribute('aria-pressed', 'true');
	await expect(card(page).getByRole('tab', { name: 'By group' })).toHaveAttribute(
		'aria-selected',
		'true'
	);
	await expect(groupingButton(page, 'Place')).toHaveAttribute('aria-pressed', 'true');
	await expect(card(page)).toContainText('Mention rate of Example Ltd');

	await groupingButton(page, 'Area').click();
	await metricButton(page, 'Exposure').click();
	await expect(page).toHaveURL(new RegExp(`${escape(here)}&t=group$`));

	await card(page).getByRole('tab', { name: 'By group' }).focus();
	await page.keyboard.press('ArrowLeft');
	await expect(card(page).getByRole('tab', { name: 'By provider' })).toBeFocused();
	await expect(card(page).getByRole('tab', { name: 'By provider' })).toHaveAttribute(
		'aria-selected',
		'true'
	);
	await expect(page).toHaveURL(new RegExp(`${escape(here)}&t=provider$`));
	await page.keyboard.press('ArrowLeft');
	await expect(page).toHaveURL(new RegExp(`${escape(here)}&t=brand$`));
	await page.keyboard.press('ArrowLeft');
	await expect(card(page).getByRole('tab', { name: 'By question' })).toHaveAttribute(
		'aria-selected',
		'true'
	);
	await expect(page).toHaveURL(new RegExp(`${escape(here)}$`));
});

/** Text as a pattern that matches it alone. */
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The tooltip of what shows one on focus, once no other shows. */
async function tooltipOf(page: Page, target: Locator): Promise<Locator> {
	await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
	await expect(page.getByRole('tooltip')).toHaveCount(0);
	await target.focus();
	return page.getByRole('tooltip');
}

test('each header explains its column in a tooltip, which shows on keyboard focus', async ({
	page
}) => {
	await open(page, quarter, '&t=brand');

	await expect(await tooltipOf(page, sortButton(page, 'Answers with a hit'))).toHaveText(
		'The answers in the basis that mention or cite the row’s brand.'
	);
	await expect(await tooltipOf(page, sortButton(page, 'Basis'))).toHaveText(
		'The answers counted in the period, which the share rests on.'
	);
	await expect(await tooltipOf(page, sortButton(page, '95% interval'))).toHaveText(
		'Wilson’s 95% interval of the share. It sorts by its lower bound.'
	);
	await expect(await tooltipOf(page, sortButton(page, 'Comparison'))).toHaveText(
		'The share in the comparison: Same dates a year earlier, 1 Jan\u2009–\u200931 Mar 2025.'
	);
	await card(page).getByRole('tab', { name: 'By provider' }).click();
	await expect(await tooltipOf(page, sortButton(page, 'Answers with a hit'))).toHaveText(
		'The answers in the basis that mention or cite Example Ltd.'
	);
	await card(page).getByRole('tab', { name: 'By question' }).click();
	await expect(await tooltipOf(page, sortButton(page, 'Question'))).toHaveText(
		'Each question with answers in the period or in the comparison, with its groups, each of which shows only the questions in it.'
	);
	await expect(page).toBeAccessible();
});

test('at phone width, the tables scroll sideways inside the card, and the page passes the accessibility check', async ({
	page
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await open(page, quarter);

	const scroller = table(page).locator('xpath=..');
	const { scrollWidth, clientWidth } = await scroller.evaluate((element) => ({
		scrollWidth: element.scrollWidth,
		clientWidth: element.clientWidth
	}));
	expect(scrollWidth).toBeGreaterThan(clientWidth);
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
	await expect(page).toBeAccessible();

	for (const tab of ['By brand', 'By provider', 'By group']) {
		await card(page).getByRole('tab', { name: tab }).click();
		await expect(page).toBeAccessible();
	}
});

test.describe('in Swedish', () => {
	test.use({ locale: 'sv-SE' });

	test('the card, its switches, tabs, columns, rows and pills are in Swedish, with numbers as Swedish writes them', async ({
		page
	}) => {
		await open(page, quarter, '&t=group');
		const { now, then } = answersIn(quarter);

		const breakdown = page.getByRole('region', { name: 'Uppdelning' });
		await expect(breakdown).toContainText(
			'Exponeringsgrad för Example Ltd, och i varumärkestabellen för varje bevakat varumärke. Klicka på ett antal för att se svaren bakom det.'
		);
		await expect(breakdown.getByRole('group', { name: 'Mätetal' }).getByRole('button')).toHaveText([
			'Exponering',
			'Omnämnande',
			'Hänvisning'
		]);
		await expect(breakdown.getByRole('tab')).toHaveText([
			'Per fråga',
			'Per varumärke',
			'Per leverantör',
			'Per grupp'
		]);
		await expect(breakdown.getByRole('tabpanel').getByRole('columnheader')).toHaveText([
			'Area',
			'Svar med träff',
			'Underlag',
			'Andel',
			'95 %-intervall',
			'Jämförelse',
			'Förändring'
		]);
		await expect(rows(page).last().getByRole('cell').first()).toHaveText('Ingen grupp');
		const accounting = now.filter((a) => groupsOf[a.question].includes('Accounting'));
		const share = accounting.filter(exposes(ownBrand)).length / accounting.length;
		await expect(rows(page).first().getByRole('cell').nth(3)).toHaveText(
			`${(100 * share).toFixed(1).replace('.', ',')}\u00a0%`
		);
		expect(then.length).toBeGreaterThan(0);

		await breakdown.getByRole('tab', { name: 'Per varumärke' }).click();
		await expect(rows(page).first().getByRole('cell').first()).toHaveText(
			/^Example Ltd\s*eget varumärke$/
		);
		await rows(page).nth(1).getByRole('cell').nth(1).getByRole('button').click();
		await expect(
			page
				.getByRole('dialog')
				.getByRole('list', { name: 'Vad som valde ut svaren' })
				.getByRole('listitem')
				.first()
		).toHaveText('Varumärke: Sample & Co');
		await page.keyboard.press('Escape');

		await page.setViewportSize({ width: 390, height: 844 });
		await expect(page).toBeAccessible();
	});
});
