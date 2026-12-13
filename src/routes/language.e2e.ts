import type { Page } from '@playwright/test';
import { expect, test } from '#test/browser/test.ts';
import { administrator } from '#test/browser/templates.ts';

// The example organisation, set up with one administrator.
test.use({ template: 'administrator' });

/** Signs the administrator in, on a sign-in page in either language. */
async function signIn(page: Page): Promise<void> {
	await page.goto('/sign-in');
	await page.getByLabel(/^(Email|E-postadress)$/).fill(administrator.email);
	await page.getByLabel(/^(Password|Lösenord)$/).fill(administrator.password);
	await page.getByRole('button', { name: /^(Sign in|Logga in)$/ }).click();
	await expect(page).toHaveURL(/\/$/);
}

/** Opens the user menu, and returns it. */
async function openUserMenu(page: Page) {
	await page.getByRole('button', { name: administrator.name }).click();
	return page.getByRole('menu');
}

for (const locale of ['sv-SE', 'sv', 'sv-FI']) {
	test.describe(`a browser that prefers ${locale}`, () => {
		test.use({ locale });

		test('is shown the tool in Swedish at its first visit, at the same addresses', async ({
			page,
			app
		}) => {
			await page.goto('/');

			await expect(page).toHaveURL(`${app.url}/sign-in`);
			await expect(page.locator('html')).toHaveAttribute('lang', 'sv-SE');
			await expect(page).toHaveTitle('Logga in · Kntnt AI Visibility');
			await expect(page.getByRole('heading', { level: 1 })).toHaveText('Logga in');
			await expect(
				page.getByText('Har du glömt lösenordet? Be en administratör om en ny länk.')
			).toBeVisible();
			await expect(page).toBeAccessible();
		});
	});
}

for (const [browser, options] of [
	['en-GB', { locale: 'en-GB' }],
	['en-US', { locale: 'en-US' }],
	['de-DE', { locale: 'de-DE' }],
	[
		'en-US before Swedish',
		{ locale: 'en-US', extraHTTPHeaders: { 'Accept-Language': 'en-US,sv-SE;q=0.9' } }
	]
] as const) {
	test.describe(`a browser that prefers ${browser}`, () => {
		test.use(options);

		test('is shown the tool in British English at its first visit', async ({ page, app }) => {
			await page.goto('/');

			await expect(page).toHaveURL(`${app.url}/sign-in`);
			await expect(page.locator('html')).toHaveAttribute('lang', 'en-GB');
			await expect(page).toHaveTitle('Sign in · Kntnt AI Visibility');
			await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sign in');
		});
	});
}

test('an address with a language in front of it is no address of the tool', async ({ page }) => {
	const response = await page.goto('/sv');

	expect(response?.status()).toBe(404);
});

test('the language chosen in the user menu changes the page at once, and holds on the next visit', async ({
	page,
	context
}) => {
	await signIn(page);
	await expect(page.locator('html')).toHaveAttribute('lang', 'en-GB');

	const menu = await openUserMenu(page);
	const language = menu.getByRole('group', { name: 'Language' });
	await expect(language.getByRole('menuitemradio', { name: 'English' })).toBeChecked();
	await expect(language.getByRole('menuitemradio', { name: 'Svenska' })).not.toBeChecked();
	await expect(language.getByRole('menuitemradio', { name: 'Svenska' })).toHaveAttribute(
		'lang',
		'sv-SE'
	);
	await expect(page).toBeAccessible();
	await language.getByRole('menuitemradio', { name: 'Svenska' }).click();

	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Översikt');
	await expect(page.locator('html')).toHaveAttribute('lang', 'sv-SE');
	await expect(page.getByRole('banner').getByRole('link', { name: 'Översikt' })).toBeVisible();

	// The browser remembers the choice for at least a year, as it does the theme.
	const remembered = (await context.cookies()).filter((cookie) => cookie.value === 'sv');
	expect(remembered).toHaveLength(1);
	expect(remembered[0].expires * 1000).toBeGreaterThan(Date.now() + 365 * 24 * 60 * 60 * 1000);
	const next = await context.newPage();
	await next.goto('/');
	await expect(next.getByRole('heading', { level: 1 })).toHaveText('Översikt');

	const menuInSwedish = await openUserMenu(page);
	const languageInSwedish = menuInSwedish.getByRole('group', { name: 'Språk' });
	await expect(languageInSwedish.getByRole('menuitemradio', { name: 'Svenska' })).toBeChecked();
	await expect(menuInSwedish.getByRole('menuitem', { name: 'Logga ut' })).toBeVisible();
	await expect(menuInSwedish).toContainText('Administratör');
	await expect(page).toBeAccessible();
	await languageInSwedish.getByRole('menuitemradio', { name: 'English' }).click();

	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Overview');
	await expect(page.locator('html')).toHaveAttribute('lang', 'en-GB');
});

test.describe('a browser that prefers Swedish', () => {
	test.use({ locale: 'sv-SE' });

	test('keeps English once it is chosen', async ({ page }) => {
		await signIn(page);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Översikt');

		const menu = await openUserMenu(page);
		await menu.getByRole('menuitemradio', { name: 'English' }).click();
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Overview');

		await page.reload();
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Overview');
	});
});
