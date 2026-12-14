import type { Locator, Page } from '@playwright/test';
import { apiKeys, claude, heldProviders, putBack } from '#test/browser/providers.ts';
import { expect, test } from '#test/browser/signed-in.ts';

// Example Ltd, with its administrator signed in, a schedule and Claude alone,
// which `providers.ts` describes. The app asks the playback server in place
// of the providers, with keys that make Claude answer, ChatGPT refuse its key
// and Gemini be overloaded. Each test starts from the providers as the
// template has them.
test.use({ template: 'providers', apiKeys });

test.beforeEach(async ({ app }) => putBack(app.database.db));

/** The Providers section of Settings. */
function providersSection(page: Page): Locator {
	return page.getByRole('region', { name: 'Providers', exact: true });
}

/** A provider's card, by the provider's name. */
function card(page: Page, name: string): Locator {
	return providersSection(page).getByRole('group', { name, exact: true });
}

/** Opens Settings, once it has hydrated, so that its fields change the draft. */
async function openSettings(page: Page): Promise<void> {
	await page.goto('/settings', { waitUntil: 'networkidle' });
}

test('Providers shows only the providers added, each card built from what its adapter declares, and offers the others', async ({
	page
}) => {
	await openSettings(page);
	const section = providersSection(page);

	const claudeCard = card(page, 'Claude');
	await expect(claudeCard.getByLabel('Model', { exact: true })).toHaveValue(claude.model);
	await expect(claudeCard.getByLabel('Effort')).toHaveValue(claude.effort);
	await expect(claudeCard.getByLabel('Effort').getByRole('option')).toHaveText([
		'low',
		'medium',
		'high',
		'xhigh',
		'max'
	]);
	await expect(claudeCard.getByLabel('Country')).toHaveValue('GB');
	await expect(claudeCard.getByLabel('Country').getByRole('option', { selected: true })).toHaveText(
		'United Kingdom'
	);
	await expect(claudeCard.getByRole('switch', { name: 'Web search' })).toBeChecked();
	await expect(claudeCard.getByLabel('Longest answer')).toHaveValue(String(claude.longestAnswer));
	await expect(claudeCard.getByRole('switch', { name: 'Switched on' })).toBeChecked();
	await expect(card(page, 'ChatGPT')).toHaveCount(0);
	await expect(card(page, 'Gemini')).toHaveCount(0);

	await section.getByRole('button', { name: 'Add provider' }).click();
	await expect(page.getByRole('menuitem')).toHaveText(['ChatGPT', 'Gemini']);
	await expect(page).toBeAccessible();
});
