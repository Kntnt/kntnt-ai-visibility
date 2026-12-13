import type { Page } from '@playwright/test';
import { daysBefore } from '#lib/days.ts';
import { question as questionTable } from '#lib/server/db/schema.ts';
import { newcombe, wilson } from '#lib/server/intervals.ts';
import {
	countedIn,
	exposes,
	inGroups,
	mentions,
	ownBrand,
	questions,
	storedAnswers,
	type Days,
	type StoredAnswer
} from '#test/browser/measurement.ts';
import { expect, test } from '#test/browser/signed-in.ts';
import type { App } from '#test/browser/test.ts';

// The Overview by question: the Breakdown card's question table, and the
// filter bar's one question, over the measurement that
// test/browser/measurement.ts describes, with the administrator signed in.
// Each test counts the figures it expects in that description.
test.use({ template: 'measurement' });

/** The first quarter of 2026, compared with that of 2025. */
const quarter = { first: '2026-01-01', last: '2026-03-31' };

/** The address of the Overview of the quarter. */
const inQuarter = `/?from=${quarter.first}&to=${quarter.last}`;

/**
 * The questions in the order of the settings: those asked and paused as the
 * last import gives them, and then the deleted one, which the quarter holds
 * no answer to, but the same quarter a year earlier does.
 */
const inOrder = [
	questions.leeds,
	questions.york,
	questions.startUp,
	questions.soleTrader,
	questions.charities
];

/** The Overview at the address, once the page has hydrated, so that its controls work. */
async function open(page: Page, address: string) {
	await page.goto(address, { waitUntil: 'networkidle' });
}

