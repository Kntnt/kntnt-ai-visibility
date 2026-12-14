import type { Locator, Page } from '@playwright/test';
import { eq, inArray } from 'drizzle-orm';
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
