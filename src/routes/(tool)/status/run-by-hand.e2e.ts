import type { Locator, Page } from '@playwright/test';
import { expect, test } from '#test/browser/signed-in.ts';
import { work } from '#test/browser/worker.ts';

// The example organisation, imported, with no runs, and its administrator
// signed in: three active questions and two providers switched on, Claude
// and ChatGPT.
test.use({ template: 'run-by-hand' });

/** When a run started, as Status shows it, such as "14 Dec 2026, 10:14", in either language. */
const started = /^\d{1,2} \w+\.? \d{4},? \d{2}:\d{2}$/;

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
	await expect(page.getByText('Run started: 6 calls.')).toBeVisible();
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
