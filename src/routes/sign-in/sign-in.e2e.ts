import type { Page } from '@playwright/test';
import { expect, test } from '#test/browser/test.ts';
import { administrator } from '#test/browser/templates.ts';

// The example organisation, set up with one administrator.
test.use({ template: 'administrator' });

/** Fills in the sign-in form and sends it. */
async function signIn(page: Page, email: string, password: string): Promise<void> {
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password').fill(password);
	await page.getByRole('button', { name: 'Sign in' }).click();
}

test('a visitor without a session is sent to sign-in, and afterwards to the page asked for', async ({
	page,
	app
}) => {
	await page.goto('/?p=28');

	await expect(page).toHaveURL(`${app.url}/sign-in?to=${encodeURIComponent('/?p=28')}`);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sign in');
	await expect(page.getByRole('main')).toContainText('Kntnt AI Visibility');
	await expect(page.getByRole('main')).toContainText('Example Ltd');
	await expect(
		page.getByText('Forgot your password? Ask an administrator for a new link.')
	).toBeVisible();
	await expect(page).toBeAccessible();

	await signIn(page, administrator.email, administrator.password);

	await expect(page).toHaveURL(`${app.url}/?p=28`);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Overview');
});

test('an unknown email and a wrong password give the same message', async ({ page }) => {
	await page.goto('/sign-in');

	await signIn(page, administrator.email, 'not the password at all');
	await expect(page.getByRole('alert')).toHaveText('Wrong email or password.');
	await expect(page.getByLabel('Email')).toHaveValue(administrator.email);
	await expect(page).toBeAccessible();

	await signIn(page, 'nobody@example.com', administrator.password);
	await expect(page.getByRole('alert')).toHaveText('Wrong email or password.');
});

test('the email is taken in any case', async ({ page, app }) => {
	await page.goto('/sign-in');

	await signIn(page, administrator.email.toUpperCase(), administrator.password);

	await expect(page).toHaveURL(`${app.url}/`);
});

// Addresses of another host, written as such, or as paths that a browser
// reads as one once it has resolved their dots.
const outside = [
	'https://example.com/',
	'//example.com/',
	'/\\example.com/',
	'/.//example.com/',
	'/a/..//example.com/',
	'/%2e//example.com/'
];

for (const address of outside) {
	test(`sign-in never returns to an address outside the tool, such as ${address}`, async ({
		page,
		app
	}) => {
		await page.goto(`/sign-in?to=${encodeURIComponent(address)}`);

		await signIn(page, administrator.email, administrator.password);

		await expect(page).toHaveURL(`${app.url}/`);
	});

	test(`sign-in never sends a user signed in already to an address outside the tool, such as ${address}`, async ({
		page,
		app
	}) => {
		await page.goto('/sign-in');
		await signIn(page, administrator.email, administrator.password);
		await expect(page).toHaveURL(`${app.url}/`);

		await page.goto(`/sign-in?to=${encodeURIComponent(address)}`);

		await expect(page).toHaveURL(`${app.url}/`);
	});
}

test('a signed-in user who opens sign-in goes on to the tool', async ({ page, app }) => {
	await page.goto('/sign-in');
	await signIn(page, administrator.email, administrator.password);
	await expect(page).toHaveURL(`${app.url}/`);

	await page.goto('/sign-in');

	await expect(page).toHaveURL(`${app.url}/`);
});

test('public sign-up is refused', async ({ page, request }) => {
	const signUp = await request.post('/api/auth/sign-up/email', {
		data: { name: 'Mallory', email: 'mallory@example.com', password: 'a password long enough' }
	});
	expect(signUp.ok()).toBe(false);

	await page.goto('/sign-in');
	await signIn(page, 'mallory@example.com', 'a password long enough');

	await expect(page.getByRole('alert')).toHaveText('Wrong email or password.');
});

test('the frame holds the product, the organisation, the Overview tab and the user menu, over content at most 1,320 pixels wide', async ({
	page
}) => {
	await page.setViewportSize({ width: 1600, height: 900 });
	await page.goto('/sign-in');
	await signIn(page, administrator.email, administrator.password);

	const header = page.getByRole('banner');
	await expect(header).toContainText('Kntnt AI Visibility');
	await expect(header).toContainText('Example Ltd');
	await expect(header.getByRole('link', { name: 'Overview' })).toHaveAttribute(
		'aria-current',
		'page'
	);
	expect((await page.getByRole('main').boundingBox())?.width).toBe(1320);
	await expect(page).toBeAccessible();

	await page.getByRole('button', { name: administrator.name }).click();

	const menu = page.getByRole('menu');
	await expect(menu).toContainText(administrator.name);
	await expect(menu).toContainText(administrator.email);
	await expect(menu).toContainText('Administrator');
	await expect(page).toBeAccessible();
});

test('signing out, from the user menu, ends the session and shows sign-in', async ({
	page,
	app
}) => {
	await page.goto('/sign-in');
	await signIn(page, administrator.email, administrator.password);

	await page.getByRole('button', { name: administrator.name }).click();
	await page.getByRole('menuitem', { name: 'Sign out' }).click();

	await expect(page).toHaveURL(`${app.url}/sign-in`);
	await page.goto('/');
	await expect(page).toHaveURL(`${app.url}/sign-in`);
});
