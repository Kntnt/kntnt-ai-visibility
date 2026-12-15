import type { Locator, Page } from '@playwright/test';
import { dayAfter, daysBefore } from '#lib/days.ts';
import { wilson } from '#lib/server/intervals.ts';
import {
	changeRecordsIn,
	cites,
	competitors,
	countedIn,
	exposes,
	mentions,
	ownBrand,
	storedAnswers,
	type StoredAnswer
} from '#test/browser/measurement.ts';
import { expect, test } from '#test/browser/signed-in.ts';
import { interval, percent } from '#test/browser/overview.ts';

// The Overview's charts of the daily values, over the measurement of two
// years that test/browser/measurement.ts describes, with the administrator
// signed in. Each test counts the figures it expects in that description:
// a day's value is the share of the answers in the 28 days up to that day.
test.use({ template: 'measurement' });

type Hit = (brand: string) => (a: StoredAnswer) => boolean;

/** The answers counted in the 28 days up to a day, and those of them with a hit of a brand, the own brand unless another is given. */
function windowUpTo(day: string, hit: Hit, brand = ownBrand) {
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

/** Dates as the page writes a range of them in English, with thin spaces around the dash. */
const range = (first: string, last: string) => `${first}\u2009–\u2009${last}`;

const overTime = (page: Page) => page.getByRole('region', { name: 'Over time' });
const chart = (page: Page, name: string) => page.getByRole('figure', { name });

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

/** The labels of a chart's axis, left to right or bottom to top. */
const axisLabels = (figure: Locator, placement: 'left' | 'bottom') =>
	figure
		.locator(`.lc-axis.placement-${placement} .lc-axis-tick-label`)
		.evaluateAll((labels) => labels.map((label) => label.textContent?.trim() ?? ''));

/** How many pieces a chart's curve is drawn in: one, unless days with no answers break it. */
const piecesOf = async (figure: Locator, mark: string) =>
	((await figure.locator(`[data-mark="${mark}"]`).getAttribute('d')) ?? '').split('M').length - 1;

const quarter = { first: '2026-01-01', last: '2026-03-31' };

test('the Over time card says what its charts show, and holds a chart of each metric, in the order of the cards, with a key', async ({
	page
}) => {
	await page.goto(`/?from=${quarter.first}&to=${quarter.last}`);

	await expect(overTime(page)).toContainText(
		'Each point is the share of answers in the 28 days up to that day, so a curve moves more slowly than the days do. The cards above cover the whole period. Click a competitor to add its curve to all three charts.'
	);
	const metrics = ['Exposure rate', 'Mention rate', 'Citation rate'];
	await expect(overTime(page).getByRole('figure')).toHaveCount(3);
	for (const [i, metric] of metrics.entries()) {
		await expect(overTime(page).getByRole('figure').nth(i)).toHaveAccessibleName(metric);
		await expect(chart(page, metric).getByRole('application')).toHaveAccessibleName(
			`${metric} of Example Ltd per day, as a 28-day window. Use the arrow keys to read each day.`
		);
	}
	await expect(overTime(page)).toContainText('Example Ltd, with its 95% interval');
	await expect(overTime(page).getByRole('listitem')).toHaveText([
		`Same dates a year earlier, ${range('1 Jan', '31 Mar 2025')}`,
		'Change record'
	]);
});

test('the table lists each day of the period, newest first, with the own brand’s value of the 28 days up to it, its interval and basis, and the comparison’s value on the day in its place', async ({
	page
}) => {
	await page.goto(`/?from=${quarter.first}&to=${quarter.last}`, { waitUntil: 'networkidle' });

	for (const [name, hit] of [
		['Exposure rate', exposes],
		['Mention rate', mentions],
		['Citation rate', cites]
	] as const) {
		const figure = chart(page, name);
		await figure.getByRole('button', { name: 'Show as a table' }).click();
		await expect(figure.getByRole('button', { name: 'Show the chart' })).toBeFocused();
		await expect(figure.getByRole('application')).toHaveCount(0);

		const table = figure.getByRole('table', {
			name: `${name} of Example Ltd per day, newest first`
		});
		expect(await rowsOf(table)).toEqual([
			['Day', 'Example Ltd', '95% interval', 'Basis', 'Same dates a year earlier'],
			...daysOf(quarter.first, quarter.last)
				.reverse()
				.map((day) => {
					const now = windowUpTo(day, hit);
					return [
						dateOf(day),
						percent(now),
						interval(now),
						String(now.basis),
						percent(windowUpTo(daysBefore(day, 365), hit))
					];
				})
		]);
	}

	await expect(page).toBeAccessible();
	await chart(page, 'Exposure rate').getByRole('button', { name: 'Show the chart' }).click();
	await expect(chart(page, 'Exposure rate').getByRole('application')).toBeVisible();
});

test('a day with no answers in its 28 days has no value, and leaves a gap in the curve and its band', async ({
	page
}) => {
	// February 2025 has no answers, so the days from 24 February to 2 March have none in their 28 days.
	const period = { first: '2025-02-01', last: '2025-03-31' };
	await page.goto(`/?from=${period.first}&to=${period.last}`, { waitUntil: 'networkidle' });

	const figure = chart(page, 'Citation rate');
	expect(await piecesOf(figure, 'own')).toBe(2);
	expect(await piecesOf(figure, 'band')).toBe(2);
	// The comparison, the previous period, has answers in each of its days' 28 days.
	expect(await piecesOf(figure, 'comparison')).toBe(1);

	await figure.getByRole('button', { name: 'Show as a table' }).click();
	const rows = await rowsOf(figure.getByRole('table'));
	expect(rows[0]).toEqual(['Day', 'Example Ltd', '95% interval', 'Basis', 'The previous period']);
	const empty = rows.filter((row) => row[3] === '0').map((row) => row[0]);
	expect(empty).toEqual(daysOf('2025-02-24', '2025-03-02').reverse().map(dateOf));
	expect(rows.find((row) => row[0] === '26 Feb 2025')).toEqual([
		'26 Feb 2025',
		'–',
		'–',
		'0',
		percent(windowUpTo('2025-01-01', cites))
	]);

	// A year after, the year earlier is the comparison, and its curve has the gap.
	await page.goto(`/?from=${quarter.first}&to=${quarter.last}`, { waitUntil: 'networkidle' });
	expect(await piecesOf(chart(page, 'Citation rate'), 'own')).toBe(1);
	expect(await piecesOf(chart(page, 'Citation rate'), 'comparison')).toBe(2);
	await expect(chart(page, 'Citation rate').locator('[data-mark="comparison"]')).toHaveAttribute(
		'stroke-dasharray',
		'6 4'
	);
});

test('the days from the measurement start on are the only ones in the first windows, and with no comparison the chart draws none', async ({
	page
}) => {
	const period = { first: '2024-07-01', last: '2024-08-31' };
	await page.goto(`/?from=${period.first}&to=${period.last}&cmp=none`, {
		waitUntil: 'networkidle'
	});

	await expect(overTime(page).getByRole('listitem')).toHaveText(['Change record']);
	const figure = chart(page, 'Mention rate');
	await expect(figure.locator('[data-mark="comparison"]')).toHaveCount(0);
	await figure.getByRole('button', { name: 'Show as a table' }).click();
	const rows = await rowsOf(figure.getByRole('table'));
	expect(rows[0]).toEqual(['Day', 'Example Ltd', '95% interval', 'Basis']);
	// The trial run on 24 June 2024, before the measurement start, counts in no window.
	const first = windowUpTo('2024-07-01', mentions);
	expect(first.basis).toBe(storedAnswers.filter((a) => a.day === '2024-07-01').length);
	expect(rows.at(-1)).toEqual(['1 Jul 2024', percent(first), interval(first), String(first.basis)]);
});

test('the value axis starts at zero and ends at a round value just above the highest point, and the time axis labels from two to eight days as the width gives room', async ({
	page
}) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await page.goto(`/?from=${quarter.first}&to=${quarter.last}`, { waitUntil: 'networkidle' });

	// The highest points are the upper ends of the own brand's bands, at 64%, 52% and 45%.
	const highest = (hit: Hit) =>
		Math.max(
			...daysOf(quarter.first, quarter.last).map((day) => {
				const { withHit, basis } = windowUpTo(day, hit);
				return wilson(withHit, basis).high;
			})
		);
	expect([highest(exposes), highest(mentions), highest(cites)].map((v) => v.toFixed(2))).toEqual([
		'0.64',
		'0.52',
		'0.45'
	]);
	expect(await axisLabels(chart(page, 'Exposure rate'), 'left')).toEqual([
		'0%',
		'20%',
		'40%',
		'60%',
		'80%'
	]);
	expect(await axisLabels(chart(page, 'Mention rate'), 'left')).toEqual([
		'0%',
		'10%',
		'20%',
		'30%',
		'40%',
		'50%',
		'60%'
	]);
	expect(await axisLabels(chart(page, 'Citation rate'), 'left')).toEqual([
		'0%',
		'10%',
		'20%',
		'30%',
		'40%',
		'50%'
	]);
	const wide = await axisLabels(chart(page, 'Exposure rate'), 'bottom');
	expect(wide).toHaveLength(8);
	expect([wide[0], wide.at(-1)]).toEqual(['1 Jan', '31 Mar']);

	await page.setViewportSize({ width: 390, height: 844 });
	await expect
		.poll(() => axisLabels(chart(page, 'Exposure rate'), 'bottom'))
		.toEqual(['1 Jan', '31 Mar']);
	await expect(page).toBeAccessible();
});

