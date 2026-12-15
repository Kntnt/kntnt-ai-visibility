import type { Locator, Page } from '@playwright/test';
import { eq } from 'drizzle-orm';
import { organisation, providerSetting } from '#lib/server/db/schema.ts';
import { startApp } from '#test/browser/app.ts';
import { keyPlaying } from '#test/browser/playback-server.ts';
import { heldProviders, keySecret, putBack } from '#test/browser/providers.ts';
import { handedOver } from '#test/browser/run.ts';
import { showSection } from '#test/browser/settings.ts';
import { expect, test } from '#test/browser/signed-in.ts';
import { createTestDatabase } from '#test/database.ts';
import { sealKey } from '../../../worker/keys.ts';

// Example Ltd, with its administrator signed in, a schedule and Claude alone,
// switched on, which `providers.ts` describes, with a key secret and no key
// in `.env`. The app asks the playback server in place of the providers,
// which answers a call with the recording that its key names. Each test
// starts from the providers as the template has them, with no key stored.
// `api-keys-in-env.e2e.ts` and `api-keys-no-secret.e2e.ts` start the app
// with a key in `.env` and with no key secret.
test.use({ template: 'api-keys', keySecret });

test.beforeEach(async ({ app }) => putBack(app.database.db));

/** Claude's card in Settings' Providers section. */
function claudeCard(page: Page): Locator {
	return page
		.getByRole('region', { name: 'Providers', exact: true })
		.getByRole('group', { name: 'Claude', exact: true });
}

/** The bar that counts the changes not saved, with Review and save. */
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

test('an administrator enters a key, which saving tests, and the card then shows only its last four characters and when it was saved', async ({
	page,
	app
}) => {
	const key = keyPlaying('answer-without-search');
	await openSettings(page);
	const field = claudeCard(page).getByLabel('API key');
	await expect(field).toBeEnabled();
	await expect(field).toHaveAttribute('type', 'password');
	await expect(field).toHaveAccessibleDescription(/No key is saved yet\./);

	await field.fill(key);
	await expect(field).toHaveAccessibleDescription(/Changed/);
	await expect(bar(page)).toContainText('1 change is not saved');
	await bar(page).getByRole('button', { name: 'Review and save' }).click();
	const review = reviewDialog(page);
	await expect(listed(review, 'Changed without a change record')).toHaveText([
		'The API key of Claude, a new one ending in arch'
	]);
	await expect(listed(review, 'What takes time or costs')).toHaveText([
		'Testing Claude with a short call'
	]);
	await expect(review).not.toContainText(key);
	await review.getByRole('button', { name: 'Save' }).click();
	await expect(review).toContainText('The changes are saved.');
	await review.getByRole('button', { name: 'Close' }).first().click();

	await expect(field).toHaveValue('');
	await expect(field).toHaveAccessibleDescription(
		/^A key ending in arch, saved \d+ \w{3} \d{4}, \d\d:\d\d\. Enter another to replace it\.$/
	);
	await expect(
		claudeCard(page).getByText(/^Tested .+: claude-sonnet-5-5 answered\.$/)
	).toBeVisible();
	await expect(page.locator('body')).not.toContainText(key);
	const { claude } = await heldProviders(app.database.db);
	expect(claude).toMatchObject({ apiKeyLastFour: 'arch' });
	expect(claude.apiKeySavedAt).toBeInstanceOf(Date);
	expect(claude.sealedApiKey).toMatch(/^v1:/);
	expect(claude.sealedApiKey).not.toContain('answer-without-search');
	await expect(page).toBeAccessible();
});

test('a key whose test call fails is not saved, and the review says why', async ({ page, app }) => {
	await openSettings(page);
	await claudeCard(page).getByLabel('API key').fill(keyPlaying('refused-key'));
	await bar(page).getByRole('button', { name: 'Review and save' }).click();
	const review = reviewDialog(page);
	await review.getByRole('button', { name: 'Save' }).click();

	await expect(listed(review, 'A test call failed, so nothing was saved')).toHaveText([
		/^Claude: HTTP 401: .+ Trying again will not help\.$/
	]);
	const { claude } = await heldProviders(app.database.db);
	expect(claude).toMatchObject({ sealedApiKey: null, apiKeyLastFour: null });
});

