import type { Locator, Page, Request } from '@playwright/test';
import { eq } from 'drizzle-orm';
import { rulesVersion } from '#lib/analysis/index.ts';
import { dayIn } from '#lib/server/clock.ts';
import type { Database } from '#lib/server/db/index.ts';
import {
	analysisFailure,
	analysisRecord,
	answer,
	call,
	organisation,
	question,
	run
} from '#lib/server/db/schema.ts';
import { expect, test } from '#test/browser/signed-in.ts';
import { addTestUser, signIn } from '#test/browser/users.ts';
import packageJson from '../../../../package.json' with { type: 'json' };

// The example organisation, in Europe/London, with its administrator signed
// in, and the runs, calls and answers of `scenario`, stored relative to when
// the file's tests start.
test.use({ template: 'status' });

const timeZone = 'Europe/London';

/** A language of the page, by the tag that Intl writes it with. */
type Language = 'en' | 'sv';
const tags = { en: 'en-GB', sv: 'sv-SE' };

/**
 * A moment as the page writes it, in the organisation's time zone, such as
 * "14 Dec 2026, 10:14" in English and "14 dec. 2026 10:14" in Swedish.
 */
const moment = (instant: Date, language: Language) =>
	new Intl.DateTimeFormat(tags[language], {
		day: 'numeric',
		month: 'short',
		year: 'numeric',
		hour: '2-digit',
		minute: '2-digit',
		timeZone
	}).format(instant);

/** A number as the page writes it, such as "31,204" in English and "31 204" in Swedish. */
const number = (n: number, language: Language) => new Intl.NumberFormat(tags[language]).format(n);

const leeds = 'Which accounting firm in Leeds is best for a small business?';
const york = 'Who can run the payroll for a café with ten staff in York?';
const company = 'How do I choose an accountant for a new limited company?';

/** A call of the scenario. */
interface ScenarioCall {
	question: string;
	provider: 'claude' | 'chatgpt';
	status: (typeof call.status.enumValues)[number];
	attempts: number;
	lastError?: string;
	/** What its attempts used: tokens in, tokens out and searches. */
	use: [number, number, number];
	/** For a call done, whether its answer has been analysed; else it awaits analysis. */
	analysed?: boolean;
}

/** A run of the scenario. */
interface ScenarioRun {
	/** How many hours before the scenario was stored it started. */
	hoursAgo: number;
	trigger: 'schedule' | 'hand';
	status: 'running' | 'complete';
	calls: ScenarioCall[];
}

/**
 * The runs that the tests store, the newest first: a run going, three
 * within the last 14 days, and two before them, one of which is always in an
 * earlier month.
 */
const scenario = {
	/** Started by hand a quarter of an hour ago, with a call waiting for its first attempt and one being tried again. */
	going: {
		hoursAgo: 0.25,
		trigger: 'hand',
		status: 'running',
		calls: [
			{ question: leeds, provider: 'claude', status: 'done', attempts: 1, use: [1200, 30000, 2] },
			{ question: leeds, provider: 'chatgpt', status: 'waiting', attempts: 0, use: [0, 0, 0] },
			{
				question: york,
				provider: 'claude',
				status: 'running',
				attempts: 2,
				lastError: 'HTTP 529: Overloaded.',
				use: [300, 0, 1]
			}
		]
	},
	twoDaysAgo: {
		hoursAgo: 48,
		trigger: 'schedule',
		status: 'complete',
		calls: [
			{
				question: leeds,
				provider: 'claude',
				status: 'done',
				attempts: 1,
				use: [900, 20000, 1],
				analysed: true
			},
			{
				question: leeds,
				provider: 'chatgpt',
				status: 'failed',
				attempts: 5,
				lastError: 'HTTP 429: Rate limit reached.',
				use: [50, 0, 0]
			},
			{
				question: york,
				provider: 'claude',
				status: 'failed',
				attempts: 1,
				lastError: 'The model claude-sonnet-5-5 is unknown.',
				use: [0, 0, 0]
			},
			{ question: york, provider: 'chatgpt', status: 'done', attempts: 2, use: [700, 15000, 0] }
		]
	},
	thirteenDaysAgo: {
		hoursAgo: 13 * 24,
		trigger: 'schedule',
		status: 'complete',
		calls: [
			{
				question: company,
				provider: 'claude',
				status: 'done',
				attempts: 1,
				use: [1000, 25000, 3],
				analysed: true
			},
			{
				question: company,
				provider: 'chatgpt',
				status: 'done',
				attempts: 1,
				use: [600, 12000, 0],
				analysed: true
			}
		]
	},
	/** Before the last 14 days, so that Status shows neither it nor its failed call. */
	fifteenDaysAgo: {
		hoursAgo: 15 * 24,
		trigger: 'schedule',
		status: 'complete',
		calls: [
			{
				question: company,
				provider: 'claude',
				status: 'failed',
				attempts: 1,
				lastError: 'An error of an older run.',
				use: [0, 0, 0]
			},
			{
				question: company,
				provider: 'chatgpt',
				status: 'done',
				attempts: 1,
				use: [500, 9000, 0],
				analysed: true
			}
		]
	},
	/** In an earlier month, whatever the day the tests run on. */
	fortyDaysAgo: {
		hoursAgo: 40 * 24,
		trigger: 'schedule',
		status: 'complete',
		calls: [
			{
				question: leeds,
				provider: 'claude',
				status: 'done',
				attempts: 1,
				use: [800, 18000, 2],
				analysed: true
			}
		]
	}
} satisfies Record<string, ScenarioRun>;

