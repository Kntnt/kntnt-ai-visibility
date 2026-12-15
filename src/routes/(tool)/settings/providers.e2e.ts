import type { Locator, Page } from '@playwright/test';
import { apiKeys, claude, heldProviders, putBack } from '#test/browser/providers.ts';
import { showSection } from '#test/browser/settings.ts';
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

/** The bar that counts the changes not saved, with Review and save, and Discard. */
function bar(page: Page): Locator {
	return page.getByRole('region', { name: 'Changes not saved' });
}

/** The dialog of the review, which Review and save opens. */
function reviewDialog(page: Page): Locator {
	return page.getByRole('dialog', { name: 'Review and save' });
}

/** The items of a list in a part of the review, by its heading. */
function listed(review: Locator, part: string): Locator {
	return review.getByRole('region', { name: part, exact: true }).getByRole('listitem');
}

/**
 * Opens Settings at its Providers section, by its heading in the page's
 * language, once it has hydrated, so that its fields change the draft.
 */
async function openSettings(page: Page, providers = 'Providers'): Promise<void> {
	await page.goto('/settings', { waitUntil: 'networkidle' });
	await showSection(page, providers);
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

test('an administrator changes a provider’s settings, saving tests it first, and its card says when it was tested and which model answered', async ({
	page,
	app
}) => {
	await openSettings(page);
	const claudeCard = card(page, 'Claude');
	await claudeCard.getByLabel('Model', { exact: true }).fill('claude-opus-5-5');
	await claudeCard.getByLabel('Effort').selectOption('high');
	await claudeCard.getByLabel('Country').selectOption({ label: 'Sweden' });
	await claudeCard.getByRole('switch', { name: 'Web search' }).click();
	await claudeCard.getByLabel('Longest answer').fill('8000');
	await expect(claudeCard.getByLabel('Model', { exact: true })).toHaveAccessibleDescription(
		/Changed/
	);
	await expect(bar(page)).toContainText('5 changes are not saved');

	await bar(page).getByRole('button', { name: 'Review and save' }).click();
	const review = reviewDialog(page);
	await expect(listed(review, 'What takes time or costs')).toHaveText([
		'Testing Claude with a short call'
	]);
	await review.getByRole('button', { name: 'Save' }).click();
	await expect(review).toContainText('The changes are saved.');
	await review.getByRole('button', { name: 'Close' }).first().click();

	// The playback server's recording reports the model that answered.
	await expect(claudeCard.getByText(/^Tested .+: claude-sonnet-5-5 answered\.$/)).toBeVisible();
	await expect(bar(page)).toBeHidden();
	const { claude: saved } = await heldProviders(app.database.db);
	expect(saved).toMatchObject({
		model: 'claude-opus-5-5',
		effort: 'high',
		country: 'SE',
		webSearch: false,
		longestAnswer: 8000,
		modelThatAnsweredTest: 'claude-sonnet-5-5',
		// The test call's answer is no answer, and its model no model reported.
		reportedModel: null
	});
	expect(saved.testedAt).toBeInstanceOf(Date);
	await expect(page).toBeAccessible();
});

test('a failed test call saves nothing, and the review shows each provider’s error and whether trying again may help', async ({
	page,
	app
}) => {
	await openSettings(page);
	await providersSection(page).getByRole('button', { name: 'Add provider' }).click();
	await page.getByRole('menuitem', { name: 'ChatGPT' }).click();
	await providersSection(page).getByRole('button', { name: 'Add provider' }).click();
	await page.getByRole('menuitem', { name: 'Gemini' }).click();
	// A new card has the settings its adapter gives it, switched on.
	await expect(card(page, 'ChatGPT')).toContainText('Added');
	await expect(card(page, 'ChatGPT').getByRole('switch', { name: 'Switched on' })).toBeChecked();
	await expect(providersSection(page).getByRole('button', { name: 'Add provider' })).toBeHidden();

	await bar(page).getByRole('button', { name: 'Review and save' }).click();
	const review = reviewDialog(page);
	await expect(listed(review, 'What takes time or costs')).toHaveText([
		'Testing ChatGPT with a short call',
		'Testing Gemini with a short call'
	]);
	await review.getByRole('button', { name: 'Save' }).click();

	await expect(listed(review, 'A test call failed, so nothing was saved')).toHaveText([
		'ChatGPT: HTTP 401: Incorrect API key provided: sk-proj-*********************0000. You can find your API key at https://platform.openai.com/account/api-keys. Trying again will not help.',
		'Gemini: HTTP 503: The model is overloaded. Please try again later. Trying again may help.'
	]);
	await expect(page).toBeAccessible();
	expect(Object.keys(await heldProviders(app.database.db))).toEqual(['claude']);

	// The draft is kept, to put right.
	await review.getByRole('button', { name: 'Cancel' }).click();
	await expect(bar(page)).toContainText('2 changes are not saved');
});

test('a provider switched off is shown dimmed, and saved without a test call', async ({
	page,
	app
}) => {
	await openSettings(page);
	await providersSection(page).getByRole('button', { name: 'Add provider' }).click();
	await page.getByRole('menuitem', { name: 'ChatGPT' }).click();
	const chatgptCard = card(page, 'ChatGPT');
	await expect(chatgptCard).not.toContainText('Switched off');
	await chatgptCard.getByRole('switch', { name: 'Switched on' }).click();
	await expect(chatgptCard).toContainText('Switched off');
	await expect(chatgptCard).toHaveCSS('border-style', 'dashed');
	await expect(card(page, 'Claude')).toHaveCSS('border-style', 'solid');

	await bar(page).getByRole('button', { name: 'Review and save' }).click();
	const review = reviewDialog(page);
	await expect(review.getByRole('region', { name: 'The change records it makes' })).toBeVisible();
	// ChatGPT's key is refused, so a test call would fail the save.
	await expect(review.getByRole('region', { name: 'What takes time or costs' })).toHaveCount(0);
	await review.getByRole('button', { name: 'Save' }).click();
	await expect(review).toContainText('The changes are saved.');
	await review.getByRole('button', { name: 'Close' }).first().click();

	await expect(chatgptCard).not.toContainText('Added');
	await expect(chatgptCard).toContainText('Switched off');
	await expect(chatgptCard).not.toContainText('Tested');
	const { chatgpt } = await heldProviders(app.database.db);
	expect(chatgpt).toMatchObject({ switchedOn: false, testedAt: null });
	await expect(page).toBeAccessible();
});

test('a provider that takes no country, such as Gemini, has no country on its card', async ({
	page
}) => {
	await openSettings(page);
	await providersSection(page).getByRole('button', { name: 'Add provider' }).click();
	await page.getByRole('menuitem', { name: 'Gemini' }).click();

	const geminiCard = card(page, 'Gemini');
	await expect(geminiCard.getByLabel('Model', { exact: true })).toHaveValue('gemini-3.8-flash');
	await expect(geminiCard.getByLabel('Effort').getByRole('option')).toHaveText([
		'minimal',
		'low',
		'medium',
		'high',
		'xhigh'
	]);
	await expect(geminiCard.getByLabel('Country')).toHaveCount(0);
	await expect(card(page, 'Claude').getByLabel('Country')).toHaveCount(1);
});

test.describe('in Swedish', () => {
	test.use({ locale: 'sv-SE' });

	test('the cards, Add provider and a failed test call are in Swedish', async ({ page }) => {
		await openSettings(page, 'Leverantörer');
		const section = page.getByRole('region', { name: 'Leverantörer', exact: true });
		const claudeCard = section.getByRole('group', { name: 'Claude', exact: true });
		await expect(claudeCard.getByLabel('Modell', { exact: true })).toHaveValue(claude.model);
		await expect(claudeCard.getByLabel('Ansträngning')).toHaveValue(claude.effort);
		await expect(claudeCard.getByLabel('Land').getByRole('option', { selected: true })).toHaveText(
			'Storbritannien'
		);
		await expect(claudeCard.getByRole('switch', { name: 'Webbsökning' })).toBeChecked();
		await expect(claudeCard.getByRole('switch', { name: 'Påslagen' })).toBeChecked();
		await expect(claudeCard.getByLabel('Längsta svar')).toHaveAccessibleDescription(
			'I tokens, från 1 till 128 000.'
		);

		await section.getByRole('button', { name: 'Lägg till leverantör' }).click();
		await page.getByRole('menuitem', { name: 'ChatGPT' }).click();
		const chatgptCard = section.getByRole('group', { name: 'ChatGPT', exact: true });
		await expect(chatgptCard).toContainText('Tillagd');
		await page
			.getByRole('region', { name: 'Ändringar som inte är sparade' })
			.getByRole('button', { name: 'Granska och spara' })
			.click();
		const review = page.getByRole('dialog', { name: 'Granska och spara' });
		await expect(listed(review, 'Det som tar tid eller kostar')).toHaveText([
			'Testar ChatGPT med ett kort anrop'
		]);
		await review.getByRole('button', { name: 'Spara' }).click();
		await expect(listed(review, 'Ett testanrop misslyckades, så inget sparades')).toContainText([
			/^ChatGPT: HTTP 401: .+ Att försöka igen hjälper inte\.$/
		]);
		await expect(page).toBeAccessible();
		await review.getByRole('button', { name: 'Avbryt' }).click();

		await chatgptCard.getByRole('switch', { name: 'Påslagen' }).click();
		await expect(chatgptCard).toContainText('Avslagen');
		await expect(page).toBeAccessible();
	});
});
