import type { Locator, Page } from '@playwright/test';
import { held, putBack } from '#test/browser/draft.ts';
import { expect, test } from '#test/browser/signed-in.ts';

// The example organisation, with its administrator signed in, and a few
// answers from Claude, which `draft.ts` describes. Each test starts from the
// settings as the template has them.
test.use({ template: 'settings-draft' });

test.beforeEach(async ({ app }) => putBack(app.database.db));

/** A section of Settings, by its heading. */
function section(page: Page, name: string): Locator {
	return page.getByRole('region', { name, exact: true });
}

/** The bar that counts the changes not saved, with Review and save, and Discard. */
function bar(page: Page): Locator {
	return page.getByRole('region', { name: 'Changes not saved' });
}

test('Organisation and Schedule show the settings, with the slug, which can’t be changed, and the calls a month', async ({
	page
}) => {
	await page.goto('/settings');

	const organisation = section(page, 'Organisation');
	await expect(organisation.getByLabel('Name', { exact: true })).toHaveValue(held.name);
	await expect(organisation.getByText('example', { exact: true })).toBeVisible();
	await expect(organisation.getByRole('textbox', { name: 'Slug' })).toHaveCount(0);
	await expect(organisation.getByLabel('Time zone')).toHaveValue(held.timeZone);
	await expect(organisation.getByLabel('Endings')).toHaveValue('s');
	await expect(organisation.getByLabel('Measurement start')).toHaveValue(held.measurementStart);

	const schedule = section(page, 'Schedule');
	await expect(schedule.getByLabel('Times a week')).toHaveValue(String(held.timesAWeek));
	await expect(schedule.getByLabel('Time of day')).toHaveValue(held.timeOfDay);
	// 3 active questions × 2 providers switched on × 2 times a week × 52 ÷ 12.
	await expect(schedule).toContainText(
		'About 52 calls a month: 3 questions, 2 providers, 2 times a week'
	);

	await expect(bar(page)).toBeHidden();
	await expect(page).toBeAccessible();
});

test('a changed field is marked, the bar counts the changes, and a field changed back is no longer one', async ({
	page
}) => {
	await page.goto('/settings', { waitUntil: 'networkidle' });
	const organisation = section(page, 'Organisation');
	const name = organisation.getByLabel('Name', { exact: true });

	await name.fill('Example Group');
	await expect(name).toHaveAccessibleDescription('Changed');
	await expect(bar(page)).toContainText('1 change is not saved');

	const schedule = section(page, 'Schedule');
	await schedule.getByLabel('Times a week').selectOption('4');
	await schedule.getByLabel('Time of day').fill('07:30');
	await expect(bar(page)).toContainText('3 changes are not saved');
	// The calls a month follow the draft.
	await expect(schedule).toContainText(
		'About 104 calls a month: 3 questions, 2 providers, 4 times a week'
	);
	await expect(page).toBeAccessible();

	await name.fill(held.name);
	await expect(name).not.toHaveAccessibleDescription(/Changed/);
	await expect(bar(page)).toContainText('2 changes are not saved');
	await schedule.getByLabel('Times a week').selectOption('2');
	await schedule.getByLabel('Time of day').fill('06:00');
	await expect(bar(page)).toBeHidden();
});
