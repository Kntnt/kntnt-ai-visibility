import type { Locator, Page } from '@playwright/test';
import { dayBefore, daysBefore, daysFrom } from '#lib/days.ts';
import { newcombe, wilson } from '#lib/server/intervals.ts';
import {
	awaitingIn,
	changeRecordsIn,
	cites,
	countedIn,
	exposes,
	mentions,
	ownBrand,
	storedAnswers,
	type Days,
	type DescribedChangeRecord,
	type StoredAnswer
} from '#test/browser/measurement.ts';
import { expect, test } from '#test/browser/signed-in.ts';

// The measurement over two years, from 1 July 2024 to 29 June 2026, that
// test/browser/measurement.ts describes, with the administrator signed in.
// Each test opens the Overview with an explicit period in its address, and
// counts the figures it expects in that description.
test.use({ template: 'measurement' });

/** Dates as the page writes a range of them in English, with thin spaces around the dash. */
const range = (first: string, last: string) => `${first}\u2009–\u2009${last}`;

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

/** The cards, in their order, each with what counts as a hit of its metric and the verb of its basis line. */
const cards = [
	{ name: 'Exposure rate', hit: exposes, verb: 'mention or cite' },
	{ name: 'Mention rate', hit: mentions, verb: 'mention' },
	{ name: 'Citation rate', hit: cites, verb: 'cite' }
] as const;

type Hit = (brand: string) => (a: StoredAnswer) => boolean;

/** The answers counted in the days, and those of them with a hit of the metric of the own brand. */
function countIn(days: Days, hit: Hit) {
	const answers = storedAnswers.filter(countedIn(days));
	return { basis: answers.length, withHit: answers.filter(hit(ownBrand)).length };
}

type Counted = ReturnType<typeof countIn>;

/** A share as the page writes it in English, such as "42.7%". */
const percent = ({ withHit, basis }: Counted) => `${((100 * withHit) / basis).toFixed(1)}%`;

/** The value of a card: the share, then half the width of its Wilson interval, in points. */
function cardValue(counted: Counted): string {
	const { low, high } = wilson(counted.withHit, counted.basis);
	return `${percent(counted)} ± ${(50 * (high - low)).toFixed(1)}`;
}

/** A number of points as the page writes it in English, with its sign, such as "+9.3" or "\u22124.0". */
function points(value: number): string {
	if (Math.abs(value) < 0.05) return '0.0';
	return `${value > 0 ? '+' : '\u2212'}${Math.abs(value).toFixed(1)}`;
}

/** The change from the comparison's value, as a card writes it. */
function change(now: Counted, then: Counted) {
	const difference = 100 * (now.withHit / now.basis - then.withHit / then.basis);
	const interval = newcombe(now.withHit, now.basis, then.withHit, then.basis);
	const clear = interval.low > 0 || interval.high < 0;
	const arrow = Math.abs(difference) < 0.05 ? '→' : difference > 0 ? '▲' : '▼';
	const text = `${arrow} ${points(difference)} pp`;
	return {
		/** As the card writes it, in parentheses where it isn't clear. */
		text: clear ? text : `(${text})`,
		clear,
		difference: points(difference),
		interval: `${points(100 * interval.low)} to ${points(100 * interval.high)} pp`
	};
}

/** The colours of text in the light theme: a rise, a fall, and muted text. */
const colours = {
	up: 'rgb(27, 100, 190)',
	down: 'rgb(194, 65, 12)',
	muted: 'rgb(113, 113, 122)'
};

/** A card, by its metric's name. */
const card = (page: Page, name: string) => page.getByRole('region', { name });

test('the heading says what the Overview shows: the period, its length, and what it is compared with', async ({
	page
}) => {
	await page.goto('/?from=2026-01-01&to=2026-03-31');

	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Overview');
	await expect(
		page.getByText(
			`How often AI assistants mention or cite Example Ltd: ${range('1 Jan', '31 Mar 2026')} (90 days), compared with ${range('1 Jan', '31 Mar 2025')}.`,
			{ exact: true }
		)
	).toBeVisible();
});

