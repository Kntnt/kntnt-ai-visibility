import type { Page } from '@playwright/test';
import { expect, test } from '#test/browser/signed-in.ts';

// Every page as it prints, with print media emulated, over the measurement,
// whose organisation is Example Ltd, with the administrator signed in unless
// a test says otherwise.
test.use({ template: 'measurement' });

/** The day the browser prints on, which its clock is set to, in its own time zone. */
const printedOn = new Date('2026-12-13T10:00:00');

/** The tool's own header and footer, which only a printout shows. */
const printedHeader = (page: Page) => page.locator('[data-print="header"]');
const printedFooter = (page: Page) => page.locator('[data-print="footer"]');

/** Opens a page, once it has hydrated, in a browser whose clock says `printedOn`. */
async function open(page: Page, path: string) {
	await page.clock.setFixedTime(printedOn);
	return page.goto(path, { waitUntil: 'networkidle' });
}

/**
 * Checks that the page shows the tool's own header and footer only when it
 * prints: the header with the tool, the organisation and the view, and the
 * footer with what the tool measures and the day it was printed. It leaves
 * the page printing.
 */
async function expectPrintedFrame(page: Page, view: string) {
	await expect(printedHeader(page)).toBeHidden();
	await expect(printedFooter(page)).toBeHidden();

	await page.emulateMedia({ media: 'print' });

	await expect(printedHeader(page)).toBeVisible();
	await expect(printedHeader(page)).toContainText('Kntnt AI Visibility');
	await expect(printedHeader(page)).toContainText('Example Ltd');
	await expect(printedHeader(page)).toContainText(view);
	await expect(printedFooter(page)).toBeVisible();
	await expect(printedFooter(page)).toContainText(
		'The tool measures what the providers’ APIs answer. A person using the ChatGPT, Claude or Gemini apps may get another answer.'
	);
	await expect(printedFooter(page)).toContainText('Printed 13 Dec 2026');
}

test.describe('signed out', () => {
	test.use({ storageState: { cookies: [], origins: [] } });

	test('sign-in prints with the tool’s own header and footer, without the theme button or the form', async ({
		page
	}) => {
		await open(page, '/sign-in');
		const theme = page.getByRole('button', { name: 'Theme: Auto' });
		const email = page.getByLabel('Email');
		const signIn = page.getByRole('button', { name: 'Sign in' });
		await expect(theme).toBeVisible();
		await expect(email).toBeVisible();

		await expectPrintedFrame(page, 'Sign in');

		await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
		await expect(theme).toBeHidden();
		await expect(email).toBeHidden();
		await expect(page.getByLabel('Password')).toBeHidden();
		await expect(signIn).toBeHidden();
	});

	test('an error page prints with the tool’s own header and footer, without the theme button', async ({
		page
	}) => {
		await open(page, '/no-such-page');
		const theme = page.getByRole('button', { name: 'Theme: Auto' });
		await expect(theme).toBeVisible();

		await expectPrintedFrame(page, 'Page not found');

		await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
		await expect(theme).toBeHidden();
	});
});

test('Settings prints with the tool’s own header and footer, and the users with their roles, without the page’s header or any control', async ({
	page
}) => {
	await open(page, '/settings');
	const users = page.getByRole('region', { name: 'Users' });
	const role = users.getByRole('combobox', { name: 'Role of Ada Lovelace' });
	const left = [
		page.getByRole('banner'),
		role,
		users.getByRole('button', { name: 'New password link for Ada Lovelace' }),
		page.getByRole('region', { name: 'Add a user' })
	];
	for (const part of left) await expect(part).toBeVisible();

	await expectPrintedFrame(page, 'Settings');

	for (const part of left) await expect(part).toBeHidden();
	await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
	await expect(users.getByRole('row', { name: /Ada Lovelace/ })).toContainText('Administrator');
	await expect(users.getByRole('button')).toHaveCount(0);
});

test('an error page of a user signed in prints with the tool’s own header and footer, without the page’s header', async ({
	page
}) => {
	await open(page, '/no-such-page');
	await expect(page.getByRole('banner')).toBeVisible();

	await expectPrintedFrame(page, 'Page not found');

	await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
	await expect(page.getByRole('banner')).toBeHidden();
});