test('while a competitor is shown, the band is not drawn, so the value axis ends just above the highest curve', async ({
	page
}) => {
	await page.goto(`/?from=${quarter.first}&to=${quarter.last}`, { waitUntil: 'networkidle' });
	await overTime(page)
		.getByRole('group', { name: 'Competitors' })
		.getByRole('button', { name: 'Clearbook', exact: true })
		.click();
	await expect(page.locator('[data-mark="competitor"]')).toHaveCount(3);

	// The highest points are now the own brand's curves, at 50%, 37% and 31%, above Clearbook's.
	const highest = (hit: Hit, brand: string) =>
		Math.max(
			...daysOf(quarter.first, quarter.last).map((day) => {
				const { withHit, basis } = windowUpTo(day, hit, brand);
				return withHit / basis;
			})
		);
	expect([exposes, mentions, cites].map((hit) => highest(hit, ownBrand).toFixed(2))).toEqual([
		'0.50',
		'0.37',
		'0.31'
	]);
	expect([exposes, mentions, cites].map((hit) => highest(hit, 'Clearbook').toFixed(2))).toEqual([
		'0.10',
		'0.10',
		'0.00'
	]);
	await expect
		.poll(() => axisLabels(chart(page, 'Exposure rate'), 'left'))
		.toEqual(['0%', '10%', '20%', '30%', '40%', '50%', '60%']);
	await expect
		.poll(() => axisLabels(chart(page, 'Mention rate'), 'left'))
		.toEqual(['0%', '10%', '20%', '30%', '40%']);
	await expect
		.poll(() => axisLabels(chart(page, 'Citation rate'), 'left'))
		.toEqual(['0%', '10%', '20%', '30%', '40%']);
});