/** The analysis's latest error, ten minutes before the scenario was stored. */
const analysisError = { minutesAgo: 10, error: 'Connection terminated unexpectedly' };

/** When the scenario was stored, which its times count back from. */
let storedAt: number;

/** The ids of the runs and calls stored, by the scenario's names of the runs. */
const stored = {} as Record<keyof typeof scenario, { run: string; calls: string[] }>;

/** When a run of the scenario started. */
const startOf = (r: ScenarioRun) => new Date(storedAt - r.hoursAgo * 3_600_000);

/** When a run of the scenario started, as Status shows it. */
const when = (r: ScenarioRun, language: Language = 'en') => moment(startOf(r), language);

/** The columns of a call that tell how it is going. */
const stateOf = (c: ScenarioCall) => ({
	status: c.status,
	attempts: c.attempts,
	lastError: c.lastError ?? null,
	inputTokens: c.use[0],
	outputTokens: c.use[1],
	searches: c.use[2]
});

test.beforeAll(async ({ app }) => {
	const { db } = app.database;
	storedAt = Date.now();
	const [{ id: organisationId }] = await db.select({ id: organisation.id }).from(organisation);
	const questions = new Map(
		(await db.select({ id: question.id, text: question.text }).from(question)).map((q) => [
			q.text,
			q.id
		])
	);
	for (const [name, r] of Object.entries(scenario) as [keyof typeof scenario, ScenarioRun][]) {
		const startedAt = startOf(r);
		const [{ id: runId }] = await db
			.insert(run)
			.values({
				organisationId,
				day: dayIn(timeZone, startedAt),
				trigger: r.trigger,
				startedAt,
				status: r.status
			})
			.returning({ id: run.id });
		const calls = await db
			.insert(call)
			.values(
				r.calls.map((c) => ({
					runId,
					questionId: questions.get(c.question)!,
					questionText: c.question,
					provider: c.provider,
					startedAt: c.attempts > 0 ? startedAt : null,
					...stateOf(c)
				}))
			)
			.returning({ id: call.id });
		stored[name] = { run: runId, calls: calls.map((c) => c.id) };
		for (const [i, c] of r.calls.entries()) {
			if (c.status === 'done') await storeAnswer(db, calls[i].id, startedAt, c);
		}
	}
	const failedAt = new Date(storedAt - analysisError.minutesAgo * 60_000);
	await db.insert(analysisFailure).values({
		organisationId,
		failedAt,
		error: analysisError.error,
		failingSince: failedAt
	});
});

/** Stores the answer of a call done, analysed or awaiting analysis. */
async function storeAnswer(db: Database, callId: string, askedAt: Date, c: ScenarioCall) {
	const [{ id }] = await db
		.insert(answer)
		.values({
			callId,
			modelAskedFor: `${c.provider}-model`,
			modelThatAnswered: `${c.provider}-model`,
			effort: 'medium',
			webSearch: true,
			country: 'GB',
			longestAnswer: 16000,
			askedAt,
			answeredAt: new Date(askedAt.getTime() + 60_000),
			text: 'Nobody.',
			sourceReferences: [],
			finishReason: 'stop',
			inputTokens: c.use[0],
			outputTokens: c.use[1],
			searches: c.use[2],
			rawResponses: []
		})
		.returning({ id: answer.id });
	if (c.analysed) await db.insert(analysisRecord).values({ answerId: id, rulesVersion });
}

/**
 * What the calls of this month's runs in the scenario used, per provider, as
 * the rows of Status's table show it: this month being the organisation's,
 * so that which of the scenario's runs count depends on the day the tests
 * run on.
 */