/** An address as a pattern of the page's whole address. */
const addressed = (address: string) =>
	new RegExp(`${address.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);

/** The ids of the questions, by their texts. */
async function idsOf(app: App): Promise<Record<string, string>> {
	const rows = await app.database.db
		.select({ id: questionTable.id, text: questionTable.text })
		.from(questionTable);
	return Object.fromEntries(rows.map(({ id, text }) => [text, id]));
}

/** Whether an answer is to the question. */
const to = (question: string) => (a: StoredAnswer) => a.question === question;

/** The Breakdown card, in either language. */
const card = (page: Page) => page.getByRole('region', { name: /^(Breakdown|Uppdelning)$/ });

/** The rows of the table of the tab shown. */
const rows = (page: Page) =>
	card(page).getByRole('tabpanel').getByRole('table').locator('tbody tr');

/** The cell of a question's name in the table shown. */
const nameOf = (page: Page, question: string) =>
	rows(page).filter({ hasText: question }).getByRole('cell').first();

/** The pill of a group under a question in the table shown. */
const pill = (page: Page, question: string, group: string) =>
	nameOf(page, question).getByRole('button', { name: group, exact: true });

/** The filter bar, in either language. */
const filters = (page: Page) => page.getByRole('region', { name: /^(Filters|Filter)$/ });

/** The questions' button, which says what of the questions is chosen. */
const questionsButton = (page: Page) =>
	filters(page).getByRole('button', { name: /^(Questions?|Frågor|Fråga):/ });

/** The questions' menu, once open. */
const menu = (page: Page) => page.getByRole('dialog', { name: /^(Questions|Frågor)$/ });

/** The chips of the filters that are on. */
const chips = (page: Page) => filters(page).getByRole('list', { name: 'Active filters' });

/** A share as the page writes it in English, such as "42.7%". */
const percent = (share: number) => `${(100 * share).toFixed(1)}%`;

/** A number of points as the page writes it in English, with its sign. */
function points(value: number): string {
	if (Math.abs(value) < 0.05) return '0.0';
	return `${value > 0 ? '+' : '−'}${Math.abs(value).toFixed(1)}`;
}

/**
 * What a row writes in its columns after the name, of these answers and those
 * of the comparison: the answers with a hit, the basis, the share, its
 * interval, the comparison's share and the change.
 */
function figures(now: StoredAnswer[], then: StoredAnswer[], hit: (a: StoredAnswer) => boolean) {
	const [k, n, k0, n0] = [now.filter(hit).length, now.length, then.filter(hit).length, then.length];
	if (n === 0) return ['–', '–', '–', '–', n0 === 0 ? '–' : percent(k0 / n0), '–'];
	const { low, high } = wilson(k, n);
	let changed = '–';
	if (n0 > 0) {
		const difference = 100 * (k / n - k0 / n0);
		const interval = newcombe(k, n, k0, n0);
		const arrow = Math.abs(difference) < 0.05 ? '→' : difference > 0 ? '▲' : '▼';
		const text = `${arrow} ${points(difference)} pp`;
		changed = interval.low > 0 || interval.high < 0 ? text : `(${text})`;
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

/** The answers counted in the days that pass the filters, and in the same days a year earlier. */
function answersIn({ first, last }: Days, ...filtered: ((a: StoredAnswer) => boolean)[]) {
	const passing = (days: Days) =>
		storedAnswers.filter(countedIn(days)).filter((a) => filtered.every((passes) => passes(a)));
	return {
		now: passing({ first, last }),
		then: passing({ first: daysBefore(first, 365), last: daysBefore(last, 365) })
	};
}

/** Checks that each card's basis line gives the own brand's count of the answers that pass the filters. */
async function expectBases(page: Page, ...filtered: ((a: StoredAnswer) => boolean)[]) {
	const { now } = answersIn(quarter, ...filtered);
	const cards = [
		{ name: 'Exposure rate', hit: exposes },
		{ name: 'Mention rate', hit: mentions }
	];
	for (const { name, hit } of cards) {
		await expect(page.getByRole('region', { name, exact: true })).toContainText(
			`Basis: ${now.length} answers · ${now.filter(hit(ownBrand)).length}`
		);
	}
}

test('By question is the first tab and the default, with a row for each question with answers in the period or the comparison, in the order of the settings, its groups as pills and a dashed mark if it is paused or deleted', async ({
	page
}) => {
	await open(page, inQuarter);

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
	await expect(card(page).getByRole('tabpanel').getByRole('columnheader').first()).toHaveText(
		'Question'
	);

	const { now, then } = answersIn(quarter);
	expect(now.filter(to(questions.charities))).toHaveLength(0);
	expect(then.filter(to(questions.soleTrader))).toHaveLength(0);
	await expect(rows(page)).toHaveCount(inOrder.length);
	for (const [i, question] of inOrder.entries()) {
		const cells = rows(page).nth(i).getByRole('cell');
		await expect(cells.first()).toContainText(question);
		await expect(cells).toHaveText([
			/.*/,
			...figures(now.filter(to(question)), then.filter(to(question)), exposes(ownBrand))
		]);
	}

	await expect(nameOf(page, questions.leeds).getByRole('button')).toHaveText([
		'Accounting',
		'Leeds'
	]);
	await expect(nameOf(page, questions.leeds)).not.toContainText(/paused|deleted/);
	await expect(nameOf(page, questions.startUp)).toHaveText(
		new RegExp(`^${questions.startUp.replace('?', '\\?')}\\s*Accounting\\s*paused$`)
	);
	await expect(nameOf(page, questions.soleTrader)).toHaveText(questions.soleTrader);
	await expect(nameOf(page, questions.charities)).toHaveText(
		new RegExp(`^${questions.charities.replace('?', '\\?')}\\s*Payroll\\s*Leeds\\s*deleted$`)
	);
	const deleted = nameOf(page, questions.charities).getByText('deleted', { exact: true });
	await expect(deleted).toHaveCSS('border-top-style', 'dashed');
	await expect(pill(page, questions.leeds, 'Leeds')).toHaveAttribute('aria-pressed', 'false');
	await expect(page).toBeAccessible();
});

test('a pill toggles a filter on its group, and clears a single question', async ({
	page,
	app
}) => {
	const ids = await idsOf(app);
	await open(page, `${inQuarter}&q=${ids[questions.york]}`);
	await expect(rows(page)).toHaveCount(1);

	await pill(page, questions.york, 'Payroll').click();

	await expect(page).toHaveURL(addressed(`${inQuarter}&g=Area:Payroll`));
	await expect(questionsButton(page)).toHaveText('Questions: 1 group');
	await expect(chips(page).getByRole('listitem')).toHaveText(['Area: Payroll']);
	await expect(rows(page).locator('td:first-child')).toHaveText([
		new RegExp(`^${questions.york.replace('?', '\\?')}`),
		new RegExp(`^${questions.charities.replace('?', '\\?')}`)
	]);
	await expect(pill(page, questions.york, 'Payroll')).toHaveAttribute('aria-pressed', 'true');
	await expect(pill(page, questions.charities, 'Payroll')).toHaveAttribute('aria-pressed', 'true');
	await expect(pill(page, questions.york, 'York')).toHaveAttribute('aria-pressed', 'false');
	await expectBases(page, inGroups(['Payroll']));

	await pill(page, questions.york, 'York').focus();
	await expect(
		page.getByRole('tooltip', { name: 'Show only the questions in Place: York' })
	).toBeVisible();
	await page.keyboard.press('Enter');

	await expect(page).toHaveURL(addressed(`${inQuarter}&g=Area:Payroll;Place:York`));
	await expectBases(page, inGroups(['Payroll'], ['York']));

	// The pointer is still on the pill it clicked first, so it leaves it before it hovers it.
	await page.mouse.move(0, 0);
	await pill(page, questions.york, 'Payroll').hover();
	await expect(
		page.getByRole('tooltip', { name: 'Remove the filter Area: Payroll' })
	).toBeVisible();
	await pill(page, questions.york, 'Payroll').click();

	await expect(page).toHaveURL(addressed(`${inQuarter}&g=Place:York`));
	await pill(page, questions.york, 'York').click();
	await expect(page).toHaveURL(addressed(inQuarter));
	await expect(rows(page)).toHaveCount(inOrder.length);
	await expect(page).toBeAccessible();
});

test('the question table’s counts open the side sheet with exactly their answers, and the question in a pill', async ({
	page
}) => {
	await open(page, `${inQuarter}&m=M`);
	const { now } = answersIn(quarter, to(questions.york));
	const sheet = page.getByRole('dialog');
	const pills = sheet.getByRole('list', { name: 'What picked the answers' }).getByRole('listitem');
	const items = sheet.getByRole('list', { name: 'Answers', exact: true }).locator('> li');
	const row = rows(page).filter({ hasText: questions.york });

	const mentioning = now.filter(mentions(ownBrand));
	expect(mentioning.length).toBeGreaterThan(0);
	expect(mentioning.length).toBeLessThanOrEqual(25);
	await row
		.getByRole('cell')
		.nth(1)
		.getByRole('button', { name: String(mentioning.length), exact: true })
		.click();

	await expect(sheet).toHaveAccessibleName('Answers that mention Example Ltd');
	await expect(sheet).toHaveAccessibleDescription(
		`Mention rate · ${mentioning.length} answers, newest first`
	);
	await expect(pills).toHaveText([`Question: ${questions.york}`, '1 Jan – 31 Mar 2026']);
	await expect(items).toHaveCount(mentioning.length);
	await expect(items.filter({ hasText: questions.york })).toHaveCount(mentioning.length);
	await page.keyboard.press('Escape');
	await expect(sheet).toBeHidden();

	await row
		.getByRole('cell')
		.nth(2)
		.getByRole('button', { name: String(now.length), exact: true })
		.click();

	await expect(sheet).toHaveAccessibleName('All answers in the basis');
	await expect(sheet).toHaveAccessibleDescription(
		`Mention rate · ${now.length} answers, newest first`
	);
	await expect(items).toHaveCount(Math.min(25, now.length));
});

test('One question, the menu’s second mode, searches the questions’ texts and groups, and choosing one narrows every figure on the page, with a chip that removes it', async ({
	page,
	app
}) => {
	const ids = await idsOf(app);
	await open(page, inQuarter);
	await questionsButton(page).click();

	await expect(menu(page).getByRole('button', { name: 'By groups' })).toHaveAttribute(
		'aria-pressed',
		'true'
	);
	await menu(page).getByRole('button', { name: 'One question' }).click();

	await expect(menu(page).getByRole('button', { name: 'One question' })).toHaveAttribute(
		'aria-pressed',
		'true'
	);
	const search = menu(page).getByRole('combobox', { name: 'Search the questions' });
	await expect(search).toBeFocused();
	const options = menu(page).getByRole('listbox', { name: 'Questions' }).getByRole('option');
	const startOf = (text: string) => new RegExp(`^\\s*${text.replace('?', '\\?')}`);
	await expect(options).toHaveText(inOrder.map(startOf));
	await expect(options.nth(0)).toHaveText(
		startOf(`${questions.leeds}\\s*Accounting\\s*Leeds\\s*$`)
	);
	await expect(options.nth(2)).toHaveText(
		startOf(`${questions.startUp}\\s*Accounting\\s*paused\\s*$`)
	);
	await expect(options.nth(4)).toHaveText(
		startOf(`${questions.charities}\\s*Payroll\\s*Leeds\\s*deleted\\s*$`)
	);
	await expect(page).toBeAccessible();

	// By text, and by group, ignoring case.
	await search.fill('payroll');
	await expect(options).toHaveText([startOf(questions.york), startOf(questions.charities)]);
	await search.fill('ACCOUNTING');
	await expect(options).toHaveText([startOf(questions.leeds), startOf(questions.startUp)]);
	await search.fill('a tax adviser');
	await expect(options).toHaveCount(0);
	await expect(menu(page)).toContainText('No question matches.');

	await search.fill('York');
	await options.first().click();

	await expect(menu(page)).toBeHidden();
	await expect(page).toHaveURL(addressed(`${inQuarter}&q=${ids[questions.york]}`));
	await expect(questionsButton(page)).toHaveText('Question: Who can run the payroll for a caf…');
	await expect(chips(page).getByRole('listitem')).toHaveText([`Question: ${questions.york}`]);
	await expectBases(page, to(questions.york));
	await expect(rows(page)).toHaveCount(1);
	await card(page).getByRole('tab', { name: 'By provider' }).click();
	await expect(page).toHaveURL(addressed(`${inQuarter}&q=${ids[questions.york]}&t=provider`));
	await expect(rows(page)).toHaveCount(3);
	const bases = await rows(page).locator('td:nth-child(3)').allTextContents();
	expect(bases.reduce((sum, basis) => sum + Number(basis), 0)).toBe(
		answersIn(quarter, to(questions.york)).now.length
	);

	// The charts too: the newest day's 28 days.
	const figure = page.getByRole('figure', { name: 'Exposure rate' });
	await figure.getByRole('button', { name: 'Show as a table' }).click();
	const lastDays = storedAnswers
		.filter(countedIn({ first: daysBefore(quarter.last, 27), last: quarter.last }))
		.filter(to(questions.york));
	expect(lastDays.length).toBeGreaterThan(0);
	await expect(
		figure.getByRole('table').getByRole('row').nth(1).getByRole('cell').nth(3)
	).toHaveText(String(lastDays.length));

	await chips(page)
		.getByRole('button', { name: `Remove the filter Question: ${questions.york}` })
		.click();

	await expect(page).toHaveURL(addressed(`${inQuarter}&t=provider`));
	await expect(questionsButton(page)).toHaveText('Questions: All');
	await expect(chips(page)).toHaveCount(0);
	await expect(filters(page).getByRole('button', { name: /^Providers:/ })).toBeFocused();
	await expectBases(page);
});

test('one question and groups exclude each other, and the address keeps the question in place of the groups', async ({
	page,
	app
}) => {
	const ids = await idsOf(app);
	const overviewTab = page.getByRole('banner').getByRole('link', { name: 'Overview' });

	await open(page, `${inQuarter}&g=Area:Payroll&q=${ids[questions.leeds]}`);

	await expect(overviewTab).toHaveAttribute('href', `${inQuarter}&q=${ids[questions.leeds]}`);
	await expect(chips(page).getByRole('listitem')).toHaveText([`Question: ${questions.leeds}`]);
	await expectBases(page, to(questions.leeds));

	await questionsButton(page).click();
	await expect(menu(page).getByRole('button', { name: 'One question' })).toHaveAttribute(
		'aria-pressed',
		'true'
	);
	await expect(
		menu(page).getByRole('option', { name: new RegExp(`^${questions.leeds.replace('?', '\\?')}`) })
	).toContainText(/chosen$/);
	await menu(page).getByRole('button', { name: 'By groups' }).click();
	await menu(page)
		.getByRole('checkbox', { name: /^Payroll/ })
		.check();

	await expect(page).toHaveURL(addressed(`${inQuarter}&g=Area:Payroll`));
	await expect(questionsButton(page)).toHaveText('Questions: 1 group');
	await expect(chips(page).getByRole('listitem')).toHaveText(['Area: Payroll']);

	await menu(page).getByRole('button', { name: 'One question' }).click();
	await menu(page).getByRole('combobox').fill('bookkeeping');
	await menu(page).getByRole('option').click();

	await expect(page).toHaveURL(addressed(`${inQuarter}&q=${ids[questions.startUp]}`));
	await expect(chips(page).getByRole('listitem')).toHaveText([`Question: ${questions.startUp}`]);

	for (const value of ['nonsense', ids[questions.leeds].toUpperCase(), '']) {
		await page.goto(`${inQuarter}&q=${value}&g=Place:York`);
		await expect(overviewTab).toHaveAttribute('href', `${inQuarter}&g=Place:York`);
		await expect(chips(page).getByRole('listitem')).toHaveText(['Place: York']);
	}
});

test('by keyboard, the arrow keys move through the questions found, Enter chooses one, and Escape closes the menu', async ({
	page,
	app
}) => {
	const ids = await idsOf(app);
	await open(page, inQuarter);

	await questionsButton(page).focus();
	await page.keyboard.press('Enter');
	await expect(menu(page).getByRole('checkbox').first()).toBeFocused();
	await page.keyboard.press('Shift+Tab');
	await expect(menu(page).getByRole('button', { name: 'One question' })).toBeFocused();
	await page.keyboard.press('Enter');
	const search = menu(page).getByRole('combobox');
	await expect(search).toBeFocused();
	await page.keyboard.type('Leeds');

	const options = menu(page).getByRole('option');
	await expect(options).toHaveCount(2);
	await expect(options.first()).toHaveAttribute('aria-selected', 'true');
	await page.keyboard.press('ArrowDown');
	await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true');
	await expect(options.first()).toHaveAttribute('aria-selected', 'false');
	const active = await options.nth(1).getAttribute('id');
	await expect(search).toHaveAttribute('aria-activedescendant', active!);
	await page.keyboard.press('Enter');

	// The deleted question, which the quarter holds no answers to.
	await expect(page).toHaveURL(addressed(`${inQuarter}&q=${ids[questions.charities]}`));
	await expect(menu(page)).toBeHidden();
	await expect(questionsButton(page)).toBeFocused();
	await expect(page.getByText('No answers in this period with these filters.')).toBeVisible();

	await page.keyboard.press('Enter');
	await expect(search).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(menu(page)).toBeHidden();
	await expect(questionsButton(page)).toBeFocused();
	await expect(page).toHaveURL(addressed(`${inQuarter}&q=${ids[questions.charities]}`));
});

test.describe('in Swedish', () => {
	test.use({ locale: 'sv-SE' });

	test('the question table, the menu’s modes, its search, the marks, the button and the chip are in Swedish', async ({
		page
	}) => {
		await open(page, inQuarter);

		const breakdown = card(page);
		await expect(breakdown.getByRole('tab')).toHaveText([
			'Per fråga',
			'Per varumärke',
			'Per leverantör',
			'Per grupp'
		]);
		await expect(breakdown.getByRole('tabpanel').getByRole('columnheader').first()).toHaveText(
			'Fråga'
		);
		await expect(nameOf(page, questions.startUp)).toContainText(/pausad$/);
		await expect(nameOf(page, questions.charities)).toContainText(/borttagen$/);
		await pill(page, questions.leeds, 'Leeds').focus();
		await expect(
			page.getByRole('tooltip', { name: 'Visa bara frågorna i Place: Leeds' })
		).toBeVisible();

		await questionsButton(page).click();
		await expect(menu(page).getByRole('group', { name: 'Filtrera frågorna efter' })).toBeVisible();
		await menu(page).getByRole('button', { name: 'En fråga' }).click();
		const search = menu(page).getByRole('combobox', { name: 'Sök bland frågorna' });
		await search.fill('ingenting');
		await expect(menu(page)).toContainText('Ingen fråga matchar.');
		await search.fill('');
		await expect(menu(page).getByRole('listbox', { name: 'Frågor' })).toBeVisible();
		await expect(page).toBeAccessible();
		await search.fill('York');
		await menu(page).getByRole('option').click();

		await expect(questionsButton(page)).toHaveText('Fråga: Who can run the payroll for a caf…');
		const chipList = filters(page).getByRole('list', { name: 'Aktiva filter' });
		await expect(chipList.getByRole('listitem')).toHaveText([`Fråga: ${questions.york}`]);
		await expect(
			chipList.getByRole('button', { name: `Ta bort filtret Fråga: ${questions.york}` })
		).toBeVisible();

		await page.setViewportSize({ width: 390, height: 844 });
		await expect(page).toBeAccessible();
	});
});