test('hovering a day in one chart shows that day in all three, and the tooltip gives its value, interval and basis, the comparison’s, and its change records', async ({
	page
}) => {
	await page.setViewportSize({ width: 1280, height: 1000 });
	await page.goto(`/?from=${quarter.first}&to=${quarter.last}`, { waitUntil: 'networkidle' });
	const figures = ['Exposure rate', 'Mention rate', 'Citation rate'].map((n) => chart(page, n));
	await figures[1].scrollIntoViewIfNeeded();

	// The change records of 2 March 2026 sit on that day, so hovering above them shows it.
	const records = changeRecordsIn({ first: '2026-03-02', last: '2026-03-02' });
	const marker = figures[1].getByRole('button', { name: /^2 Mar 2026/ });
	const box = (await marker.boundingBox())!;
	const area = (await figures[1].getByRole('application').boundingBox())!;
	await page.mouse.move(box.x + box.width / 2, area.y + area.height / 2);

	const tooltip = page.getByRole('tooltip');
	await expect(tooltip).toHaveCount(1);
	await expect(figures[1].getByRole('tooltip')).toBeVisible();
	const now = windowUpTo('2026-03-02', mentions);
	const then = windowUpTo('2025-03-02', mentions);
	expect(then.basis).toBe(0);
	await expect(tooltip).toContainText('2 Mar 2026 Mention rate, the 28 days up to this day');
	await expect(tooltip).toContainText(
		`${percent(now)} Example Ltd ${interval(now)} · basis ${now.basis}`
	);
	await expect(tooltip).toContainText('– Same dates a year earlier 2 Mar 2025 · basis 0');
	for (const record of records) await expect(tooltip).toContainText(`▲ ${record.description}`);

	// Each chart shows the day with its crosshair, in the same place.
	const crosshairs = await Promise.all(
		figures.map((f) => f.locator('[data-mark="crosshair"]').boundingBox())
	);
	expect(crosshairs.map((c) => Math.round(c!.x))).toEqual(
		Array(3).fill(Math.round(crosshairs[0]!.x))
	);
	expect(Math.abs(crosshairs[0]!.x - (box.x + box.width / 2))).toBeLessThan(2);

	await page.mouse.move(area.x + area.width - 2, area.y + area.height / 2);
	const last = windowUpTo(quarter.last, mentions);
	const yearEarlier = windowUpTo('2025-03-31', mentions);
	await expect(tooltip).toContainText(`31 Mar 2026`);
	await expect(tooltip).toContainText(
		`${percent(last)} Example Ltd ${interval(last)} · basis ${last.basis}`
	);
	await expect(tooltip).toContainText(
		`${percent(yearEarlier)} Same dates a year earlier 31 Mar 2025 · basis ${yearEarlier.basis}`
	);

	await page.mouse.move(0, 0);
	await expect(page.locator('[data-mark="crosshair"]')).toHaveCount(0);
	await expect(page.getByRole('tooltip')).toHaveCount(0);
});