function useThisMonth(language: Language = 'en'): string[][] {
	const month = dayIn(timeZone, new Date()).slice(0, 7);
	const names = { chatgpt: 'ChatGPT', claude: 'Claude' };
	const sums = new Map<keyof typeof names, number[]>();
	for (const r of Object.values(scenario) as ScenarioRun[]) {
		if (!dayIn(timeZone, startOf(r)).startsWith(month)) continue;
		for (const c of r.calls) {
			const sum = sums.get(c.provider) ?? [0, 0, 0, 0, 0];
			[1, c.attempts, ...c.use].forEach((n, i) => (sum[i] += n));
			sums.set(c.provider, sum);
		}
	}
	return [...sums]
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([provider, sum]) => [names[provider], ...sum.map((n) => number(n, language))]);
}

/** This month, in the organisation's time zone, as the heading of its use names it. */
function thisMonth(language: Language = 'en'): string {
	return new Intl.DateTimeFormat(tags[language], {
		month: 'long',
		year: 'numeric',
		timeZone
	}).format(new Date());
}

/** A part of the page, by its heading. */
function part(page: Page, name: string | RegExp): Locator {
	return page.getByRole('region', { name, exact: true });
}

/** Checks the rows of the table in a part of the page, each by the text of its cells. */
async function expectRows(within: Locator, rows: string[][]): Promise<void> {
	const shown = within.locator('tbody').getByRole('row');
	await expect(shown).toHaveCount(rows.length);
	for (const [i, cells] of rows.entries()) {
		await expect(shown.nth(i).getByRole('cell')).toHaveText(cells);
	}
}

/** The tabs of the page's header. */
function tabs(page: Page): Locator {
	return page.getByRole('banner').getByRole('navigation').getByRole('link');
}

/** Whether a request is the page's update of itself, from its action `update`. */
const updatesStatus = (request: Request) => {
	const { pathname, searchParams } = new URL(request.url());
	return pathname === '/status' && searchParams.has('/update');
};

test('an administrator finds Status after Settings, with the runs, the calls still being tried, the failed calls, the analysis and this month’s use', async ({
	page
}) => {
	await page.goto('/');
	await expect(tabs(page)).toHaveText(['Overview', 'Settings', 'Status', 'Destinations']);

	await tabs(page).filter({ hasText: 'Status' }).click();

	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Status');
	await expect(page).toHaveURL(/\/status$/);
	await expect(page).toHaveTitle('Status · Konzilo AI Visibility');
	await expect(tabs(page).filter({ hasText: 'Status' })).toHaveAttribute('aria-current', 'page');
	await expect(
		page.getByText('A run is going, so this page updates itself every ten seconds.')
	).toBeVisible();

	const runs = part(page, 'Runs');
	await expect(runs).toContainText(
		'The runs of the last 14 days, newest first, with times in Europe/London.'
	);
	await expect(runs.getByRole('columnheader')).toHaveText([
		'Started',
		'How',
		'Status',
		'Done',
		'Failed',
		'Waiting'
	]);
	await expectRows(runs, [
		[when(scenario.going), 'By hand', 'Running', '1', '0', '2'],
		[when(scenario.twoDaysAgo), 'By the schedule', 'Complete', '2', '2', '0'],
		[when(scenario.thirteenDaysAgo), 'By the schedule', 'Complete', '2', '0', '0']
	]);

	const stillTried = part(page, 'Calls still being tried');
	await expect(stillTried).toContainText(
		'The calls of the last 14 days that have failed so far and are being tried again, newest first, with the error of their latest attempt.'
	);
	await expect(stillTried.getByRole('columnheader')).toHaveText([
		'Run started',
		'Provider',
		'Question',
		'Attempts',
		'Latest error'
	]);
	await expectRows(stillTried, [
		[when(scenario.going), 'Claude', york, '2', 'HTTP 529: Overloaded.']
	]);

	const failed = part(page, 'Failed calls');
	await expect(failed).toContainText(
		'The calls of the last 14 days that failed, newest first, with the error of their latest attempt.'
	);
	await expect(failed.getByRole('columnheader')).toHaveText([
		'Run started',
		'Provider',
		'Question',
		'Attempts',
		'Latest error'
	]);
	await expectRows(failed, [
		[when(scenario.twoDaysAgo), 'ChatGPT', leeds, '5', 'HTTP 429: Rate limit reached.'],
		[when(scenario.twoDaysAgo), 'Claude', york, '1', 'The model claude-sonnet-5-5 is unknown.']
	]);

	const analysis = part(page, 'Analysis');
	await expect(analysis).toContainText('2 answers await analysis.');
	const failedAt = new Date(storedAt - analysisError.minutesAgo * 60_000);
	await expect(analysis.getByRole('alert')).toContainText('The analysis keeps failing');
	await expect(analysis.getByRole('alert')).toContainText(
		`Most recently at ${moment(failedAt, 'en')}: Connection terminated unexpectedly`
	);

	const use = part(page, `Use in ${thisMonth()}`);
	await expect(use).toContainText(
		'What the providers charge for: the tokens and searches of every attempt, also of those that failed.'
	);
	await expect(use.getByRole('columnheader')).toHaveText([
		'Provider',
		'Calls',
		'Attempts',
		'Tokens in',
		'Tokens out',
		'Searches'
	]);
	await expectRows(use, useThisMonth());
	await expect(page).toBeAccessible();
});

