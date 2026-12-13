import type { Locator, Page } from '@playwright/test';
import { markdown, storedAnswers } from '#test/browser/measurement.ts';
import { expect, test } from '#test/browser/signed-in.ts';

// An answer's text in the side sheet, formatted or raw, with its hits marked:
// the run by hand's first answer in the measurement that
// test/browser/measurement.ts describes, which is in Markdown, holds HTML and
// has every kind of mark, with the administrator signed in.
test.use({ template: 'measurement' });

/** The run by hand's day, whose first answer is the one in Markdown, and the only one with a hit. */
const byHand = { first: '2026-03-11', last: '2026-03-11' };

test('the answer in Markdown is the run by hand’s first', () => {
	const [first] = storedAnswers.filter((a) => a.trigger === 'hand');
	expect(first.text).toBe(markdown);
});

/** The Overview of the run by hand's day, once the page has hydrated, so that its buttons work. */
async function openOverview(page: Page) {
	await page.goto(`/?from=${byHand.first}&to=${byHand.last}`, { waitUntil: 'networkidle' });
}

const sheet = (page: Page) => page.getByRole('dialog');

/**
 * Opens the answer in Markdown from the exposure rate's count, in English or
 * Swedish, and gives its text's region, which holds the switch, the legend
 * and the text.
 */
async function openAnswer(page: Page, language: 'en' | 'sv' = 'en'): Promise<Locator> {
	const [card, count, list, region] =
		language === 'en'
			? ['Exposure rate', '1 mention or cite', 'Answers', 'Answer']
			: ['Exponeringsgrad', '1 nämner eller hänvisar', 'Svar', 'Svar'];
	await openOverview(page);
	await page.getByRole('region', { name: card }).getByRole('button', { name: count }).click();
	const item = sheet(page).getByRole('list', { name: list, exact: true }).locator('> li').first();
	await item.locator('summary').click();
	return item.getByRole('region', { name: region, exact: true });
}

/** The text shown, formatted or raw, in the answer's region. */
const textIn = (answer: Locator) => answer.locator('.answer-text').last();

/** The tooltip that shows. */
const tooltip = (page: Page) => sheet(page).getByRole('tooltip');

/** Each kind of mark, as the answer in Markdown holds it, formatted and raw, with its tooltip. */
const marks = [
	{
		kind: 'a mention of the own brand',
		formatted: 'Example Limited',
		raw: 'Example Limited',
		tip: 'Mention of Example Ltd name variant “Example Limited”',
		background: 'rgb(207, 226, 250)',
		underline: 'rgb(37, 125, 224)'
	},
	{
		kind: 'a mention of a competitor',
		formatted: 'Sample & Co',
		raw: 'Sample & Co',
		tip: 'Mention of Sample & Co name variant “Sample & Co”',
		background: 'rgb(236, 236, 239)',
		underline: 'rgb(113, 113, 122)'
	},
	{
		kind: 'the longest of two overlapping mentions',
		formatted: 'Tally Partners Group',
		raw: 'Tally Partners Group',
		tip: 'Mention of Tally Partners name variant “Tally Partners Group”',
		background: 'rgb(236, 236, 239)',
		underline: 'rgb(113, 113, 122)'
	},
	{
		kind: 'a citation of the own brand as a web address',
		formatted: 'https://www.example.com/offices',
		raw: 'https://www.example.com/offices',
		tip: 'Citation of Example Ltd example.com: https://www.example.com/offices',
		background: 'rgb(231, 240, 252)',
		underline: 'rgb(37, 125, 224)'
	},
	{
		kind: 'a citation of the own brand as a link',
		formatted: 'the pricing page',
		raw: 'https://www.example.com/pricing',
		tip: 'Citation of Example Ltd example.com: https://www.example.com/pricing',
		background: 'rgb(231, 240, 252)',
		underline: 'rgb(37, 125, 224)'
	},
	{
		kind: 'a citation of a competitor as a link',
		formatted: 'from £70',
		raw: 'https://sample.example/payroll',
		tip: 'Citation of Sample & Co sample.example: https://sample.example/payroll',
		background: 'rgb(236, 236, 239)',
		underline: 'rgb(113, 113, 122)'
	},
	{
		kind: 'another web address',
		formatted: 'https://advice.example/tax',
		raw: 'https://advice.example/tax',
		tip: 'Web address, not one of a tracked brand’s domains',
		underlineStyle: 'dotted'
	},
	{
		kind: 'an email address',
		formatted: 'hello@example.com',
		raw: 'hello@example.com',
		tip: 'Email address: neither a mention nor a citation',
		underlineStyle: 'dashed'
	}
];

/** The mark that holds exactly the words, in the text shown. */
const markOf = (text: Locator, words: string) =>
	text.locator('[data-tip]').filter({ hasText: new RegExp(`^${RegExp.escape(words)}$`) });