test('the cards give the own brand’s exposure, mention and citation rates in the period, each compared with a year earlier, where the fallback finds answers', async ({
	page
}) => {
	const period = { first: '2026-01-01', last: '2026-03-31' };
	const yearEarlier = aYearBefore(period);
	await page.goto(`/?from=${period.first}&to=${period.last}`);

	await expect(
		page.getByRole('region', { name: /^(Exposure|Mention|Citation) rate$/ }).getByRole('heading')
	).toHaveText(cards.map((c) => c.name));
	for (const { name, hit, verb } of cards) {
		const now = countIn(period, hit);
		const then = countIn(yearEarlier, hit);
		await expect(card(page, name)).toContainText(cardValue(now));
		await expect(card(page, name)).toContainText(
			`Basis: ${now.basis} answers · ${now.withHit} ${verb}`
		);
		await expect(card(page, name)).toContainText(
			`${change(now, then).text} vs ${percent(then)} a year earlier`
		);
	}
});

test('a clear change of the own brand is bold, blue when up and orange when down, and one that isn’t clear is grey and in parentheses', async ({
	page
}) => {
	// Against a year earlier, the exposure rate rises clearly, and the mention rate not clearly.
	const quarter = { first: '2026-01-01', last: '2026-03-31' };
	await page.goto(`/?from=${quarter.first}&to=${quarter.last}`);

	const rise = change(countIn(quarter, exposes), countIn(aYearBefore(quarter), exposes));
	expect(rise).toMatchObject({ clear: true, difference: expect.stringMatching(/^\+/) });
	const rising = card(page, 'Exposure rate').getByText(rise.text, { exact: true });
	await expect(rising).toHaveText(/^▲ \+\d+\.\d pp$/);
	await expect(rising).toHaveCSS('color', colours.up);
	await expect(rising).toHaveCSS('font-weight', '600');
	const unclear = change(countIn(quarter, mentions), countIn(aYearBefore(quarter), mentions));
	expect(unclear.clear).toBe(false);
	const notClear = card(page, 'Mention rate').getByText(unclear.text, { exact: true });
	await expect(notClear).toHaveText(/^\(▲ \+\d+\.\d pp\)$/);
	await expect(notClear).toHaveCSS('color', colours.muted);
	await expect(notClear).toHaveCSS('font-weight', '400');

	// Against the previous period, the exposure rate falls clearly.
	const half = { first: '2025-01-06', last: '2025-06-30' };
	await page.goto(`/?from=${half.first}&to=${half.last}`);

	const fall = change(countIn(half, exposes), countIn(before(half), exposes));
	expect(fall).toMatchObject({ clear: true, difference: expect.stringMatching(/^\u2212/) });
	const falling = card(page, 'Exposure rate').getByText(fall.text, { exact: true });
	await expect(falling).toHaveText(/^▼ \u2212\d+\.\d pp$/);
	await expect(falling).toHaveCSS('color', colours.down);
	await expect(falling).toHaveCSS('font-weight', '600');
});

test('a change that rounds to zero points across', async ({ page }) => {
	const quarter = { first: '2025-07-01', last: '2025-09-30' };
	await page.goto(`/?from=${quarter.first}&to=${quarter.last}`);

	const flat = change(countIn(quarter, exposes), countIn(aYearBefore(quarter), exposes));
	expect(flat).toMatchObject({ clear: false, difference: '0.0' });
	await expect(card(page, 'Exposure rate')).toContainText('(→ 0.0 pp)');
});

test('the fallback compares with the previous period where a year earlier has no answers, and the heading says with which days', async ({
	page
}) => {
	// A year earlier holds only answers from before the measurement start.
	const half = { first: '2025-01-06', last: '2025-06-30' };
	const previous = before(half);
	await page.goto(`/?from=${half.first}&to=${half.last}`);

	expect(previous).toEqual({ first: '2024-07-14', last: '2025-01-05' });
	await expect(
		page.getByText(
			`How often AI assistants mention or cite Example Ltd: ${range('6 Jan', '30 Jun 2025')} (176 days), compared with ${range('14 Jul 2024', '5 Jan 2025')}.`,
			{ exact: true }
		)
	).toBeVisible();
	for (const { name, hit } of cards) {
		const now = countIn(half, hit);
		const then = countIn(previous, hit);
		await expect(card(page, name)).toContainText(
			`${change(now, then).text} vs ${percent(then)} the previous period`
		);
	}
});

