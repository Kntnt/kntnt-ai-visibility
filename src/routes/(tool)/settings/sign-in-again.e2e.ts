import type { Browser, Locator, Page } from '@playwright/test';
import { putBack } from '#test/browser/draft.ts';
import { expect, test, type App } from '#test/browser/test.ts';
import { administrator } from '#test/browser/templates.ts';
import { signIn } from '#test/browser/users.ts';

// Settings when the sign-in has ended, as after the administrator changed
// their password on their phone: the example organisation, with its
// administrator, and a few answers, which `draft.ts` describes. Each test
// signs in with a session of its own, and ends it from another browser that
// holds it. Each starts from the settings as the template has them.
test.use({ template: 'settings-draft' });

test.beforeEach(async ({ app }) => putBack(app.database.db));

/** The bar that counts the changes not saved, with Review and save. */
function bar(page: Page): Locator {
	return page.getByRole('region', { name: 'Changes not saved' });
}

/** The dialog of the review, which Review and save opens. */
function reviewDialog(page: Page): Locator {
	return page.getByRole('dialog', { name: 'Review and save' });
}

/** The dialog in which the user signs in again. */
function signInDialog(page: Page): Locator {
	return page.getByRole('dialog', { name: 'Your sign-in has ended' });
}

/** Signs the user in, the administrator unless another is given, and opens Settings, once it has hydrated. */
async function openSettings(
	page: Page,
	{ email, password }: { email: string; password: string } = administrator
): Promise<void> {
	await signIn(page, email, password);
	await page.goto('/settings', { waitUntil: 'networkidle' });
}

/** Changes the organisation's name, as one change, once the draft's check of it has been answered. */
async function changeName(page: Page): Promise<void> {
	const checked = page.waitForResponse((response) => response.url().endsWith('/settings?/review'));
	await page
		.getByRole('region', { name: 'Organisation', exact: true })
		.getByLabel('Name', { exact: true })
		.fill('Example Group');
	await expect(bar(page)).toContainText('1 change is not saved');
	await checked;
}

/**
 * Ends the page's session, as signing out does in another browser that holds
 * it, so that the page's next request comes without a valid session.
 */
async function endSession(page: Page, browser: Browser, app: App): Promise<void> {
	const other = await browser.newContext({
		baseURL: app.url,
		storageState: await page.context().storageState()
	});
	const signedOut = await other.request.post('/sign-in?/signOut', {
		form: {},
		headers: { origin: app.url }
	});
	expect(await signedOut.json()).toMatchObject({ type: 'redirect', location: '/sign-in' });
	await other.close();
}

/** Signs in again in the dialog, with the email it shows unless another is given. */
async function signInAgain(dialog: Locator, password: string, email?: string): Promise<void> {
	if (email !== undefined) await dialog.getByLabel('Email').fill(email);
	await dialog.getByLabel('Password').fill(password);
	await dialog.getByRole('button', { name: 'Sign in' }).click();
}

test('a review asked for after the sign-in has ended opens a dialog to sign in again, which keeps the draft, and then goes on with the review', async ({
	page,
	app,
	browser
}) => {
	await openSettings(page);
	await changeName(page);
	await endSession(page, browser, app);

	await bar(page).getByRole('button', { name: 'Review and save' }).click();

	const dialog = signInDialog(page);
	await expect(dialog).toContainText(
		'Sign in again to go on where you were. The page stays as it is, with what you have typed.'
	);
	await expect(dialog.getByLabel('Email')).toHaveValue(administrator.email);
	await expect(dialog.getByLabel('Password')).toBeFocused();
	await expect(page).toHaveURL(`${app.url}/settings`);
	await expect(page).toBeAccessible();
	// Nothing closes it but signing in.
	await page.keyboard.press('Escape');
	await expect(dialog).toBeVisible();

	await signInAgain(dialog, administrator.password);

	await expect(dialog).toBeHidden();
	const review = reviewDialog(page);
	await expect(
		review
			.getByRole('region', { name: 'Changed without a change record', exact: true })
			.getByRole('listitem')
	).toHaveText(['The organisation’s name, from "Example Ltd" to "Example Group"']);
	await expect(bar(page)).toContainText('1 change is not saved');
	await review.getByRole('button', { name: 'Save' }).click();
	await expect(review).toContainText('The changes are saved.');
});