/** Checks each kind of mark in the text shown, formatted or raw, by hover and by keyboard focus. */
async function checkMarks(page: Page, answer: Locator, view: 'formatted' | 'raw') {
	const text = textIn(answer);
	for (const mark of marks) {
		// The first, where the text holds the words more than once.
		const element = markOf(text, mark[view]).first();
		await expect(element, mark.kind).toBeVisible();

		await element.hover();
		await expect(tooltip(page), mark.kind).toHaveText(mark.tip);
		await expect(element, mark.kind).toHaveAccessibleDescription(mark.tip);

		await page.mouse.move(0, 0);
		await element.focus();
		await expect(element, mark.kind).toBeFocused();
		await expect(tooltip(page), mark.kind).toHaveText(mark.tip);
		await page.keyboard.press('Escape');
		await expect(tooltip(page), mark.kind).toBeHidden();
		await expect(sheet(page)).toBeVisible();

		if (mark.background) {
			await expect(element).toHaveCSS('background-color', mark.background);
		}
		if (mark.tip.startsWith('Citation')) {
			await expect(element).toHaveAttribute('data-cited', 'cited');
			await expect(element).toHaveCSS('border-bottom-style', 'solid');
			await expect(element).toHaveCSS('border-bottom-color', mark.underline!);
		} else if (mark.underline) {
			await expect(element).toHaveCSS('box-shadow', `${mark.underline} 0px -2px 0px 0px inset`);
		} else {
			await expect(element).toHaveCSS('border-bottom-style', mark.underlineStyle!);
		}
	}
	// The shorter of the overlapping mentions is no mark of its own.
	await expect(markOf(text, 'Tally Partners')).toHaveCount(0);
}

test('an answer shows as formatted Markdown by default, with headings one level down, lists, a table, links and code, as GFM renders them', async ({
	page
}) => {
	const answer = await openAnswer(page);
	const text = textIn(answer);

	await expect(answer.getByRole('button', { name: 'Formatted' })).toHaveAttribute(
		'aria-pressed',
		'true'
	);
	await expect(answer.getByRole('button', { name: 'Raw text' })).toHaveAttribute(
		'aria-pressed',
		'false'
	);
	await expect(text.getByRole('heading', { level: 2 })).toHaveText('Accounting firms in the north');
	await expect(text.getByRole('heading', { level: 3 })).toHaveText('How they compare');
	await expect(text.getByRole('table').getByRole('row')).toHaveText([
		/Firm\s*Best for\s*Fees/,
		/Example Limited\s*Small businesses\s*£90/,
		/Sample & Co\s*Payroll\s*from £70/
	]);
	await expect(text.getByRole('columnheader', { name: 'Best for' })).toHaveCSS(
		'text-align',
		'center'
	);
	await expect(text.getByRole('cell', { name: '£90' })).toHaveCSS('text-align', 'right');
	await expect(text.locator('ol > li')).toHaveText([
		'Ask Tally Partners Group for a quote.',
		'Write to hello@example.com, or read https://advice.example/tax.'
	]);
	await expect(text.locator('ol strong')).toHaveText('Tally Partners Group');
	await expect(text.locator('ul > li')).toHaveText([
		'Compare their fees.',
		'Ask each for references.'
	]);
	await expect(text.locator('p > code')).toHaveText('ledger --help');
	await expect(text.locator('pre > code')).toHaveText('ledger report --year 2026');

	const links = [
		['https://www.example.com/offices', 'https://www.example.com/offices'],
		['the pricing page', 'https://www.example.com/pricing'],
		['Example Limited', 'https://example.com/'],
		['from £70', 'https://sample.example/payroll'],
		['hello@example.com', 'mailto:hello@example.com'],
		['https://advice.example/tax', 'https://advice.example/tax']
	];
	await expect(text.getByRole('link')).toHaveCount(links.length);
	for (const [name, href] of links) {
		// A citation's name ends in its "cited".
		const link = text.getByRole('link', { name });
		await expect(link).toHaveAttribute('href', href);
		await expect(link).toHaveAttribute('target', '_blank');
		await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
	}
	await expect(page).toBeAccessible();
});

test('raw HTML, a script, an event attribute and a javascript: link in an answer show as text, formatted and raw, and nothing runs', async ({
	page
}) => {
	const dialogs: string[] = [];
	page.on('dialog', async (dialog) => {
		dialogs.push(dialog.message());
		await dialog.dismiss();
	});
	const answer = await openAnswer(page);
	const html =
		'<p>Example Limited has offices across the north.</p><script>alert(1)</script><img src=x onerror=alert(2)>';

	for (const view of ['Formatted', 'Raw text']) {
		await answer.getByRole('button', { name: view }).click();
		const text = textIn(answer);
		await expect(text).toContainText(html);
		await expect(text).toContainText('[Click here](javascript:alert(3)) for a surprise.');
		await expect(sheet(page).locator('script, img, [onerror]')).toHaveCount(0);
		await expect(sheet(page).locator('a[href^="javascript:" i]')).toHaveCount(0);
	}
	await textIn(answer).getByText('javascript:alert(3)').click();
	expect(dialogs).toEqual([]);
});