test('with no comparison, the heading and the cards say so', async ({ page }) => {
	// The first quarter with answers: a year earlier and the previous period hold none that count.
	const quarter = { first: '2024-07-01', last: '2024-09-30' };
	await page.goto(`/?from=${quarter.first}&to=${quarter.last}`);

	await expect(
		page.getByText(
			`How often AI assistants mention or cite Example Ltd: ${range('1 Jul', '30 Sept 2024')} (92 days), with no comparison.`,
			{ exact: true }
		)
	).toBeVisible();
	for (const { name, hit } of cards) {
		await expect(card(page, name)).toContainText(cardValue(countIn(quarter, hit)));
		await expect(card(page, name)).toContainText('No comparison');
	}

	await page.goto('/?from=2026-01-01&to=2026-03-31&cmp=none');

	await expect(page.getByText(/, with no comparison\.$/)).toBeVisible();
	await expect(card(page, 'Exposure rate')).toContainText('No comparison');
});

test('a comparison chosen that has no answers gives no change, and says so', async ({ page }) => {
	await page.goto('/?from=2024-07-01&to=2024-09-30&cmp=year');

	await expect(
		page.getByText(
			`How often AI assistants mention or cite Example Ltd: ${range('1 Jul', '30 Sept 2024')} (92 days), compared with ${range('2 Jul', '1 Oct 2023')}.`,
			{ exact: true }
		)
	).toBeVisible();
	for (const { name } of cards) {
		await expect(card(page, name)).toContainText('No answers to compare with');
	}
});

/**
 * Moves the keyboard focus to the target, once any tooltip shown has gone,
 * and gives the tooltip that it then shows.
 */
async function tooltipOf(page: Page, target: Locator): Promise<Locator> {
	await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
	await expect(page.getByRole('tooltip')).toHaveCount(0);
	await target.focus();
	return page.getByRole('tooltip');
}

test('the definition, the value’s interval and the change’s comparison and interval are in tooltips, which show on keyboard focus', async ({
	page
}) => {
	const quarter = { first: '2026-01-01', last: '2026-03-31' };
	const yearEarlier = aYearBefore(quarter);
	// Once the page has hydrated, which it has when the browser has loaded all it needs.
	await page.goto(`/?from=${quarter.first}&to=${quarter.last}`, { waitUntil: 'networkidle' });

	const definition = await tooltipOf(
		page,
		card(page, 'Exposure rate').getByRole('button', { name: 'What the exposure rate means' })
	);
	await expect(definition).toHaveText(
		'Exposure rate: the share of answers that mention or cite Example Ltd. Each answer counts once, however often the name occurs, and an answer that both mentions and cites counts once.'
	);

	const now = countIn(quarter, mentions);
	const { low, high } = wilson(now.withHit, now.basis);
	const interval = await tooltipOf(page, card(page, 'Mention rate').getByText(cardValue(now)));
	await expect(interval).toContainText(
		`95% interval (Wilson): ${(100 * low).toFixed(1)}% to ${(100 * high).toFixed(1)}%`
	);
	await expect(interval).toContainText(
		`± ${(50 * (high - low)).toFixed(1)} is half its width, in percentage points.`
	);

	const then = countIn(yearEarlier, mentions);
	const unclear = change(now, then);
	const comparison = await tooltipOf(page, card(page, 'Mention rate').getByText(unclear.text));
	await expect(comparison).toContainText(
		`Same dates a year earlier, ${range('1 Jan', '31 Mar 2025')}: ${percent(then)} (basis ${then.basis})`
	);
	await expect(comparison).toContainText(
		`Change ${unclear.difference} pp, 95% interval ${unclear.interval}`
	);
	await expect(comparison).toContainText('The interval includes zero, so the change is not clear.');
	await expect(page).toBeAccessible();

	const clear = change(countIn(quarter, exposes), countIn(yearEarlier, exposes));
	const clearComparison = await tooltipOf(page, card(page, 'Exposure rate').getByText(clear.text));
	await expect(clearComparison).toContainText(
		`Change ${clear.difference} pp, 95% interval ${clear.interval}`
	);
	await expect(clearComparison).not.toContainText('not clear');
});

test('a note says how many answers in the period await analysis, and from which day', async ({
	page
}) => {
	const quarter = { first: '2026-04-01', last: '2026-06-30' };
	const awaiting = storedAnswers.filter(awaitingIn(quarter));
	expect(awaiting.map((a) => a.day)).toContain('2026-06-29');
	expect(awaiting.every((a) => a.day >= '2026-06-29')).toBe(true);
	await page.goto(`/?from=${quarter.first}&to=${quarter.last}`);

	await expect(
		page.getByText(
			`${awaiting.length} answers from 29 Jun 2026 await analysis and count in no value yet.`,
			{ exact: true }
		)
	).toBeVisible();

	await page.goto('/?from=2026-01-01&to=2026-03-31');

	await expect(page.getByText(/await analysis/)).toHaveCount(0);
});

