import type { Locator, Page } from '@playwright/test';
import { eq, inArray, sql } from 'drizzle-orm';
import { providerSetting, question, run } from '#lib/server/db/schema.ts';
import { expect, test } from '#test/browser/signed-in.ts';
import { addTestUser, signIn } from '#test/browser/users.ts';
import { work } from '#test/browser/worker.ts';

// The example organisation, imported, with no runs, and its administrator
// signed in: three active questions and two providers switched on, Claude
// and ChatGPT.
test.use({ template: 'run-by-hand' });

/** When a run started, as Status shows it, such as "14 Dec 2026, 10:14", in either language. */
const started = /^\d{1,2} \w+\.? \d{4},? \d{2}:\d{2}$/;

/** The region of the page that holds its toasts. */
function toasts(page: Page): Locator {
	return page.getByRole('region', { name: /^(Notifications|Aviseringar)/ });
}

/** The cells of the newest run's row in Status's table of runs. */
function newestRun(page: Page): Locator {
	return page
		.getByRole('region', { name: 'Runs', exact: true })
		.locator('tbody')
		.getByRole('row')
		.first()
		.getByRole('cell');
}

test('an administrator starts a run after the confirmation, and Status shows it going until the worker has made its calls', async ({
	page,
	app
}) => {
	await page.clock.install();
	await page.goto('/status');

	await page.getByRole('button', { name: 'Start a run' }).click();
	const confirmation = page.getByRole('dialog', { name: 'Start a run?' });
	await expect(confirmation).toContainText('3 questions × 2 providers = 6 calls');
	await expect(page).toBeAccessible();
	await confirmation.getByRole('button', { name: 'Start a run' }).click();

	await expect(confirmation).toBeHidden();
	await expect(toasts(page)).toContainText('Run started: 6 calls.');
	await expect(newestRun(page)).toHaveText([started, 'By hand', 'Running', '0', '0', '6']);
	await expect(
		page.getByText('A run is going, so this page updates itself every ten seconds.')
	).toBeVisible();

	// The app only puts the calls on the queue: until the worker makes them, they wait.
	await page.clock.runFor(10_000);
	await expect(newestRun(page)).toHaveText([started, 'By hand', 'Running', '0', '0', '6']);

	await work(app);
	await page.clock.runFor(10_000);

	await expect(newestRun(page)).toHaveText([started, 'By hand', 'Complete', '6', '0', '0']);
	await expect(page.getByText(/this page updates itself/)).toBeHidden();
});

test('a run that fails to start says so where the administrator is, with a reference that the log holds', async ({
	page,
	app
}) => {
	const { db } = app.database;
	await page.goto('/status', { waitUntil: 'networkidle' });
	const runsBefore = await db.$count(run);
	// As a fault inside the tool would, the database refuses every new run.
	await db.execute(
		sql.raw(`create function refuse_run() returns trigger language plpgsql
			as $$ begin raise exception 'a fault inside the tool'; end $$;
			create trigger refuse_run before insert on run
			for each row execute function refuse_run()`)
	);
	try {
		await page.getByRole('button', { name: 'Start a run' }).click();
		await page.getByRole('dialog').getByRole('button', { name: 'Start a run' }).click();

		const toast = toasts(page).getByRole('listitem').filter({
			hasText: 'The run could not be started.'
		});
		await expect(toast).toContainText(
			'Something went wrong in the tool. Try again, and if it happens again, tell whoever runs the server.'
		);
		const reference = /Reference: ([0-9A-Z]{8})/.exec((await toast.textContent())!)![1];
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Status');
		await expect(page.getByRole('button', { name: 'Start a run' })).toBeVisible();
		expect(await db.$count(run)).toBe(runsBefore);
		await expect
			.poll(() => app.logged())
			.toContain(
				`error app [${reference}]: POST /(tool)/status?/start, role administrator: a fault inside the tool`
			);
	} finally {
		await db.execute(sql`drop trigger refuse_run on run; drop function refuse_run()`);
	}
});