test('each change record is a triangle on its day that the keyboard reaches, and says its date, kind and description', async ({
	page
}) => {
	await page.goto(`/?from=${quarter.first}&to=${quarter.last}`, { waitUntil: 'networkidle' });
	const figure = chart(page, 'Exposure rate');

	const markers = figure.getByRole('button', { name: /^\d+ (Jan|Mar) 2026/ });
	await expect(markers).toHaveCount(2);
	const kinds = { provider: 'Provider', question: 'Question', 'tracked-brand': 'Tracked brand' };
	// After the chart, the keyboard reaches the triangles, left to right.
	await figure.getByRole('application').focus();
	for (const [i, day] of ['2026-01-05', '2026-03-02'].entries()) {
		const lines = changeRecordsIn({ first: day, last: day }).map(
			(r) => `${dateOf(day)} · ${kinds[r.kind as keyof typeof kinds]}: ${r.description}`
		);
		await page.keyboard.press('Tab');
		await expect(markers.nth(i)).toBeFocused();
		await expect(page.getByRole('tooltip')).toHaveCount(1);
		await expect(page.getByRole('tooltip')).toHaveText(lines.join(''));
	}
	await expect(page).toBeAccessible();
});

test('the keyboard reads each day, starting on the last, and the crosshair shows it in all three charts', async ({
	page
}) => {
	await page.goto(`/?from=${quarter.first}&to=${quarter.last}`, { waitUntil: 'networkidle' });
	const figure = chart(page, 'Citation rate');
	const status = figure.getByRole('status');

	await figure.getByRole('application').focus();
	await expect(figure.getByRole('tooltip')).toContainText('31 Mar 2026');
	const last = windowUpTo(quarter.last, cites);
	await expect(status).toHaveText(
		`31 Mar 2026. Example Ltd, ${percent(last)}, ${interval(last)} · basis ${last.basis}. Same dates a year earlier, ${percent(windowUpTo('2025-03-31', cites))}, 31 Mar 2025 · basis ${windowUpTo('2025-03-31', cites).basis}`
	);
	await expect(page.locator('[data-mark="crosshair"]')).toHaveCount(3);

	await page.keyboard.press('ArrowLeft');
	await expect(figure.getByRole('tooltip')).toContainText('30 Mar 2026');
	await expect(status).toContainText('30 Mar 2026.');
	await page.keyboard.press('Home');
	await expect(figure.getByRole('tooltip')).toContainText('1 Jan 2026');
	await page.keyboard.press('ArrowLeft');
	await expect(figure.getByRole('tooltip')).toContainText('1 Jan 2026');
	await page.keyboard.press('ArrowRight');
	await expect(figure.getByRole('tooltip')).toContainText('2 Jan 2026');
	const second = windowUpTo('2026-01-02', cites);
	await expect(status).toContainText(`Example Ltd, ${percent(second)}, ${interval(second)}`);
	await page.keyboard.press('End');
	await expect(figure.getByRole('tooltip')).toContainText('31 Mar 2026');
	await page.keyboard.press('ArrowRight');
	await expect(figure.getByRole('tooltip')).toContainText('31 Mar 2026');
	await expect(page).toBeAccessible();

	await page.keyboard.press('Shift+Tab');
	await expect(page.locator('[data-mark="crosshair"]')).toHaveCount(0);
});