test('a period with no answers says so, and its cards have no values', async ({ page }) => {
	// February 2025, when the tool was down.
	const february = { first: '2025-02-01', last: '2025-02-28' };
	expect(storedAnswers.filter(countedIn(february))).toEqual([]);
	await page.goto(`/?from=${february.first}&to=${february.last}`);

	await expect(
		page.getByText('No answers in this period with these filters.', { exact: true })
	).toBeVisible();
	for (const { name, verb } of cards) {
		await expect(card(page, name)).toContainText('–');
		await expect(card(page, name)).toContainText(`Basis: 0 answers · 0 ${verb}`);
		await expect(card(page, name)).toContainText('No answers to compare with');
	}
	await expect(page).toBeAccessible();

	await page.goto('/?from=2026-01-01&to=2026-03-31');

	await expect(page.getByText('No answers in this period with these filters.')).toHaveCount(0);
});

/** The pill of each kind of change record. */
const kindNames: Record<DescribedChangeRecord['kind'], string> = {
	schedule: 'Schedule',
	endings: 'Endings',
	'measurement-start': 'Measurement start',
	provider: 'Provider',
	model: 'Model',
	grouping: 'Grouping',
	'tracked-brand': 'Tracked brand',
	domain: 'Domain',
	question: 'Question'
};

/** The card of the change records, by its heading. */
const changeRecordsCard = (page: Page, heading: string) =>
	page.getByRole('group').filter({ has: page.getByText(heading, { exact: true }) });

test('the change records card lists the period’s change records, newest first, each with its date, kind and description, open with one to six', async ({
	page
}) => {
	const quarter = { first: '2026-01-01', last: '2026-03-31' };
	const records = changeRecordsIn(quarter);
	expect(records).toHaveLength(5);
	await page.goto(`/?from=${quarter.first}&to=${quarter.last}`);

	const listed = changeRecordsCard(page, '5 change records in this period');
	await expect(listed).toHaveAttribute('open');
	const items = listed.getByRole('listitem');
	await expect(items).toHaveCount(records.length);
	for (const [i, record] of records.entries()) {
		const [year, month, day] = record.day.split('-').map(Number);
		const date = new Date(Date.UTC(year, month - 1, day)).toLocaleDateString('en-GB', {
			day: 'numeric',
			month: 'short',
			year: 'numeric',
			timeZone: 'UTC'
		});
		await expect(items.nth(i)).toContainText(date);
		await expect(items.nth(i).getByText(kindNames[record.kind], { exact: true })).toBeVisible();
		await expect(items.nth(i)).toContainText(record.description);
	}
	await expect(items.first()).toContainText('2 Mar 2026');
	await expect(items.last()).toContainText('5 Jan 2026');
	await expect(page).toBeAccessible();
});

test('the change records card is closed with more than six, and says so with one and with none', async ({
	page
}) => {
	const year = { first: '2025-07-01', last: '2026-06-30' };
	expect(changeRecordsIn(year)).toHaveLength(8);
	await page.goto(`/?from=${year.first}&to=${year.last}`);

	const closed = changeRecordsCard(page, '8 change records in this period');
	await expect(closed).not.toHaveAttribute('open');
	await expect(closed.getByRole('listitem').first()).toBeHidden();
	await closed.getByText('8 change records in this period').click();
	await expect(closed.getByRole('listitem')).toHaveCount(8);
	await expect(closed.getByRole('listitem').first()).toBeVisible();

	const half = { first: '2025-07-01', last: '2025-12-31' };
	expect(changeRecordsIn(half)).toHaveLength(1);
	await page.goto(`/?from=${half.first}&to=${half.last}`);

	const one = changeRecordsCard(page, '1 change record in this period');
	await expect(one).toHaveAttribute('open');
	await expect(one.getByRole('listitem')).toHaveText([
		/1 Sept 2025\s*Provider\s*Provider gemini: switched on\./
	]);

	const first = { first: '2024-07-01', last: '2024-12-31' };
	expect(changeRecordsIn(first)).toHaveLength(0);
	await page.goto(`/?from=${first.first}&to=${first.last}`);

	const none = changeRecordsCard(page, 'No change records in this period');
	await expect(none).not.toHaveAttribute('open');
	await expect(none.getByRole('listitem')).toHaveCount(0);
});