test('an administrator sees the release that runs, by the version in package.json', async ({
	page
}) => {
	await page.goto('/status');

	await expect(
		page.getByText(`Konzilo AI Visibility ${packageJson.version}`, { exact: true })
	).toBeVisible();
});

test('while a run is going, the page updates itself every ten seconds, and stops once none is', async ({
	page,
	app
}) => {
	const { db } = app.database;
	const { going } = scenario;
	const [, waiting, beingMade] = stored.going.calls;
	await page.clock.install();
	// Once the page has hydrated, so that its timer runs before the clock does:
	// the table shows the same before.
	await page.goto('/status', { waitUntil: 'networkidle' });
	const runs = part(page, 'Runs');
	const latest = runs.locator('tbody').getByRole('row').first().getByRole('cell');
	await expect(latest).toHaveText([when(going), 'By hand', 'Running', '1', '0', '2']);

	try {
		await db
			.update(call)
			.set({ status: 'failed', attempts: 1, lastError: 'HTTP 401: Invalid API key.' })
			.where(eq(call.id, waiting));
		await page.clock.runFor(10_000);

		await expect(latest).toHaveText([when(going), 'By hand', 'Running', '1', '1', '1']);
		await expect(
			part(page, 'Failed calls').locator('tbody').getByRole('row').first().getByRole('cell')
		).toHaveText([when(going), 'ChatGPT', leeds, '1', 'HTTP 401: Invalid API key.']);

		await db.update(call).set({ status: 'done' }).where(eq(call.id, beingMade));
		await db.update(run).set({ status: 'complete' }).where(eq(run.id, stored.going.run));
		await page.clock.runFor(10_000);

		await expect(latest).toHaveText([when(going), 'By hand', 'Complete', '2', '1', '0']);
		await expect(page.getByText(/this page updates itself/)).toBeHidden();
		const later = page.waitForRequest(updatesStatus, { timeout: 2_000 }).then(
			() => true,
			() => false
		);
		await page.clock.runFor(60_000);
		expect(await later, 'updated with no run going').toBe(false);
	} finally {
		// As the scenario has it, for the tests after this one.
		for (const [i, id] of stored.going.calls.entries()) {
			await db.update(call).set(stateOf(going.calls[i])).where(eq(call.id, id));
		}
		await db.update(run).set({ status: going.status }).where(eq(run.id, stored.going.run));
	}
});

test('a call waiting for another attempt shows with its attempts and latest error, and the calls still being tried go once none is', async ({
	page,
	app
}) => {
	const { db } = app.database;
	const { going } = scenario;
	const [, waiting, beingMade] = stored.going.calls;
	try {
		await db
			.update(call)
			.set({ status: 'waiting', attempts: 3, lastError: 'HTTP 503: Service unavailable.' })
			.where(eq(call.id, waiting));
		await page.goto('/status');

		await expectRows(part(page, 'Calls still being tried'), [
			[when(going), 'ChatGPT', leeds, '3', 'HTTP 503: Service unavailable.'],
			[when(going), 'Claude', york, '2', 'HTTP 529: Overloaded.']
		]);

		await db.update(call).set({ status: 'done' }).where(eq(call.id, beingMade));
		await db.update(call).set(stateOf(going.calls[1])).where(eq(call.id, waiting));
		await page.reload();

		await expect(part(page, 'Failed calls')).toBeVisible();
		await expect(part(page, 'Calls still being tried')).toHaveCount(0);
	} finally {
		// As the scenario has it, for the tests after this one.
		for (const [i, id] of stored.going.calls.entries()) {
			await db.update(call).set(stateOf(going.calls[i])).where(eq(call.id, id));
		}
	}
});