test.describe('with a key saved under another key secret', () => {
	test.beforeEach(async ({ app }) => {
		const { db } = app.database;
		const [{ id }] = await db.select({ id: organisation.id }).from(organisation);
		await db
			.update(providerSetting)
			.set({
				sealedApiKey: sealKey('the key secret before it was changed', 'claude', 'sk-old-1234'),
				apiKeyLastFour: '1234',
				apiKeySavedAt: new Date('2026-12-01T09:00:00Z')
			})
			.where(eq(providerSetting.organisationId, id));
	});

	test('the card asks for the key again, which can then be saved', async ({ page, app }) => {
		await openSettings(page);
		const field = claudeCard(page).getByLabel('API key');

		await expect(field).toBeEnabled();
		await expect(field).toHaveAccessibleDescription(
			'The key saved 1 Dec 2026, 09:00, ending in 1234, can’t be read, since the key secret has changed. Enter the key again.'
		);
		await expect(page).toBeAccessible();

		await field.fill(keyPlaying('answer-without-search'));
		await bar(page).getByRole('button', { name: 'Review and save' }).click();
		const review = reviewDialog(page);
		await review.getByRole('button', { name: 'Save' }).click();
		await expect(review).toContainText('The changes are saved.');
		await review.getByRole('button', { name: 'Close' }).first().click();

		await expect(field).toHaveAccessibleDescription(/^A key ending in arch, saved /);
		const { claude } = await heldProviders(app.database.db);
		expect(claude).toMatchObject({ apiKeyLastFour: 'arch' });
	});

	test('a test call with the key that can’t be read fails, and saves nothing', async ({ page }) => {
		await openSettings(page);
		await claudeCard(page).getByLabel('Model', { exact: true }).fill('claude-opus-5-5');
		await bar(page).getByRole('button', { name: 'Review and save' }).click();
		const review = reviewDialog(page);
		await review.getByRole('button', { name: 'Save' }).click();

		await expect(listed(review, 'A test call failed, so nothing was saved')).toHaveText([
			'Claude: The API key saved in Settings can’t be read, since the key secret has changed or is missing. Enter the key again in Settings. Trying again will not help.'
		]);
	});
});

test.describe('in Swedish', () => {
	test.use({ locale: 'sv-SE' });

	test('the key’s field and its review are in Swedish', async ({ page }) => {
		await openSettings(page, 'Leverantörer');
		const field = page
			.getByRole('region', { name: 'Leverantörer', exact: true })
			.getByRole('group', { name: 'Claude', exact: true })
			.getByLabel('API-nyckel');
		await expect(field).toHaveAccessibleDescription(/Ingen nyckel är sparad än\./);

		await field.fill(keyPlaying('answer-without-search'));
		await page
			.getByRole('region', { name: 'Ändringar som inte är sparade' })
			.getByRole('button', { name: 'Granska och spara' })
			.click();
		const review = page.getByRole('dialog', { name: 'Granska och spara' });
		await expect(listed(review, 'Ändras utan ändringspost')).toHaveText([
			'API-nyckeln för Claude, en ny som slutar på arch'
		]);
		await expect(page).toBeAccessible();
	});

	test('a test call with no key fails in Swedish', async ({ page }) => {
		await openSettings(page, 'Leverantörer');
		await page
			.getByRole('region', { name: 'Leverantörer', exact: true })
			.getByRole('group', { name: 'Claude', exact: true })
			.getByLabel('Modell', { exact: true })
			.fill('claude-opus-5-5');
		await page
			.getByRole('region', { name: 'Ändringar som inte är sparade' })
			.getByRole('button', { name: 'Granska och spara' })
			.click();
		const review = page.getByRole('dialog', { name: 'Granska och spara' });
		await review.getByRole('button', { name: 'Spara' }).click();

		await expect(listed(review, 'Ett testanrop misslyckades, så inget sparades')).toHaveText([
			'Claude: Ingen API-nyckel är satt: ange en i Inställningar, eller sätt miljövariabeln AI_VISIBILITY_CLAUDE_API_KEY. Att försöka igen hjälper inte.'
		]);
		await expect(page).toBeAccessible();
	});
});

test('the app refuses to start with a key secret shorter than 32 characters, in one line', async () => {
	const run = handedOver();
	const database = await createTestDatabase(run.serverUrl, 'migrated');
	try {
		const starting = startApp(run.app, database.url, {
			playback: run.playback,
			apiKeys: {},
			keySecret: 'too short'
		});

		// All that the app wrote, after the harness's own line, with no stack trace.
		await expect(starting).rejects.toThrow(
			/:\nerror app: AI_VISIBILITY_KEY_SECRET has 9 characters; it needs at least 32\. Make one with openssl rand -base64 32\.\n$/
		);
	} finally {
		await database.drop();
	}
});