test('each kind of mark shows with its tooltip, on hover and on keyboard focus, in formatted and in raw text, the longest of overlapping marks winning', async ({
	page
}) => {
	const answer = await openAnswer(page);

	await checkMarks(page, answer, 'formatted');
	await expect(page).toBeAccessible();

	await answer.getByRole('button', { name: 'Raw text' }).click();
	await checkMarks(page, answer, 'raw');
	await expect(page).toBeAccessible();
});

test('a legend says what the marks mean', async ({ page }) => {
	const answer = await openAnswer(page);
	const legend = answer.getByRole('list', { name: 'What the marks mean' });

	await expect(legend.getByRole('listitem')).toHaveText([
		'Own brand',
		'Competitor',
		'Own brand’s domain',
		'Competitor’s domain',
		'Other web address',
		'Email address'
	]);
	await expect(legend.locator('.mark-citation')).toHaveCount(2);
	await expect(legend.locator('.mark-own')).toHaveCount(2);
});

test('raw text is the answer as it is, wrapped and monospace, with the same marks', async ({
	page
}) => {
	const answer = await openAnswer(page);
	await answer.getByRole('button', { name: 'Raw text' }).click();
	const text = textIn(answer);

	await expect(answer.getByRole('button', { name: 'Raw text' })).toHaveAttribute(
		'aria-pressed',
		'true'
	);
	expect(await text.evaluate((element) => element.textContent)).toBe(markdown);
	await expect(text).toHaveCSS('white-space', 'pre-wrap');
	await expect(text).toHaveCSS('font-family', /mono/i);
	await expect(text.getByRole('heading')).toHaveCount(0);
	await expect(text.getByRole('link')).toHaveCount(0);
	await expect(text.locator('[data-tip]')).toHaveCount(
		// Three mentions of the own brand, and one each of Sample & Co and Tally Partners Group,
		// four citations, two other web addresses and an email address.
		3 + 1 + 1 + 4 + 2 + 1
	);
});

test('the choice between formatted and raw text is remembered across answers and visits', async ({
	page
}) => {
	// The basis of the day: the answer with no hit, the newest, and the one in Markdown.
	await openOverview(page);
	await page
		.getByRole('region', { name: 'Mention rate' })
		.getByRole('button', { name: '2 answers' })
		.click();
	const items = sheet(page).getByRole('list', { name: 'Answers', exact: true }).locator('> li');
	await items.nth(1).locator('summary').click();
	const answer = items.nth(1).getByRole('region', { name: 'Answer', exact: true });
	await expect(textIn(answer).getByRole('heading', { level: 2 })).toBeVisible();
	await answer.getByRole('button', { name: 'Raw text' }).click();
	await expect(textIn(answer)).toHaveCSS('white-space', 'pre-wrap');

	// Another answer.
	await items.nth(0).locator('summary').click();
	const other = items.nth(0).getByRole('region', { name: 'Answer', exact: true });
	await expect(other.getByRole('button', { name: 'Raw text' })).toHaveAttribute(
		'aria-pressed',
		'true'
	);
	await expect(textIn(other)).toHaveCSS('white-space', 'pre-wrap');

	// Another visit.
	let again = await openAnswer(page);
	await expect(again.getByRole('button', { name: 'Raw text' })).toHaveAttribute(
		'aria-pressed',
		'true'
	);
	await expect(textIn(again).getByRole('heading')).toHaveCount(0);

	await again.getByRole('button', { name: 'Formatted' }).click();
	again = await openAnswer(page);
	await expect(textIn(again).getByRole('heading', { level: 2 })).toBeVisible();
});

test.describe('in Swedish', () => {
	test.use({ locale: 'sv-SE' });

	test('the switch, the legend and the tooltips are in Swedish, formatted and raw', async ({
		page
	}) => {
		const answer = await openAnswer(page, 'sv');
		const switches = answer.getByRole('group', { name: 'Visa svaret som' });

		await expect(switches.getByRole('button')).toHaveText(['Formaterat', 'Råtext']);
		await expect(
			answer.getByRole('list', { name: 'Vad markeringarna betyder' }).getByRole('listitem')
		).toHaveText([
			'Eget varumärke',
			'Konkurrent',
			'Eget varumärkes domän',
			'Konkurrents domän',
			'Annan webbadress',
			'E-postadress'
		]);

		const tips = [
			['Example Limited', 'Omnämnande av Example Ltd namnvariant ”Example Limited”'],
			[
				'https://www.example.com/offices',
				'Hänvisning till Example Ltd example.com: https://www.example.com/offices'
			],
			['https://advice.example/tax', 'Webbadress, inte till något bevakat varumärkes domäner'],
			['hello@example.com', 'E-postadress: varken omnämnande eller hänvisning']
		];
		for (const view of ['Formaterat', 'Råtext']) {
			await switches.getByRole('button', { name: view }).click();
			for (const [words, tip] of tips) {
				const mark = markOf(textIn(answer), words).first();
				await mark.hover();
				await expect(tooltip(page)).toHaveText(tip);
			}
			await expect(textIn(answer).locator('.mark-citation').first()).toHaveAttribute(
				'data-cited',
				'hänvisning'
			);
		}
		await expect(page).toBeAccessible();
	});
});