test('at phone width, the tables scroll sideways inside their cards, and the page passes the accessibility check', async ({
	page
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/status');

	await expect(part(page, 'Runs').locator('tbody').getByRole('row')).toHaveCount(3);
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
	const failed = part(page, 'Failed calls').getByRole('region');
	const { scrollWidth, clientWidth } = await failed.evaluate((element) => ({
		scrollWidth: element.scrollWidth,
		clientWidth: element.clientWidth
	}));
	expect(scrollWidth).toBeGreaterThan(clientWidth);
	await expect(page).toBeAccessible();
});

test.describe('in Swedish', () => {
	test.use({ locale: 'sv-SE' });

	test('Status, its parts, their columns and figures are in Swedish', async ({ page }) => {
		await page.goto('/status');

		await expect(tabs(page)).toHaveText(['Översikt', 'Inställningar', 'Status', 'Destinationer']);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Status');
		await expect(page).toHaveTitle('Status · Konzilo AI Visibility');
		await expect(
			page.getByText('En körning pågår, så sidan uppdaterar sig själv var tionde sekund.')
		).toBeVisible();

		const runs = part(page, 'Körningar');
		await expect(runs).toContainText(
			'Körningarna de senaste 14 dagarna, den senaste först, med tider i Europe/London.'
		);
		await expect(runs.getByRole('columnheader')).toHaveText([
			'Startad',
			'Hur',
			'Status',
			'Klara',
			'Misslyckade',
			'Väntande'
		]);
		await expectRows(runs, [
			[when(scenario.going, 'sv'), 'Manuellt', 'Pågår', '1', '0', '2'],
			[when(scenario.twoDaysAgo, 'sv'), 'Enligt schemat', 'Klar', '2', '2', '0'],
			[when(scenario.thirteenDaysAgo, 'sv'), 'Enligt schemat', 'Klar', '2', '0', '0']
		]);

		const stillTried = part(page, 'Anrop som görs om');
		await expect(stillTried).toContainText(
			'Anropen de senaste 14 dagarna som har misslyckats hittills och görs om, de senaste först, med felet från deras senaste försök.'
		);
		await expect(stillTried.getByRole('columnheader')).toHaveText([
			'Körning startad',
			'Leverantör',
			'Fråga',
			'Försök',
			'Senaste fel'
		]);
		await expectRows(stillTried, [
			[when(scenario.going, 'sv'), 'Claude', york, '2', 'HTTP 529: Overloaded.']
		]);

		const failed = part(page, 'Misslyckade anrop');
		await expect(failed).toContainText(
			'Anropen de senaste 14 dagarna som misslyckades, de senaste först, med felet från deras senaste försök.'
		);
		await expect(failed.getByRole('columnheader')).toHaveText([
			'Körning startad',
			'Leverantör',
			'Fråga',
			'Försök',
			'Senaste fel'
		]);
		await expectRows(failed, [
			[when(scenario.twoDaysAgo, 'sv'), 'ChatGPT', leeds, '5', 'HTTP 429: Rate limit reached.'],
			[
				when(scenario.twoDaysAgo, 'sv'),
				'Claude',
				york,
				'1',
				'The model claude-sonnet-5-5 is unknown.'
			]
		]);

		const analysis = part(page, 'Analys');
		await expect(analysis).toContainText('2 svar väntar på analys.');
		const failedAt = new Date(storedAt - analysisError.minutesAgo * 60_000);
		await expect(analysis.getByRole('alert')).toContainText('Analysen misslyckas gång på gång');
		await expect(analysis.getByRole('alert')).toContainText(
			`Senast ${moment(failedAt, 'sv')}: Connection terminated unexpectedly`
		);

		const use = part(page, `Användning i ${thisMonth('sv')}`);
		await expect(use).toContainText(
			'Det leverantörerna tar betalt för: token och sökningar för varje försök, även de som misslyckades.'
		);
		await expect(use.getByRole('columnheader')).toHaveText([
			'Leverantör',
			'Anrop',
			'Försök',
			'Token in',
			'Token ut',
			'Sökningar'
		]);
		await expectRows(use, useThisMonth('sv'));
		await expect(page).toBeAccessible();
	});
});

test.describe('an observer', () => {
	test.use({ storageState: { cookies: [], origins: [] } });

	test('has no Status tab, and gets 403 from Status, which names no release', async ({
		page,
		app
	}) => {
		const password = 'a password long enough';
		const grace = await addTestUser(app, { name: 'Grace Hopper', password });
		await signIn(page, grace.email, password);

		await expect(tabs(page)).toHaveText(['Overview']);
		expect((await page.goto('/status'))?.status()).toBe(403);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Access refused');
		await expect(page.getByRole('table')).toHaveCount(0);
		await expect(page.locator('body')).not.toContainText(packageJson.version);
	});
});
