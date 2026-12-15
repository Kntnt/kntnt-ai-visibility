import type { Locator, Page } from '@playwright/test';
import { putBack } from '#test/browser/no-settings.ts';
import { keyPlaying } from '#test/browser/playback-server.ts';
import { keySecret } from '#test/browser/providers.ts';
import { showSection } from '#test/browser/settings.ts';
import { expect, test } from '#test/browser/signed-in.ts';
import { addTestUser, signIn } from '#test/browser/users.ts';

// Example Ltd, made by the set-up page, with no other settings, as `link`
// leaves an installation, and its administrator signed in. The app has a key
// secret and no key in `.env`, so that a key is entered in Settings, and asks
// the playback server in place of the providers, which answers a call with
// the recording that its key names. Each test starts from no settings.
test.use({ template: 'no-settings', keySecret });

test.beforeEach(async ({ app }) => putBack(app.database.db));

/** The Overview's note of what the settings lack. */
function note(page: Page): Locator {
	return page.getByRole('region', { name: 'The settings are not finished' });
}

/** Opens the Overview, once it has hydrated. */
async function openOverview(page: Page): Promise<void> {
	await page.goto('/', { waitUntil: 'networkidle' });
}

/** Follows the note's link to Settings, and waits until Settings has hydrated, so that its fields change the draft. */
async function followToSettings(page: Page): Promise<void> {
	await note(page).getByRole('link', { name: 'Finish them in Settings' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Settings');
	await page.waitForLoadState('networkidle');
}

/** Reviews the draft and saves it, as the review was confirmed. */
async function reviewAndSave(page: Page): Promise<void> {
	await page
		.getByRole('region', { name: 'Changes not saved' })
		.getByRole('button', { name: 'Review and save' })
		.click();
	const review = page.getByRole('dialog', { name: 'Review and save' });
	await review.getByRole('button', { name: 'Save' }).click();
	await expect(review).toContainText('The changes are saved.');
	await review.getByRole('button', { name: 'Close' }).first().click();
}

test('the note lists what the settings lack, less and less as Settings fills them in, in any order, until it goes away', async ({
	page
}) => {
	await openOverview(page);
	await expect(note(page).getByRole('listitem')).toHaveText([
		'the schedule',
		'a provider switched on, with an API key',
		'the own brand',
		'an active question'
	]);
	await expect(note(page)).toContainText('They still lack:');
	await expect(note(page).getByRole('link', { name: 'Finish them in Settings' })).toHaveAttribute(
		'href',
		'/settings'
	);
	await expect(page.getByText(/docker compose/)).toHaveCount(0);
	await expect(page).toBeAccessible();

	// The sections in another order than the page's: Questions first, the
	// schedule last.
	await followToSettings(page);
	const questions = await showSection(page, 'Questions');
	await questions.getByLabel('Add a question').fill('Which accountancy firm is best in Leeds?');
	await questions.getByRole('button', { name: 'Add', exact: true }).click();
	await reviewAndSave(page);
	await openOverview(page);
	await expect(note(page).getByRole('listitem')).toHaveText([
		'the schedule',
		'a provider switched on, with an API key',
		'the own brand'
	]);

	await followToSettings(page);
	const brands = await showSection(page, 'Tracked brands');
	await brands.getByLabel('Own brand').fill('Example Ltd');
	await brands.getByRole('button', { name: 'Add own brand' }).click();
	await reviewAndSave(page);
	await openOverview(page);
	await expect(note(page).getByRole('listitem')).toHaveText([
		'the schedule',
		'a provider switched on, with an API key'
	]);

	// A provider switched off is still missing.
	await followToSettings(page);
	const providers = await showSection(page, 'Providers');
	await providers.getByRole('button', { name: 'Add provider' }).click();
	await page.getByRole('menuitem', { name: 'Claude' }).click();
	const claude = providers.getByRole('group', { name: 'Claude', exact: true });
	await claude.getByRole('switch', { name: 'Switched on' }).click();
	await reviewAndSave(page);
	await openOverview(page);
	await expect(note(page).getByRole('listitem')).toHaveText([
		'the schedule',
		'a provider switched on, with an API key'
	]);

	await followToSettings(page);
	await showSection(page, 'Providers');
	await claude.getByRole('switch', { name: 'Switched on' }).click();
	await claude.getByLabel('API key').fill(keyPlaying('answer-without-search'));
	await reviewAndSave(page);
	await openOverview(page);
	await expect(note(page).getByRole('listitem')).toHaveText(['the schedule']);

	// With one thing missing, the link leads to its section.
	await expect(note(page).getByRole('link', { name: 'Finish them in Settings' })).toHaveAttribute(
		'href',
		'/settings#schedule'
	);
	await followToSettings(page);
	const schedule = page.getByRole('region', { name: 'Schedule', exact: true });
	await expect(schedule).toBeVisible();
	await expect(page.getByRole('region', { name: 'Organisation', exact: true })).toHaveCount(0);
	await schedule.getByLabel('Times a week').selectOption('2');
	await schedule.getByLabel('Time of day').fill('06:00');
	await reviewAndSave(page);
	await openOverview(page);
	await expect(page.getByText('No answers in this period with these filters.')).toBeVisible();
	await expect(note(page)).toHaveCount(0);
});

for (const { role, name } of [
	{ role: 'observer', name: 'Olive Observer' },
	{ role: 'integrator', name: 'Ivy Integrator' }
] as const) {
	test.describe(`signed in as an ${role}`, () => {
		test.use({ storageState: { cookies: [], origins: [] } });

		test('the note lists what the settings lack, and says that an administrator must finish them, with no link', async ({
			app,
			page
		}) => {
			const password = 'a password of their own';
			const user = await addTestUser(app, { name, role, password });
			await signIn(page, user.email, password);

			await expect(page.getByRole('heading', { level: 1 })).toHaveText('Overview');
			await expect(note(page).getByRole('listitem')).toHaveText([
				'the schedule',
				'a provider switched on, with an API key',
				'the own brand',
				'an active question'
			]);
			await expect(note(page)).toContainText('An administrator must finish the settings.');
			await expect(note(page).getByRole('link')).toHaveCount(0);
			await expect(page.getByText(/docker compose/)).toHaveCount(0);
			await expect(page).toBeAccessible();
		});
	});
}

test.describe('in Swedish', () => {
	test.use({ locale: 'sv-SE' });

	test('the note is in Swedish', async ({ page }) => {
		await openOverview(page);

		const swedish = page.getByRole('region', { name: 'Inställningarna är inte klara' });
		await expect(swedish).toContainText('De saknar fortfarande:');
		await expect(swedish.getByRole('listitem')).toHaveText([
			'schemat',
			'en påslagen leverantör med en API-nyckel',
			'det egna varumärket',
			'en aktiv fråga'
		]);
		await expect(
			swedish.getByRole('link', { name: 'Gör klart dem i Inställningar' })
		).toBeVisible();
		await expect(page).toBeAccessible();
	});
});
