import type { Locator, Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import {
	competitors,
	countedIn,
	cites,
	exposes,
	mentions,
	ownBrand,
	storedAnswers,
	type Days,
	type StoredAnswer
} from '#test/browser/measurement.ts';
import { expect, test } from '#test/browser/signed-in.ts';
import { card } from '#test/browser/overview.ts';
import { addTestUser, signIn } from '#test/browser/users.ts';
import { providerName } from '../../worker/providers.ts';

// The side sheet of the answers behind a figure, opened from the Overview's
// cards, over the measurement that test/browser/measurement.ts describes,
// with the administrator signed in. Each test counts the answers it expects
// in that description.
test.use({ template: 'measurement' });

/** The first quarter of 2026, with answers on 13 Mondays and from the run by hand. */
const quarter = { first: '2026-01-01', last: '2026-03-31' };

/** The day of the run by hand, whose first answer holds HTML and was cut off. */
const byHand = { first: '2026-03-11', last: '2026-03-11' };

/** The Overview of the days, once the page has hydrated, so that its buttons work. */
async function openOverview(page: Page, { first, last }: Days) {
	await page.goto(`/?from=${first}&to=${last}`, { waitUntil: 'networkidle' });
}

/** The cards, each with its metric's name, what counts as a hit of it, and the verb of its count. */
const cards = [
	{ name: 'Exposure rate', hit: exposes, verb: 'mention or cite', title: 'mention or cite' },
	{ name: 'Mention rate', hit: mentions, verb: 'mention', title: 'mention' },
	{ name: 'Citation rate', hit: cites, verb: 'cite', title: 'cite' }
] as const;

type Hit = (brand: string) => (a: StoredAnswer) => boolean;

/** The answers counted in the days that hold the hit of the own brand, newest first. */
function answersBehind(days: Days, hit?: Hit): StoredAnswer[] {
	return storedAnswers
		.filter(countedIn(days))
		.filter(hit ? hit(ownBrand) : () => true)
		.sort((a, b) => b.askedAt.localeCompare(a.askedAt));
}

/** The side sheet. */
const sheet = (page: Page) => page.getByRole('dialog');

/** The items of the sheet's list of answers, which is named in the page's language. */
const items = (page: Page, list = 'Answers') =>
	sheet(page).getByRole('list', { name: list, exact: true }).locator('> li');

/** Where the sheet is and how wide, once it has slid in. */
async function boxOf(page: Page) {
	await expect(sheet(page)).toBeVisible();
	await sheet(page).evaluate((element) =>
		Promise.all(element.getAnimations().map((animation) => animation.finished))
	);
	return (await sheet(page).boundingBox())!;
}

/** A moment as the page writes it in English, in the organisation's time zone, such as "11 Mar 2026, 12:00". */
const moment = (iso: string) =>
	new Intl.DateTimeFormat('en-GB', {
		day: 'numeric',
		month: 'short',
		year: 'numeric',
		hour: '2-digit',
		minute: '2-digit',
		timeZone: 'Europe/London'
	}).format(new Date(iso));

/** A pattern of the texts given, in this order, with any space between them. */
const inOrder = (...texts: string[]) =>
	new RegExp(texts.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*'));

/** The chips of an answer's hits, brand by brand in the order of the settings, the own brand first. */
function chipsOf(a: StoredAnswer): string[] {
	const chips = [ownBrand, ...competitors].flatMap((brand) => {
		const kinds = [
			...(a.mentions.includes(brand) ? ['mention'] : []),
			...(a.citations.includes(brand) ? ['citation'] : [])
		];
		return kinds.length === 0 ? [] : [`${brand} ${kinds.join(' + ')}`];
	});
	return chips.length === 0 ? ['no tracked brand'] : chips;
}

/**
 * What the list shows of an answer: its moment, provider, model, "by hand",
 * question, the text its call asked where that is another, and chips.
 */
const itemOf = (a: StoredAnswer) =>
	inOrder(
		[
			moment(a.askedAt),
			providerName(a.provider),
			a.model,
			...(a.trigger === 'hand' ? ['by hand'] : [])
		].join(' · '),
		a.question,
		...(a.askedAs === undefined ? [] : [`Asked as: ${a.askedAs}`]),
		...chipsOf(a)
	);

/** Loads every answer into the list, a page at a time, with "Show more". */
async function showAll(page: Page, count: number) {
	for (let shown = 25; shown < count; shown += 25) {
		const more = Math.min(25, count - shown);
		await sheet(page)
			.getByRole('button', { name: `Show ${more} more of ${count - shown}` })
			.click();
		await expect(items(page)).toHaveCount(Math.min(count, shown + 25));
	}
}

test('the count on each card opens a side sheet of exactly the answers behind it, newest first, 25 at a time', async ({
	page
}) => {
	await openOverview(page, quarter);

	for (const { name, hit, verb, title } of cards) {
		const expected = answersBehind(quarter, hit);
		expect(expected.length).toBeGreaterThanOrEqual(25);
		const count = card(page, name).getByRole('button', { name: `${expected.length} ${verb}` });
		await count.click();

		await expect(sheet(page)).toBeVisible();
		await expect(sheet(page)).toHaveAccessibleName(`Answers that ${title} Example Ltd`);
		await expect(sheet(page)).toHaveAccessibleDescription(
			`${name} · ${expected.length} answers, newest first`
		);
		await expect(sheet(page).getByRole('list', { name: 'What picked the answers' })).toHaveText(
			'1 Jan – 31 Mar 2026'
		);
		await expect(items(page)).toHaveText(expected.slice(0, 25).map(itemOf));
		const more = sheet(page).getByRole('button', { name: /^Show / });
		await (expected.length > 25
			? expect(more).toHaveText(
					`Show ${Math.min(25, expected.length - 25)} more of ${expected.length - 25}`
				)
			: expect(more).toHaveCount(0));
		await page.keyboard.press('Escape');
		await expect(sheet(page)).toBeHidden();
	}

	const exposed = answersBehind(quarter, exposes);
	await card(page, 'Exposure rate')
		.getByRole('button', { name: `${exposed.length} mention or cite` })
		.click();
	await showAll(page, exposed.length);
	await expect(items(page)).toHaveText(exposed.map(itemOf));
	await expect(sheet(page).getByRole('button', { name: /^Show / })).toHaveCount(0);
});

test('the basis on each card opens all the answers in it, and an answer with no hit has a dashed chip', async ({
	page
}) => {
	await openOverview(page, byHand);
	const expected = answersBehind(byHand);
	expect(expected.map(chipsOf)).toEqual([
		['no tracked brand'],
		['Example Ltd mention + citation', 'Sample & Co mention + citation', 'Tally Partners mention']
	]);

	await card(page, 'Mention rate').getByRole('button', { name: '2 answers' }).click();

	await expect(sheet(page)).toHaveAccessibleName('All answers in the basis');
	await expect(sheet(page)).toHaveAccessibleDescription('Mention rate · 2 answers, newest first');
	await expect(items(page)).toHaveText(expected.map(itemOf));
	const dashed = items(page).first().getByText('no tracked brand', { exact: true });
	await expect(dashed).toHaveCSS('border-style', 'dashed');
	await expect(sheet(page).getByRole('button', { name: /^Show / })).toHaveCount(0);
});

test('an answer whose call asked another wording than its question’s now says how it was asked, and the others say nothing of it', async ({
	page
}) => {
	await openOverview(page, byHand);
	expect(answersBehind(byHand).map((a) => a.askedAs)).toEqual([
		'Who can run the payrol for a café with ten staff in York?',
		undefined
	]);

	await card(page, 'Mention rate').getByRole('button', { name: '2 answers' }).click();

	await expect(items(page).nth(0)).toContainText(
		'Asked as: Who can run the payrol for a café with ten staff in York?'
	);
	await expect(items(page).nth(1)).not.toContainText('Asked as');
	await expect(page).toBeAccessible();
});

test('the focus moves to the sheet’s close button, and back to the count when the sheet closes by the button, Escape or a click outside it', async ({
	page
}) => {
	await openOverview(page, byHand);
	const count = card(page, 'Exposure rate').getByRole('button', { name: '1 mention or cite' });
	const close = sheet(page).getByRole('button', { name: 'Close' });

	await count.click();
	await expect(close).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(sheet(page)).toBeHidden();
	await expect(count).toBeFocused();

	await count.press('Enter');
	await expect(close).toBeFocused();
	await close.click();
	await expect(sheet(page)).toBeHidden();
	await expect(count).toBeFocused();

	await count.click();
	await expect(close).toBeFocused();
	await page.mouse.click(10, 300);
	await expect(sheet(page)).toBeHidden();
	await expect(count).toBeFocused();
});

/** The value given for a fact of an opened answer, by its label. */
const fact = (answer: Locator, label: string) =>
	answer
		.getByRole('term')
		.filter({ hasText: new RegExp(`^${label}$`) })
		.locator('xpath=following-sibling::dd[1]');

test('an answer opens in place with its models, settings, ending, run, text, source references and hits', async ({
	page
}) => {
	await openOverview(page, byHand);
	const [html] = answersBehind(byHand, exposes);
	expect(html).toMatchObject({ trigger: 'hand', finishReason: 'length' });

	await card(page, 'Exposure rate').getByRole('button', { name: '1 mention or cite' }).click();
	const item = items(page).first();
	await expect(item).toContainText('· by hand');
	await item.getByText(html.question).click();

	await expect(fact(item, 'Model asked for')).toHaveText('claude-sonnet-5-5');
	await expect(fact(item, 'Model that answered')).toHaveText('claude-sonnet-5-5');
	await expect(fact(item, 'Asked with')).toHaveText(
		'medium effort · web search on · country GB · at most 16,000 tokens'
	);
	await expect(fact(item, 'Ended')).toHaveText('Cut off at the length limit');
	await expect(fact(item, 'Ended')).toHaveCSS('color', 'rgb(180, 35, 24)');
	await expect(fact(item, 'Asked')).toHaveText('11 Mar 2026, 12:00, from a run started by hand');
	await expect(item.getByRole('region', { name: 'Answer' })).toContainText(
		'Accounting firms in the north'
	);
	await expect(item.getByRole('region', { name: 'Source references' })).toHaveText(
		/Source references\s*None\./
	);
	await expect(item.getByRole('region', { name: 'Mentions' })).toHaveText(
		inOrder(
			'Mentions',
			'Example Ltd',
			'Example Limited',
			'Sample & Co',
			'Sample & Co',
			'Tally Partners',
			'Tally Partners, Tally Partners Group'
		)
	);
	await expect(item.getByRole('region', { name: 'Citations' })).toHaveText(
		inOrder(
			'Citations',
			'Example Ltd',
			'example.com',
			'https://example.com/',
			'https://www.example.com/offices',
			'https://www.example.com/pricing',
			'Sample & Co',
			'sample.example',
			'https://sample.example/payroll'
		)
	);
	await expect(page).toBeAccessible();

	// The second answer opens beside the first.
	await sheet(page).getByRole('button', { name: 'Close' }).click();
	await card(page, 'Mention rate').getByRole('button', { name: '2 answers' }).click();
	await items(page).nth(0).locator('summary').click();
	await items(page).nth(1).locator('summary').click();
	await expect(items(page).getByRole('term').filter({ hasText: 'Ended' })).toHaveCount(2);
	await expect(fact(items(page).nth(0), 'Ended')).toHaveText('Finished');
});

test('the source references are links, with their titles and their addresses without the scheme, marked where they are citations', async ({
	page
}) => {
	await openOverview(page, quarter);
	const cited = answersBehind(quarter, cites);
	const sourceCited = cited.find((a) => a.provider === 'claude' && a.sourceReferences.length > 0)!;
	expect(sourceCited.sourceReferences).toEqual([
		{ title: 'Payroll services', url: 'https://example.com/payroll' }
	]);

	await card(page, 'Citation rate')
		.getByRole('button', { name: `${cited.length} cite` })
		.click();
	await showAll(page, cited.length);
	const item = items(page).nth(cited.indexOf(sourceCited));
	await item.getByText(sourceCited.question).click();

	const references = item.getByRole('region', { name: 'Source references' });
	const link = references.getByRole('link', { name: 'Payroll services' });
	await expect(link).toHaveAttribute('href', 'https://example.com/payroll');
	await expect(link).toHaveAttribute('target', '_blank');
	await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
	await expect(references.getByRole('listitem')).toHaveText([
		inOrder('Payroll services', 'example.com/payroll', 'citation')
	]);
	await expect(item.getByRole('region', { name: 'Citations' })).toHaveText(
		inOrder('Citations', 'Example Ltd', 'example.com', 'https://example.com/payroll')
	);
	await expect(item.getByRole('region', { name: 'Mentions' })).toHaveText(
		inOrder(
			'Mentions',
			'Northwind Ledger',
			'Northwind Ledger',
			'Brightside Books',
			'Brightside Books'
		)
	);
});

test('an answer from a provider asked without web search says why it has no source references', async ({
	page
}) => {
	await openOverview(page, quarter);
	const exposed = answersBehind(quarter, exposes);
	const gemini = exposed.find((a) => a.provider === 'gemini' && a.sourceReferences.length === 0)!;
	expect(exposed.indexOf(gemini)).toBeLessThan(25);

	await card(page, 'Exposure rate')
		.getByRole('button', { name: `${exposed.length} mention or cite` })
		.click();
	const item = items(page).nth(exposed.indexOf(gemini));
	await item.getByText(gemini.question).click();

	await expect(fact(item, 'Asked with')).toHaveText(
		'medium effort · web search off · at most 16,000 tokens'
	);
	await expect(fact(item, 'Asked')).toHaveText(`${moment(gemini.askedAt)}, from the scheduled run`);
	await expect(item.getByRole('region', { name: 'Source references' })).toHaveText(
		/Source references\s*None\. It was asked without web search\./
	);
});

test('the sheet is up to 780 pixels wide on a wide screen, and passes the accessibility check open', async ({
	page
}) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await openOverview(page, quarter);
	await card(page, 'Exposure rate')
		.getByRole('button', { name: /mention or cite$/ })
		.click();
	await items(page).first().locator('summary').click();

	const box = await boxOf(page);
	expect(box.width).toBe(780);
	expect(box.x + box.width).toBe(1280);
	await expect(page).toBeAccessible();
});

test('where the answers can’t be loaded for an error in the tool, the sheet says so with the reference that the log holds, and Try again loads them', async ({
	page,
	app
}) => {
	const { db } = app.database;
	await openOverview(page, quarter);
	// As a fault inside the tool would, once the Overview has loaded.
	await db.execute(sql`alter table answer rename to answer_elsewhere`);
	let putRight = async () => {
		await db.execute(sql`alter table answer_elsewhere rename to answer`);
		putRight = async () => {};
	};
	try {
		await card(page, 'Exposure rate')
			.getByRole('button', { name: /mention or cite$/ })
			.click();

		const alert = sheet(page).getByRole('alert');
		await expect(alert).toContainText(
			'The answers could not be loaded. Something went wrong in the tool. Try again, and if it happens again, tell whoever runs the server. Reference: '
		);
		const reference = /Reference: ([0-9A-F]{8})/.exec((await alert.textContent())!)![1];
		expect(app.logged()).toContain(
			`error app [${reference}]: POST /(tool)?/answers, role administrator: relation "answer" does not exist`
		);

		await putRight();
		await alert.getByRole('button', { name: 'Try again' }).click();
		await expect(items(page)).toHaveCount(25);
		await expect(sheet(page).getByRole('alert')).toHaveCount(0);
	} finally {
		await putRight();
	}
});

test('where the tool doesn’t answer, the sheet says so', async ({ page }) => {
	await openOverview(page, quarter);
	await page.route(/[?&]\/answers$/, (route) => route.abort('connectionfailed'));

	await card(page, 'Exposure rate')
		.getByRole('button', { name: /mention or cite$/ })
		.click();

	await expect(sheet(page).getByRole('alert')).toContainText(
		'The answers could not be loaded. The tool did not answer. Check the connection, and try again.'
	);
});

test.describe('an integrator', () => {
	test.use({ storageState: { cookies: [], origins: [] } });

	test('sees the Overview, and reads the answers behind its figures, as an observer does', async ({
		page,
		app
	}) => {
		const password = 'a password long enough';
		const katherine = await addTestUser(app, {
			name: 'Katherine Johnson',
			role: 'integrator',
			password
		});
		await signIn(page, katherine.email, password);
		await openOverview(page, quarter);
		const expected = answersBehind(quarter, mentions);

		await card(page, 'Mention rate')
			.getByRole('button', { name: `${expected.length} mention` })
			.click();

		await expect(sheet(page)).toHaveAccessibleName('Answers that mention Example Ltd');
		await expect(items(page)).toHaveText(expected.slice(0, 25).map(itemOf));
		await items(page).first().locator('summary').click();
		await expect(items(page).first().getByRole('region', { name: 'Answer' })).toContainText(
			expected[0].text
		);
		await expect(page).toBeAccessible();
	});
});

test.describe('without a session', () => {
	test.use({ storageState: { cookies: [], origins: [] } });

	test('the answers are refused, and the page is told that the sign-in has ended', async ({
		page,
		app
	}) => {
		const response = await page.request.post(
			`/?from=${quarter.first}&to=${quarter.last}&/answers`,
			{
				form: { figure: 'basis', page: '1' },
				headers: { accept: 'application/json', 'x-sveltekit-action': 'true', origin: app.url }
			}
		);

		expect(response.status()).toBe(401);
		expect(await response.json()).toEqual({ type: 'error', error: { message: 'Unauthorized' } });
	});
});

test.describe('in Swedish, at phone width', () => {
	test.use({ locale: 'sv-SE', viewport: { width: 390, height: 844 } });

	test('the sheet takes the whole width, and its header, list and an opened answer are in Swedish', async ({
		page
	}) => {
		await openOverview(page, byHand);
		const [html] = answersBehind(byHand, exposes);

		await card(page, 'Exponeringsgrad')
			.getByRole('button', { name: '1 nämner eller hänvisar' })
			.click();

		await expect(sheet(page)).toHaveAccessibleName(
			'Svar som nämner eller hänvisar till Example Ltd'
		);
		await expect(sheet(page)).toHaveAccessibleDescription('Exponeringsgrad · 1 svar, nyaste först');
		const box = await boxOf(page);
		expect([box.x, box.width]).toEqual([0, 390]);
		const item = items(page, 'Svar').first();
		await expect(item).toContainText('11 mars 2026 12:00 · Claude · claude-sonnet-5-5 · manuell');
		await expect(item).toContainText('Example Ltd omnämnande + hänvisning');
		await item.getByText(html.question).click();
		await expect(fact(item, 'Modell som efterfrågades')).toHaveText('claude-sonnet-5-5');
		await expect(fact(item, 'Modell som svarade')).toHaveText('claude-sonnet-5-5');
		await expect(fact(item, 'Ställd med')).toHaveText(
			'medium ansträngning · webbsökning på · land GB · högst 16 000 tokens'
		);
		await expect(fact(item, 'Avslutades')).toHaveText('Avbrutet vid längdgränsen');
		await expect(fact(item, 'Ställd')).toHaveText(
			'11 mars 2026 12:00, från en manuellt startad körning'
		);
		await expect(item.getByRole('region', { name: 'Källhänvisningar' })).toHaveText(
			/Källhänvisningar\s*Inga\./
		);
		await expect(item.getByRole('region', { name: 'Omnämnanden' })).toContainText(
			'Example Limited'
		);
		await expect(item.getByRole('region', { name: 'Hänvisningar', exact: true })).toContainText(
			'https://www.example.com/offices'
		);
		await expect(page).toBeAccessible();
	});

	test('an answer whose call asked another wording says how in Swedish', async ({ page }) => {
		await openOverview(page, byHand);

		await card(page, 'Omnämnandegrad').getByRole('button', { name: '2 svar' }).click();

		await expect(items(page, 'Svar').nth(0)).toContainText(
			'Ställd som: Who can run the payrol for a café with ten staff in York?'
		);
		await expect(items(page, 'Svar').nth(1)).not.toContainText('Ställd som');
		await expect(page).toBeAccessible();
	});
});
