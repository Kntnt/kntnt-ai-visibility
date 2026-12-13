import type { Locator, Page } from '@playwright/test';
import { daysBefore } from '#lib/days.ts';
import { newcombe, wilson } from '#lib/server/intervals.ts';
import {
	cites,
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

// The filter bar's providers and groups, and its chips, over the measurement
// from 1 July 2024 to 29 June 2026 that test/browser/measurement.ts
// describes, with the administrator signed in. Each test opens the Overview
// with an explicit period in its address, once the page has hydrated, which
// it has when the browser has loaded all it needs, and counts the figures it
// expects in that description.
test.use({ template: 'measurement' });

/** The first quarter of 2026, when Claude, ChatGPT and Gemini all answered. */
const quarter = { first: '2026-01-01', last: '2026-03-31' };

/** The address of the Overview of the quarter. */
const inQuarter = `/?from=${quarter.first}&to=${quarter.last}`;

/** The Overview at the address, once the page has hydrated, so that its controls work. */
async function open(page: Page, address: string) {
	await page.goto(address, { waitUntil: 'networkidle' });
}

/** An address as a pattern of the page's whole address. */
const addressed = (address: string) =>
	new RegExp(`${address.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);

/** The filter bar. */
const filters = (page: Page) => page.getByRole('region', { name: 'Filters' });

/** The providers' button, which names the providers chosen. */
const providersButton = (page: Page) => filters(page).getByRole('button', { name: /^Providers:/ });

/** The questions' button, which says how many groups are chosen. */
const questionsButton = (page: Page) => filters(page).getByRole('button', { name: /^Questions:/ });

/** The chips of the filters that are on. */
const chips = (page: Page) => filters(page).getByRole('list', { name: 'Active filters' });

/** A card, by its metric's name. */
const card = (page: Page, name: string) => page.getByRole('region', { name });

/** The region of the page that holds its toasts. */
const toasts = (page: Page) => page.getByRole('region', { name: /^(Notifications|Aviseringar)/ });

/** The cards, each with what counts as a hit of its metric and the verb of its count. */
const cards = [
	{ name: 'Exposure rate', hit: exposes, verb: 'mention or cite' },
	{ name: 'Mention rate', hit: mentions, verb: 'mention' },
	{ name: 'Citation rate', hit: cites, verb: 'cite' }
] as const;

type Hit = (brand: string) => (a: StoredAnswer) => boolean;
type Filter = (a: StoredAnswer) => boolean;

/** The answers counted in the days that pass the filters, and those of them with the hit of the own brand. */
function countIn(days: Days, hit: Hit, ...filtered: Filter[]) {
	const answers = storedAnswers
		.filter(countedIn(days))
		.filter((a) => filtered.every((passes) => passes(a)));
	return { basis: answers.length, withHit: answers.filter(hit(ownBrand)).length };
}

type Counted = ReturnType<typeof countIn>;

/** A share as the page writes it in English, such as "42.7%". */
const percent = ({ withHit, basis }: Counted) => `${((100 * withHit) / basis).toFixed(1)}%`;

/** A number of points as the page writes it in English, with its sign. */
function points(value: number): string {
	if (Math.abs(value) < 0.05) return '0.0';
	return `${value > 0 ? '+' : '−'}${Math.abs(value).toFixed(1)}`;
}

/** What a card writes of its value and its change from a year earlier, for the answers that pass the filters. */
function cardTexts(days: Days, hit: Hit, ...filtered: Filter[]): string[] {
	const now = countIn(days, hit, ...filtered);
	const then = countIn(
		{ first: daysBefore(days.first, 365), last: daysBefore(days.last, 365) },
		hit,
		...filtered
	);
	const { low, high } = wilson(now.withHit, now.basis);
	const difference = 100 * (now.withHit / now.basis - then.withHit / then.basis);
	const interval = newcombe(now.withHit, now.basis, then.withHit, then.basis);
	const arrow = Math.abs(difference) < 0.05 ? '→' : difference > 0 ? '▲' : '▼';
	const text = `${arrow} ${points(difference)} pp`;
	return [
		`${percent(now)} ± ${(50 * (high - low)).toFixed(1)}`,
		`Basis: ${now.basis} answers · ${now.withHit}`,
		`${interval.low > 0 || interval.high < 0 ? text : `(${text})`} vs ${percent(then)} a year earlier`
	];
}

/** Checks that each card gives the own brand's figures for the answers in the days that pass the filters. */
async function expectCards(page: Page, days: Days, ...filtered: Filter[]) {
	for (const { name, hit } of cards) {
		for (const text of cardTexts(days, hit, ...filtered)) {
			await expect(card(page, name)).toContainText(text);
		}
	}
}

/** A menu's checkbox, by the start of its name. */
const checkbox = (menu: Locator, name: string) =>
	menu.getByRole('menuitemcheckbox', { name: new RegExp(`^${name}`) });

/** A group's checkbox in the questions' menu, by the start of its name. */
const groupBox = (menu: Locator, name: string) =>
	menu.getByRole('checkbox', { name: new RegExp(`^${name}`) });

test('the providers’ menu lists each provider with its model, and narrowing to some changes every figure, the button and the address', async ({
	page
}) => {
	await open(page, inQuarter);
	await expect(providersButton(page)).toHaveText('Providers: All');
	await expect(chips(page)).toHaveCount(0);
	await expectCards(page, quarter);

	await providersButton(page).click();

	const menu = page.getByRole('menu', { name: 'Providers' });
	await expect(menu.getByRole('menuitemcheckbox')).toHaveText([
		/^\s*Claude\s*claude-sonnet-5-5\s*$/,
		/^\s*ChatGPT\s*gpt-6\.2-astra\s*$/,
		/^\s*Gemini\s*gemini-3\.8-flash\s*$/
	]);
	await expect(menu.getByRole('menuitemcheckbox', { checked: true })).toHaveCount(3);
	await expect(menu.getByRole('menuitem', { name: 'Select all' })).toBeVisible();
	await expect(menu).toContainText('The model each provider is set to now');
	await expect(page).toBeAccessible();

	await checkbox(menu, 'Gemini').click();

	await expect(page).toHaveURL(addressed(`${inQuarter}&prov=claude,chatgpt`));
	await expect(checkbox(menu, 'Gemini')).toHaveAttribute('aria-checked', 'false');
	await expect(menu).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(menu).toBeHidden();
	await expect(providersButton(page)).toHaveText('Providers: Claude, ChatGPT');
	await expectCards(page, quarter, fromProviders('claude', 'chatgpt'));

	await providersButton(page).click();
	await checkbox(menu, 'Claude').click();

	await expect(page).toHaveURL(addressed(`${inQuarter}&prov=chatgpt`));
	await page.keyboard.press('Escape');
	await expect(providersButton(page)).toHaveText('Providers: ChatGPT');
	await expectCards(page, quarter, fromProviders('chatgpt'));
});

test('the last provider can’t be unticked: it stays ticked, with a toast, and “Select all” ticks every one', async ({
	page
}) => {
	await open(page, `${inQuarter}&prov=claude`);
	await providersButton(page).click();
	const menu = page.getByRole('menu', { name: 'Providers' });
	await expect(menu.getByRole('menuitemcheckbox', { checked: true })).toHaveText([/Claude/]);

	await checkbox(menu, 'Claude').click();

	await expect(toasts(page)).toContainText('At least one provider stays selected.');
	await expect(checkbox(menu, 'Claude')).toHaveAttribute('aria-checked', 'true');
	await expect(page).toHaveURL(addressed(`${inQuarter}&prov=claude`));

	await menu.getByRole('menuitem', { name: 'Select all' }).click();

	await expect(page).toHaveURL(addressed(inQuarter));
	await expect(menu.getByRole('menuitemcheckbox', { checked: true })).toHaveCount(3);
	await page.keyboard.press('Escape');
	await expect(providersButton(page)).toHaveText('Providers: All');
	await expectCards(page, quarter);
});

test('the providers chosen narrow the fallback’s search for answers, and the notes, too', async ({
	page
}) => {
	// Gemini answers from 1 September 2025 on, so a year earlier holds none of its answers.
	const autumn = { first: '2025-10-01', last: '2025-12-31' };
	await open(page, `/?from=${autumn.first}&to=${autumn.last}`);
	await expect(filters(page).getByLabel('Compare with')).toHaveValue('year');

	await open(page, `/?from=${autumn.first}&to=${autumn.last}&prov=gemini`);

	await expect(filters(page).getByLabel('Compare with')).toHaveValue('previous');
	await expect(
		filters(page).getByText('Default: no answers on the same dates a year earlier.')
	).toBeVisible();
	const basis = countIn(autumn, exposes, fromProviders('gemini')).basis;
	await expect(card(page, 'Exposure rate')).toContainText(`Basis: ${basis} answers`);

	await open(page, '/?from=2025-04-01&to=2025-06-30&prov=gemini');

	await expect(page.getByText('No answers in this period with these filters.')).toBeVisible();

	// ChatGPT's answers on 29 June 2026 await analysis.
	await open(page, '/?from=2026-06-01&to=2026-06-30');
	await expect(page.getByText(/await analysis/)).toBeVisible();

	await open(page, '/?from=2026-06-01&to=2026-06-30&prov=claude,gemini');
	await expect(page.getByText(/await analysis/)).toHaveCount(0);
});

test('the questions’ menu lists each grouping’s groups with their questions, and groups narrow every figure, within a grouping together and across groupings each other', async ({
	page
}) => {
	await open(page, inQuarter);
	await expect(questionsButton(page)).toHaveText('Questions: All');

	await questionsButton(page).click();

	const menu = page.getByRole('dialog', { name: 'Questions' });
	const questionsIn = (group: string) =>
		Object.values(questions).filter((q) => groupsOf[q].includes(group)).length;
	expect([questionsIn('Accounting'), questionsIn('York')]).toEqual([2, 1]);
	await expect(menu.getByRole('group', { name: 'Area' })).toHaveText(
		/^\s*Area\s*Accounting\s*2 questions\s*Payroll\s*2 questions\s*$/
	);
	await expect(menu.getByRole('group', { name: 'Place' })).toHaveText(
		/^\s*Place\s*Leeds\s*2 questions\s*York\s*1 question\s*$/
	);
	await expect(menu.getByRole('checkbox', { checked: true })).toHaveCount(0);
	await expect(menu).toContainText(
		'Within a grouping, a question in any ticked group counts. Across groupings, it must be in all of them.'
	);
	await expect(page).toBeAccessible();

	await groupBox(menu, 'Payroll').click();

	await expect(page).toHaveURL(addressed(`${inQuarter}&g=Area:Payroll`));
	await expect(questionsButton(page)).toHaveText('Questions: 1 group');
	await expectCards(page, quarter, inGroups(['Payroll']));

	await groupBox(menu, 'Accounting').click();

	await expect(page).toHaveURL(addressed(`${inQuarter}&g=Area:Accounting|Payroll`));
	await expect(questionsButton(page)).toHaveText('Questions: 2 groups');
	await expectCards(page, quarter, inGroups(['Accounting', 'Payroll']));

	await groupBox(menu, 'Leeds').click();

	await expect(page).toHaveURL(addressed(`${inQuarter}&g=Area:Accounting|Payroll;Place:Leeds`));
	await expect(groupBox(menu, 'Leeds')).toBeChecked();
	await page.keyboard.press('Escape');
	await expect(questionsButton(page)).toHaveText('Questions: 3 groups');
	await expectCards(page, quarter, inGroups(['Accounting', 'Payroll'], ['Leeds']));

	await questionsButton(page).click();
	await groupBox(menu, 'Accounting').click();
	await groupBox(menu, 'Payroll').click();

	await expect(page).toHaveURL(addressed(`${inQuarter}&g=Place:Leeds`));
	await expectCards(page, quarter, inGroups(['Leeds']));
});

test('each provider and group chosen has a chip that removes it, and “Clear all” removes them all, but the period and the comparison have none', async ({
	page
}) => {
	await open(page, `${inQuarter}&cmp=year&prov=claude,gemini&g=Area:Payroll;Place:York`);

	await expect(chips(page).getByRole('listitem')).toHaveText([
		'Provider: Claude',
		'Provider: Gemini',
		'Area: Payroll',
		'Place: York'
	]);
	await expect(filters(page).getByRole('button', { name: 'Clear all' })).toBeVisible();
	await expectCards(
		page,
		quarter,
		fromProviders('claude', 'gemini'),
		inGroups(['Payroll'], ['York'])
	);
	await expect(page).toBeAccessible();

	await chips(page).getByRole('button', { name: 'Remove the filter Place: York' }).click();

	await expect(page).toHaveURL(
		addressed(`${inQuarter}&cmp=year&prov=claude,gemini&g=Area:Payroll`)
	);
	await expect(
		chips(page).getByRole('button', { name: 'Remove the filter Area: Payroll' })
	).toBeFocused();
	await expect(questionsButton(page)).toHaveText('Questions: 1 group');
	await expectCards(page, quarter, fromProviders('claude', 'gemini'), inGroups(['Payroll']));

	await chips(page).getByRole('button', { name: 'Remove the filter Provider: Claude' }).click();

	await expect(page).toHaveURL(addressed(`${inQuarter}&cmp=year&prov=gemini&g=Area:Payroll`));
	await expect(
		chips(page).getByRole('button', { name: 'Remove the filter Provider: Gemini' })
	).toBeFocused();

	// Removing the last provider's chip leaves every provider chosen.
	await chips(page).getByRole('button', { name: 'Remove the filter Provider: Gemini' }).click();

	await expect(page).toHaveURL(addressed(`${inQuarter}&cmp=year&g=Area:Payroll`));
	await expect(providersButton(page)).toHaveText('Providers: All');
	await expect(chips(page).getByRole('listitem')).toHaveText(['Area: Payroll']);

	await open(page, `${inQuarter}&cmp=year&prov=chatgpt&g=Place:York`);
	await filters(page).getByRole('button', { name: 'Clear all' }).click();

	await expect(page).toHaveURL(addressed(`${inQuarter}&cmp=year`));
	await expect(chips(page)).toHaveCount(0);
	await expect(filters(page).getByRole('button', { name: 'Clear all' })).toHaveCount(0);
	await expect(providersButton(page)).toBeFocused();
	await expect(providersButton(page)).toHaveText('Providers: All');
	await expect(questionsButton(page)).toHaveText('Questions: All');
	await expectCards(page, quarter);
});

test('the side sheet holds as many answers as the card counts under the filters, which its pills name', async ({
	page
}) => {
	const filtered = [fromProviders('claude', 'gemini'), inGroups(['Accounting'], ['Leeds'])];
	await open(page, `${inQuarter}&prov=claude,gemini&g=Area:Accounting;Place:Leeds`);

	for (const { name, hit, verb } of cards) {
		// Few enough to show at once, so that the list holds every answer behind the count.
		const { withHit } = countIn(quarter, hit, ...filtered);
		expect(withHit).toBeGreaterThan(0);
		expect(withHit).toBeLessThanOrEqual(25);
		await card(page, name)
			.getByRole('button', { name: `${withHit} ${verb}` })
			.click();

		const sheet = page.getByRole('dialog');
		await expect(sheet).toHaveAccessibleDescription(`${name} · ${withHit} answers, newest first`);
		await expect(
			sheet.getByRole('list', { name: 'What picked the answers' }).getByRole('listitem')
		).toHaveText([
			'1 Jan – 31 Mar 2026',
			'Provider: Claude',
			'Provider: Gemini',
			'Area: Accounting',
			'Place: Leeds'
		]);
		await expect(
			sheet.getByRole('list', { name: 'Answers', exact: true }).locator('> li')
		).toHaveCount(withHit);
		await expect(sheet.getByRole('button', { name: /^Show / })).toHaveCount(0);
		await page.keyboard.press('Escape');
		await expect(sheet).toBeHidden();
	}
});

test('the charts draw the answers that pass the filters', async ({ page }) => {
	const filtered = [fromProviders('gemini'), inGroups(['York'])];
	await open(page, `${inQuarter}&prov=gemini&g=Place:York`);

	const figure = page.getByRole('figure', { name: 'Exposure rate' });
	await figure.getByRole('button', { name: 'Show as a table' }).click();

	// The newest day's row, of the 28 days up to the period's last day.
	const now = countIn(
		{ first: daysBefore(quarter.last, 27), last: quarter.last },
		exposes,
		...filtered
	);
	expect(now.basis).toBeGreaterThan(0);
	const { low, high } = wilson(now.withHit, now.basis);
	const cells = await figure
		.getByRole('table')
		.getByRole('row')
		.nth(1)
		.evaluate((row) =>
			[...row.querySelectorAll('th, td')].map((cell) =>
				(cell as HTMLElement).innerText.replace(/\s/g, ' ').trim()
			)
		);
	expect(cells.slice(0, 4)).toEqual([
		'31 Mar 2026',
		percent(now),
		`${(100 * low).toFixed(1)}% to ${(100 * high).toFixed(1)}%`,
		String(now.basis)
	]);
});

test.describe('the address', () => {
	/** The header's Overview tab, whose address keeps the Overview's filters. */
	const tab = (page: Page) => page.getByRole('banner').getByRole('link', { name: 'Overview' });

	test('keeps the providers and groups, in the order of the settings, each left out at its default', async ({
		page
	}) => {
		await page.goto(`${inQuarter}&g=Place:Leeds;Area:Payroll|Accounting&prov=gemini,claude`);

		await expect(tab(page)).toHaveAttribute(
			'href',
			`${inQuarter}&prov=claude,gemini&g=Area:Accounting|Payroll;Place:Leeds`
		);
		await expect(providersButton(page)).toHaveText('Providers: Claude, Gemini');
		await expect(questionsButton(page)).toHaveText('Questions: 3 groups');

		await page.goto(`${inQuarter}&prov=chatgpt,gemini,claude`);

		await expect(tab(page)).toHaveAttribute('href', inQuarter);
		await expect(providersButton(page)).toHaveText('Providers: All');
	});

	for (const query of [
		'prov=claude,openai',
		'prov=',
		'prov=Claude',
		'g=Area:Leeds',
		'g=Region:Leeds',
		'g=Area',
		'g=Area:Payroll;Area:Accounting'
	]) {
		test(`falls back to the default for the invalid ${query}`, async ({ page }) => {
			await page.goto(`${inQuarter}&${query}`);

			await expect(tab(page)).toHaveAttribute('href', inQuarter);
			await expect(providersButton(page)).toHaveText('Providers: All');
			await expect(questionsButton(page)).toHaveText('Questions: All');
			await expect(chips(page)).toHaveCount(0);
			await expectCards(page, quarter);
		});
	}

	test('keeps the filters while the period and the comparison change', async ({ page }) => {
		await open(page, `${inQuarter}&prov=claude&g=Place:York`);

		await filters(page).getByLabel('Compare with').selectOption('The previous period');

		await expect(page).toHaveURL(addressed(`${inQuarter}&cmp=prev&prov=claude&g=Place:York`));

		await filters(page).getByLabel('First day').fill('2026-02-02');

		await expect(page).toHaveURL(
			addressed(`/?from=2026-02-02&to=${quarter.last}&cmp=prev&prov=claude&g=Place:York`)
		);
		await expect(chips(page).getByRole('listitem')).toHaveText(['Provider: Claude', 'Place: York']);
	});
});

test.describe('the bar stays in place', () => {
	/** Scrolls to the end of the page, and gives where the filter bar then is. */
	async function scrolledBar(page: Page) {
		await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
		await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
		return (await filters(page).boundingBox())!;
	}

	test('at the top as the page scrolls on a computer', async ({ page }) => {
		await page.setViewportSize({ width: 1280, height: 600 });
		await open(page, inQuarter);

		const bar = await scrolledBar(page);

		expect(bar.y).toBeGreaterThanOrEqual(0);
		expect(bar.y).toBeLessThan(16);
		await expect(filters(page)).toBeInViewport();
	});

	test('but scrolls away at phone width', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 700 });
		await open(page, inQuarter);

		const bar = await scrolledBar(page);

		expect(bar.y + bar.height).toBeLessThan(0);
		await expect(filters(page)).not.toBeInViewport();
	});
});

test('by keyboard, the menus open with Enter, and Space ticks and unticks', async ({ page }) => {
	await open(page, inQuarter);

	await providersButton(page).focus();
	await page.keyboard.press('Enter');
	const providers = page.getByRole('menu', { name: 'Providers' });
	await expect(checkbox(providers, 'Claude')).toBeFocused();
	await page.keyboard.press('ArrowDown');
	await expect(checkbox(providers, 'ChatGPT')).toBeFocused();
	await page.keyboard.press('Space');

	await expect(page).toHaveURL(addressed(`${inQuarter}&prov=claude,gemini`));
	await expect(checkbox(providers, 'ChatGPT')).toHaveAttribute('aria-checked', 'false');
	await expect(checkbox(providers, 'ChatGPT')).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(providersButton(page)).toBeFocused();
	await expect(providersButton(page)).toHaveText('Providers: Claude, Gemini');

	await page.keyboard.press('Tab');
	await expect(questionsButton(page)).toBeFocused();
	await page.keyboard.press('Enter');
	const groups = page.getByRole('dialog', { name: 'Questions' });
	await expect(groupBox(groups, 'Accounting')).toBeFocused();
	await page.keyboard.press('Space');

	await expect(page).toHaveURL(addressed(`${inQuarter}&prov=claude,gemini&g=Area:Accounting`));
	await expect(groupBox(groups, 'Accounting')).toBeChecked();
	await page.keyboard.press('Escape');
	await expect(questionsButton(page)).toHaveText('Questions: 1 group');
});

test.describe('in Swedish', () => {
	test.use({ locale: 'sv-SE' });

	test('the menus, their buttons, the toast and the chips are in Swedish', async ({ page }) => {
		await open(page, inQuarter);

		const bar = page.getByRole('region', { name: 'Filter' });
		await expect(bar.getByRole('button', { name: 'Leverantörer: Alla' })).toBeVisible();
		await expect(bar.getByRole('button', { name: 'Frågor: Alla' })).toBeVisible();

		await bar.getByRole('button', { name: 'Leverantörer: Alla' }).click();

		const providers = page.getByRole('menu', { name: 'Leverantörer' });
		await expect(providers.getByRole('menuitem', { name: 'Välj alla' })).toBeVisible();
		await expect(providers).toContainText('Modellen som varje leverantör är inställd på nu');
		await expect(page).toBeAccessible();
		await checkbox(providers, 'Gemini').click();
		await checkbox(providers, 'ChatGPT').click();
		await expect(page).toHaveURL(addressed(`${inQuarter}&prov=claude`));
		await checkbox(providers, 'Claude').click();

		await expect(toasts(page)).toContainText('Minst en leverantör förblir vald.');
		await page.keyboard.press('Escape');
		await expect(bar.getByRole('button', { name: 'Leverantörer: Claude' })).toBeVisible();

		await bar.getByRole('button', { name: 'Frågor: Alla' }).click();

		const groups = page.getByRole('dialog', { name: 'Frågor' });
		await expect(groups.locator('fieldset label')).toHaveText([
			/^\s*Accounting\s*2 frågor\s*$/,
			/^\s*Payroll\s*2 frågor\s*$/,
			/^\s*Leeds\s*2 frågor\s*$/,
			/^\s*York\s*1 fråga\s*$/
		]);
		await expect(groups).toContainText(
			'Inom en gruppering räknas en fråga som finns i någon av de markerade grupperna. Mellan grupperingar måste den finnas i dem alla.'
		);
		await expect(page).toBeAccessible();
		await groupBox(groups, 'York').click();
		await expect(page).toHaveURL(addressed(`${inQuarter}&prov=claude&g=Place:York`));
		await page.keyboard.press('Escape');

		await expect(bar.getByRole('button', { name: 'Frågor: 1 grupp' })).toBeVisible();
		const chipList = bar.getByRole('list', { name: 'Aktiva filter' });
		await expect(chipList.getByRole('listitem')).toHaveText(['Leverantör: Claude', 'Place: York']);
		await expect(
			chipList.getByRole('button', { name: 'Ta bort filtret Leverantör: Claude' })
		).toBeVisible();
		await expect(page).toBeAccessible();

		await bar.getByRole('button', { name: 'Rensa alla' }).click();

		await expect(page).toHaveURL(addressed(inQuarter));
		await expect(bar.getByRole('button', { name: 'Frågor: Alla' })).toBeVisible();
	});
});