/** The contrast of two colours, as WCAG works it out, from 1 to 21. */
function contrast(a: number[], b: number[]): number {
	const luminance = ([r, g, b]: number[]) => {
		const [lr, lg, lb] = [r, g, b].map((c) => {
			const s = c / 255;
			return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
		});
		return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
	};
	const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (high + 0.05) / (low + 0.05);
}

/** A colour as CSS gives it, such as "rgb(37, 125, 224)" or "rgba(37, 125, 224, 0.14)", as red, green, blue and alpha. */
function rgba(css: string): number[] {
	const [r, g, b, a = 1] = (css.match(/[\d.]+/g) ?? []).map(Number);
	return [r, g, b, a];
}

test('every mark of the charts, each competitor’s curve too, has a contrast of at least 3:1 with the card, and with the band where it is drawn, in both themes', async ({
	page
}) => {
	await page.goto(`/?from=${quarter.first}&to=${quarter.last}`, { waitUntil: 'networkidle' });
	const figure = chart(page, 'Exposure rate');
	const competitorsGroup = overTime(page).getByRole('group', { name: 'Competitors' });

	// First the comparison's curve and the band, then seven competitors'
	// curves, each in a colour of its own, which hide them.
	for (const shown of [[], competitors.slice(0, 7)]) {
		for (const name of shown) {
			await competitorsGroup.getByRole('button', { name, exact: true }).click();
		}
		await expect(figure.locator('[data-mark="competitor"]')).toHaveCount(shown.length);
		await figure.getByRole('application').focus();

		for (const theme of ['light', 'dark']) {
			await page.evaluate(
				(theme) => document.documentElement.setAttribute('data-theme', theme),
				theme
			);
			const colours = await figure.evaluate(async (figure) => {
				// Once the colours have changed to the theme's.
				await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined)));
				const style = (element: Element, property: string) =>
					getComputedStyle(element).getPropertyValue(property);
				const properties: Record<string, string> = {
					own: 'stroke',
					competitor: 'stroke',
					'band-edge': 'stroke',
					comparison: 'stroke',
					crosshair: 'stroke',
					dot: 'fill'
				};
				return {
					card: getComputedStyle(figure.closest('section')!).backgroundColor,
					band: figure.querySelector('[data-mark="band"]')
						? style(figure.querySelector('[data-mark="band"]')!, 'fill')
						: null,
					marks: [...figure.querySelectorAll('[data-mark]')].flatMap((element) => {
						const mark = element.getAttribute('data-mark')!;
						if (mark === 'change-record')
							return [[mark, style(element.querySelector('path')!, 'fill')]];
						return mark in properties ? [[mark, style(element, properties[mark])]] : [];
					})
				};
			});
			expect(new Set(colours.marks.map(([mark]) => mark))).toEqual(
				new Set([
					'own',
					...(shown.length === 0 ? ['band-edge', 'comparison'] : ['competitor']),
					'change-record',
					'crosshair',
					'dot'
				])
			);
			expect(colours.band === null).toBe(shown.length > 0);
			const competitorColours = colours.marks.filter(([mark]) => mark === 'competitor');
			expect(new Set(competitorColours.map(([, colour]) => colour)).size).toBe(shown.length);
			const card = rgba(colours.card);
			const backgrounds: [string, number[]][] = [['card', card]];
			if (colours.band !== null) {
				const [r, g, b, a] = rgba(colours.band);
				backgrounds.push(['band', [r, g, b].map((c, i) => c * a + card[i] * (1 - a))]);
			}
			for (const [mark, colour] of colours.marks) {
				for (const [behind, background] of backgrounds) {
					expect(
						contrast(rgba(colour), background),
						`${mark} ${colour} on the ${behind} in the ${theme} theme`
					).toBeGreaterThanOrEqual(3);
				}
			}
		}
	}
});