test('the footer says what the tool measures', async ({ page }) => {
	await page.goto('/?from=2026-01-01&to=2026-03-31');

	await expect(page.getByRole('contentinfo')).toHaveText(
		'The tool measures what the providers’ APIs answer. A person using the ChatGPT, Claude or Gemini apps may get another answer.'
	);
});

test.describe('the address', () => {
	/** The heading's sentence, which says which period and comparison the address chose. */
	const summary = (page: Page) => page.getByText(/^How often AI assistants/);

	test('moves days outside the days with answers inside them, and swaps a reversed range', async ({
		page
	}) => {
		await page.goto('/?from=2020-01-01&to=2024-09-30');
		await expect(summary(page)).toContainText(`${range('1 Jul', '30 Sept 2024')} (92 days)`);

		await page.goto('/?from=2025-06-30&to=2025-01-06');
		await expect(summary(page)).toContainText(`${range('6 Jan', '30 Jun 2025')} (176 days)`);
	});

	test('chooses the comparison with cmp, and leaves an invalid one to the fallback', async ({
		page
	}) => {
		const quarter = '/?from=2026-01-01&to=2026-03-31';

		await page.goto(`${quarter}&cmp=prev`);
		await expect(summary(page)).toContainText(`compared with ${range('3 Oct', '31 Dec 2025')}.`);
		await expect(card(page, 'Exposure rate')).toContainText('the previous period');

		await page.goto(`${quarter}&cmp=year`);
		await expect(summary(page)).toContainText(`compared with ${range('1 Jan', '31 Mar 2025')}.`);

		await page.goto(`${quarter}&cmp=month`);
		await expect(summary(page)).toContainText(`compared with ${range('1 Jan', '31 Mar 2025')}.`);
		await expect(card(page, 'Exposure rate')).toContainText('a year earlier');
	});

	test('is kept by the header’s Overview tab, with each key at its default left out', async ({
		page
	}) => {
		const tab = page.getByRole('banner').getByRole('link', { name: 'Overview' });

		await page.goto('/?to=2026-03-31&from=2026-01-01&cmp=prev&other=1');
		await expect(tab).toHaveAttribute('href', '/?from=2026-01-01&to=2026-03-31&cmp=prev');
		await expect(tab).toHaveAttribute('aria-current', 'page');

		await page.goto('/?from=2020-01-01&to=2024-09-30&cmp=none');
		await expect(tab).toHaveAttribute('href', '/?from=2024-07-01&to=2024-09-30&cmp=none');

		await page.goto('/?p=28&cmp=fallback');
		await expect(tab).toHaveAttribute('href', '/?p=28');

		await page.goto('/?p=week&from=2026-02-30');
		await expect(tab).toHaveAttribute('href', '/');
	});

	test('is kept by the Overview tab while another view is shown', async ({ page }) => {
		const banner = page.getByRole('banner');
		const tab = banner.getByRole('link', { name: 'Overview' });
		// Once the page has hydrated, which it has when the browser has loaded all it needs.
		await page.goto('/?from=2026-01-01&to=2026-03-31&cmp=prev', { waitUntil: 'networkidle' });

		await banner.getByRole('link', { name: 'Settings' }).click();
		await expect(banner.getByRole('link', { name: 'Settings' })).toHaveAttribute(
			'aria-current',
			'page'
		);
		await expect(tab).toHaveAttribute('href', '/?from=2026-01-01&to=2026-03-31&cmp=prev');

		await tab.click();
		await expect(summary(page)).toContainText(
			`${range('1 Jan', '31 Mar 2026')} (90 days), compared with ${range('3 Oct', '31 Dec 2025')}.`
		);
	});

	// The one test that reads today's date, since the presets move with it.
	test('gives by default the last 90 days up to yesterday, and with p=28 the last 28, each compared as the fallback chooses', async ({
		page
	}) => {
		const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
		const yesterday = dayBefore(today);
		const write = (d: string) => new Date(`${d}T00:00:00Z`);
		const dates = new Intl.DateTimeFormat('en-GB', {
			day: 'numeric',
			month: 'short',
			year: 'numeric',
			timeZone: 'UTC'
		});

		for (const [query, days] of [
			['/', 90],
			['/?p=28', 28]
		] as const) {
			const period = { first: daysBefore(yesterday, days - 1), last: yesterday };
			const comparison = [aYearBefore(period), before(period)].find((d) =>
				storedAnswers.some(countedIn(d))
			);
			await page.goto(query);

			await expect(summary(page)).toHaveText(
				`How often AI assistants mention or cite Example Ltd: ${dates.formatRange(write(period.first), write(period.last))} (${days} days)` +
					(comparison
						? `, compared with ${dates.formatRange(write(comparison.first), write(comparison.last))}.`
						: ', with no comparison.')
			);
			const answers = storedAnswers.filter(countedIn(period));
			await expect(card(page, 'Exposure rate')).toContainText(`Basis: ${answers.length} answer`);
		}
	});
});

