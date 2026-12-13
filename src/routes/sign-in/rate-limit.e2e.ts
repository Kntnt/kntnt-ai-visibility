import type { Page } from '@playwright/test';
import { expect, newClientAddress, test } from '#test/browser/test.ts';
import { administrator } from '#test/browser/templates.ts';

// The example organisation, set up with one administrator. Each test is a
// client of its own, at an address of its own, as Caddy forwards it.
test.use({ template: 'administrator' });

/** Fills in the sign-in form, in either language, sends it, and waits for the response. */
async function signIn(page: Page, password: string): Promise<void> {
	await page.getByLabel(/^(Email|E-postadress)$/).fill(administrator.email);
	await page.getByLabel(/^(Password|Lösenord)$/).fill(password);
	const responded = page.waitForResponse(
		(response) => response.request().method() === 'POST' && response.url().includes('/sign-in')
	);
	await page.getByRole('button', { name: /^(Sign in|Logga in)$/ }).click();
	await responded;
}

/** Fails to sign in as often as Better Auth allows from one address in ten seconds: three times. */
async function failThreeTimes(page: Page): Promise<void> {
	for (let attempt = 1; attempt <= 3; attempt++) {
		await signIn(page, 'not the password at all');
		await expect(page.getByRole('alert')).toHaveText(/^(Wrong email or password\.|Fel .*)$/);
	}
}

test('repeated failed sign-ins from one address are refused for a while, while another address can still sign in', async ({
	page,
	app
}) => {
	await page.goto('/sign-in');
	await failThreeTimes(page);

	// Refused even with the right password.
	await signIn(page, administrator.password);
	await expect(page.getByRole('alert')).toHaveText(
		'Too many attempts to sign in from here. Wait a moment and try again.'
	);
	await expect(page).toHaveURL(`${app.url}/sign-in`);
	await expect(page.getByLabel('Email')).toHaveValue(administrator.email);
	await expect(page).toBeAccessible();

	await page.setExtraHTTPHeaders({ 'X-Forwarded-For': newClientAddress() });
	await signIn(page, administrator.password);
	await expect(page).toHaveURL(`${app.url}/`);
});

test('an address refused for failed sign-ins can sign in again after ten seconds', async ({
	page,
	app
}) => {
	test.slow();
	await page.goto('/sign-in');
	await failThreeTimes(page);
	await signIn(page, administrator.password);
	await expect(page.getByRole('alert')).toContainText('Too many attempts');
	const refusedAt = Date.now();

	await expect(async () => {
		await signIn(page, administrator.password);
		await expect(page).toHaveURL(`${app.url}/`, { timeout: 1000 });
	}).toPass({ intervals: [1000], timeout: 15_000 });
	expect(Date.now() - refusedAt).toBeGreaterThan(5000);
});

test.describe('in Swedish', () => {
	test.use({ locale: 'sv-SE' });

	test('the refusal is in Swedish', async ({ page }) => {
		await page.goto('/sign-in');
		await failThreeTimes(page);

		await signIn(page, administrator.password);

		await expect(page.getByRole('alert')).toHaveText(
			'För många försök att logga in härifrån. Vänta en stund och försök igen.'
		);
		await expect(page).toBeAccessible();
	});
});