test.describe('in Swedish', () => {
	test.use({ locale: 'sv-SE' });

	/** A share or an interval as Swedish writes it, with a decimal comma and a space before the per cent sign. */
	const swedish = (text: string) =>
		text.replaceAll('.', ',').replaceAll('%', ' %').replaceAll(' to ', ' till ');

	test('the card, its charts, their table, tooltips and change records are in Swedish, with numbers as Swedish writes them', async ({
		page
	}) => {
		await page.goto(`/?from=${quarter.first}&to=${quarter.last}`, { waitUntil: 'networkidle' });

		const card = page.getByRole('region', { name: 'Över tid' });
		await expect(card).toContainText(
			'Varje punkt är andelen svar under de 28 dagarna fram till den dagen, så en kurva rör sig långsammare än dagarna gör. Korten ovan gäller hela perioden. Klicka på en konkurrent för att lägga till dess kurva i alla tre diagrammen.'
		);
		await expect(card).toContainText('Example Ltd, med sitt 95 %-intervall');
		await expect(card.getByRole('listitem')).toHaveText([
			'Samma datum ett år tidigare, 1 jan.–31 mars 2025',
			'Ändringspost'
		]);
		for (const [i, metric] of ['Exponeringsgrad', 'Omnämnandegrad', 'Hänvisningsgrad'].entries()) {
			await expect(card.getByRole('application').nth(i)).toHaveAccessibleName(
				`${metric} för Example Ltd per dag, som ett mätfönster på 28 dagar. Använd piltangenterna för att läsa varje dag.`
			);
		}

		const figure = chart(page, 'Omnämnandegrad');
		await figure.getByRole('application').focus();
		const last = windowUpTo(quarter.last, mentions);
		const tooltip = figure.getByRole('tooltip');
		await expect(tooltip).toContainText('31 mars 2026');
		await expect(tooltip).toContainText('Omnämnandegrad, de 28 dagarna fram till den här dagen');
		await expect(tooltip).toContainText(`${swedish(interval(last))} · underlag ${last.basis}`);
		await expect(tooltip).toContainText(
			`Samma datum ett år tidigare 31 mars 2025 · underlag ${windowUpTo('2025-03-31', mentions).basis}`
		);

		await page.keyboard.press('Tab');
		await expect(page.getByRole('tooltip')).toHaveCount(1);
		// The change records of the period's first day with any, in Swedish.
		const records = changeRecordsIn({ first: '2026-01-05', last: '2026-01-05' });
		expect(records.map((r) => r.kind)).toEqual(['provider', 'question', 'question']);
		await expect(page.getByRole('tooltip')).toContainText(
			`5 jan. 2026 · Leverantör: ${records[0].swedish}`
		);
		await expect(page.getByRole('tooltip')).toContainText(
			`5 jan. 2026 · Fråga: ${records[2].swedish}`
		);
		await expect(page).toBeAccessible();

		await figure.getByRole('button', { name: 'Visa som tabell' }).click();
		const rows = await rowsOf(
			figure.getByRole('table', { name: 'Omnämnandegrad för Example Ltd per dag, senaste först' })
		);
		expect(rows.slice(0, 2)).toEqual([
			['Dag', 'Example Ltd', '95 %-intervall', 'Underlag', 'Samma datum ett år tidigare'],
			[
				'31 mars 2026',
				swedish(percent(last)),
				swedish(interval(last)),
				String(last.basis),
				swedish(percent(windowUpTo('2025-03-31', mentions)))
			]
		]);
		await expect(figure.getByRole('button', { name: 'Visa diagrammet' })).toBeVisible();
		await expect(page).toBeAccessible();
	});
});