test('a run asked for without an answer says that the tool can’t tell whether it started', async ({
	page,
	context
}) => {
	await page.goto('/status', { waitUntil: 'networkidle' });
	await page.getByRole('button', { name: 'Start a run' }).click();
	await context.setOffline(true);
	try {
		await page.getByRole('dialog').getByRole('button', { name: 'Start a run' }).click();

		await expect(toasts(page)).toContainText(
			'The tool did not answer, so it can’t tell whether the run started.'
		);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Status');
		await expect(page.getByRole('dialog')).toHaveCount(0);
	} finally {
		await context.setOffline(false);
	}
});

test('a run that the tool doesn’t answer within 30 seconds says that it can’t tell whether it started', async ({
	page
}) => {
	await page.clock.install();
	await page.goto('/status', { waitUntil: 'networkidle' });
	// The tool never answers.
	await page.route(
		(url) => url.search === '?/start',
		() => {}
	);
	await page.getByRole('button', { name: 'Start a run' }).click();
	const confirmation = page.getByRole('dialog', { name: 'Start a run?' });
	await confirmation.getByRole('button', { name: 'Start a run' }).click();

	await page.clock.runFor(29_000);
	await expect(confirmation).toBeVisible();
	await page.clock.runFor(1_000);

	await expect(toasts(page)).toContainText(
		'The tool did not answer, so it can’t tell whether the run started.'
	);
	await expect(confirmation).toBeHidden();
	await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('an update that fails, as when the network is cut, keeps the page as it is, says so, and tries again at the next', async ({
	page,
	context,
	app
}) => {
	await page.clock.install();
	await page.goto('/status');
	await page.getByRole('button', { name: 'Start a run' }).click();
	await page.getByRole('dialog').getByRole('button', { name: 'Start a run' }).click();
	await expect(newestRun(page)).toHaveText([started, 'By hand', 'Running', '0', '0', '6']);

	await context.setOffline(true);
	try {
		await page.clock.runFor(10_000);

		await expect(page.getByText(/^Couldn’t update at \d{2}:\d{2}\. Trying again\.$/)).toBeVisible();
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Status');
		await expect(newestRun(page)).toHaveText([started, 'By hand', 'Running', '0', '0', '6']);
		await expect(page).toBeAccessible();
	} finally {
		await context.setOffline(false);
	}

	await work(app);
	await page.clock.runFor(10_000);
	await expect(newestRun(page)).toHaveText([started, 'By hand', 'Complete', '6', '0', '0']);
	await expect(page.getByText(/Couldn’t update/)).toBeHidden();
});

test('with no provider switched on, or no active question, the button says why a run can’t start, and the server starts none', async ({
	page,
	app
}) => {
	const { db } = app.database;
	const active = await db
		.select({ id: question.id })
		.from(question)
		.where(eq(question.status, 'active'));
	const switchedOn = await db
		.select({ id: providerSetting.id })
		.from(providerSetting)
		.where(eq(providerSetting.switchedOn, true));
	const button = page.getByRole('button', { name: 'Start a run' });
	const runsBefore = await db.$count(run);

	try {
		// A page loaded before the providers were switched off is refused, and then says why.
		await page.goto('/status', { waitUntil: 'networkidle' });
		await db.update(providerSetting).set({ switchedOn: false });
		await button.click();
		await page.getByRole('dialog').getByRole('button', { name: 'Start a run' }).click();
		const noProvider = 'A run can’t start: no provider is switched on.';
		await expect(toasts(page)).toContainText(noProvider);
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await expect(button).toHaveAttribute('aria-disabled', 'true');
		expect(await db.$count(run)).toBe(runsBefore);

		await page.reload({ waitUntil: 'networkidle' });
		await expect(button).toHaveAttribute('aria-disabled', 'true');
		await expect(button).toHaveAccessibleDescription(noProvider);
		await button.hover();
		await expect(page.getByRole('tooltip')).toHaveText(noProvider);
		// Reached by the keyboard, it says why, and opens nothing.
		await page.mouse.move(0, 0);
		await button.focus();
		await expect(page.getByRole('tooltip')).toHaveText(noProvider);
		await page.keyboard.press('Enter');
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await expect(page).toBeAccessible();

		await db.update(question).set({ status: 'paused' });
		await page.reload();
		await expect(button).toHaveAccessibleDescription(
			'A run can’t start: there is no active question, and no provider is switched on.'
		);

		await db
			.update(providerSetting)
			.set({ switchedOn: true })
			.where(
				inArray(
					providerSetting.id,
					switchedOn.map((p) => p.id)
				)
			);
		await page.reload();
		await expect(button).toHaveAccessibleDescription(
			'A run can’t start: there is no active question.'
		);

		// The server refuses too, as when the page was loaded before the settings changed.
		const response = await page.request.post('/status?/start', {
			form: {},
			headers: { origin: app.url }
		});
		expect(response.status()).toBe(409);
		expect(await db.$count(run)).toBe(runsBefore);
	} finally {
		// As the template has it, for the tests after this one.
		await db
			.update(question)
			.set({ status: 'active' })
			.where(
				inArray(
					question.id,
					active.map((q) => q.id)
				)
			);
		await db
			.update(providerSetting)
			.set({ switchedOn: true })
			.where(
				inArray(
					providerSetting.id,
					switchedOn.map((p) => p.id)
				)
			);
	}
});

test.describe('in Swedish', () => {
	test.use({ locale: 'sv-SE' });

	test('Start a run, its confirmation and its toast are in Swedish', async ({ page, app }) => {
		await page.clock.install();
		await page.goto('/status');

		await page.getByRole('button', { name: 'Starta en körning' }).click();
		const confirmation = page.getByRole('dialog', { name: 'Starta en körning?' });
		await expect(confirmation).toContainText(
			'Varje aktiv fråga ställs till varje påslagen leverantör, en gång. Leverantörerna tar betalt för anropen.'
		);
		await expect(confirmation).toContainText('3 frågor × 2 leverantörer = 6 anrop');
		await expect(confirmation.getByRole('button', { name: 'Avbryt' })).toBeVisible();
		await expect(page).toBeAccessible();
		await confirmation.getByRole('button', { name: 'Starta en körning' }).click();

		await expect(toasts(page)).toContainText('Körningen har startat: 6 anrop.');
		const runs = page.getByRole('region', { name: 'Körningar', exact: true });
		const newest = runs.locator('tbody').getByRole('row').first().getByRole('cell');
		await expect(newest).toHaveText([started, 'Manuellt', 'Pågår', '0', '0', '6']);

		await work(app);
		await page.clock.runFor(10_000);
		await expect(newest).toHaveText([started, 'Manuellt', 'Klar', '6', '0', '0']);
	});

	test('a failed update and a run asked for without an answer say so in Swedish', async ({
		page,
		context
	}) => {
		await page.clock.install();
		await page.goto('/status');
		await page.getByRole('button', { name: 'Starta en körning' }).click();
		await context.setOffline(true);
		try {
			await page.getByRole('dialog').getByRole('button', { name: 'Starta en körning' }).click();

			await expect(toasts(page)).toContainText(
				'Verktyget svarade inte, så det går inte att veta om körningen startade.'
			);
			await expect(
				page.getByText(/^Det gick inte att uppdatera kl\. \d{2}:\d{2}\. Försöker igen\.$/)
			).toBeVisible();
		} finally {
			await context.setOffline(false);
		}
	});
});

test.describe('an observer', () => {
	test.use({ storageState: { cookies: [], origins: [] } });

	test('is refused a run by hand, with 403', async ({ page, app }) => {
		const { db } = app.database;
		const password = 'a password long enough';
		const grace = await addTestUser(app, { name: 'Grace Hopper', password });
		await signIn(page, grace.email, password);
		const runsBefore = await db.$count(run);

		const response = await page.request.post('/status?/start', {
			form: {},
			headers: { origin: app.url }
		});

		expect(response.status()).toBe(403);
		expect(await db.$count(run)).toBe(runsBefore);
	});
});