test('at phone width, the cards stack, and the page passes the accessibility check', async ({
	page
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/?from=2026-01-01&to=2026-03-31');

	const boxes = await Promise.all(cards.map(({ name }) => card(page, name).boundingBox()));
	expect(boxes[1]!.y).toBeGreaterThan(boxes[0]!.y + boxes[0]!.height);
	expect(boxes[2]!.y).toBeGreaterThan(boxes[1]!.y + boxes[1]!.height);
	expect(boxes.map((box) => box!.x)).toEqual([boxes[0]!.x, boxes[0]!.x, boxes[0]!.x]);
	await expect(page).toBeAccessible();
});

test('on a wide screen, the cards sit side by side', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await page.goto('/?from=2026-01-01&to=2026-03-31');

	const boxes = await Promise.all(cards.map(({ name }) => card(page, name).boundingBox()));
	expect(boxes.map((box) => box!.y)).toEqual([boxes[0]!.y, boxes[0]!.y, boxes[0]!.y]);
	expect(boxes[1]!.x).toBeGreaterThan(boxes[0]!.x + boxes[0]!.width);
	await expect(page).toBeAccessible();
});

test.describe('in Swedish', () => {
	test.use({ locale: 'sv-SE' });

	test('the heading, the cards, their changes, the change records and the footer are in Swedish, with numbers as Swedish writes them', async ({
		page
	}) => {
		const quarter = { first: '2026-01-01', last: '2026-03-31' };
		await page.goto(`/?from=${quarter.first}&to=${quarter.last}`);

		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Översikt');
		await expect(
			page.getByText(
				'Hur ofta AI-assistenter nämner eller hänvisar till Example Ltd: 1 jan.–31 mars 2026 (90 dagar), jämfört med 1 jan.–31 mars 2025.',
				{ exact: true }
			)
		).toBeVisible();
		const swedish = (text: string) => text.replaceAll('.', ',').replace(/%/, ' %');
		for (const [name, { hit, verb }] of [
			['Exponeringsgrad', { hit: exposes, verb: 'nämner eller hänvisar' }],
			['Omnämnandegrad', { hit: mentions, verb: 'nämner' }],
			['Hänvisningsgrad', { hit: cites, verb: 'hänvisar' }]
		] as const) {
			const now = countIn(quarter, hit);
			const then = countIn(aYearBefore(quarter), hit);
			await expect(card(page, name)).toContainText(swedish(cardValue(now)));
			await expect(card(page, name)).toContainText(
				`Underlag: ${now.basis} svar · ${now.withHit} ${verb}`
			);
			await expect(card(page, name)).toContainText(
				`${swedish(change(now, then).text).replace('pp', '%-enh.')} mot ${swedish(percent(then))} ett år tidigare`
			);
		}
		await expect(
			card(page, 'Exponeringsgrad').getByRole('button', { name: 'Vad exponeringsgraden betyder' })
		).toBeVisible();
		await expect(changeRecordsCard(page, '5 ändringsposter i den här perioden')).toContainText(
			'2 mars 2026'
		);
		await expect(
			changeRecordsCard(page, '5 ändringsposter i den här perioden').getByText('Fråga', {
				exact: true
			})
		).toHaveCount(3);
		await expect(page.getByRole('contentinfo')).toHaveText(
			'Verktyget mäter vad leverantörernas API:er svarar. Den som använder ChatGPT-, Claude- eller Gemini-apparna kan få ett annat svar.'
		);
		await expect(page).toBeAccessible();

		await page.goto('/?from=2025-02-01&to=2025-02-28');

		await expect(
			page.getByText('Inga svar i den här perioden med de här filtren.', { exact: true })
		).toBeVisible();

		await page.goto('/?from=2026-04-01&to=2026-06-30');

		await expect(page.getByText(/^\d+ svar från 29 juni 2026 väntar på analys/)).toBeVisible();
	});
});
