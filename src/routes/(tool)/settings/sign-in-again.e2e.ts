import type { Browser, Locator, Page } from '@playwright/test';
import { eq } from 'drizzle-orm';
import { member, user } from '#lib/server/db/schema.ts';
import { held, putBack } from '#test/browser/draft.ts';
import { expect, newClientAddress, test, type App } from '#test/browser/test.ts';
import { administrator } from '#test/browser/templates.ts';
import { addTestUser, signIn } from '#test/browser/users.ts';

// Settings when the sign-in has ended, as after the administrator changed
// their password on their phone: the example organisation, with its
// administrator, and a few answers, which `draft.ts` describes. Each test
// signs in with a session of its own, and ends it from another browser that
// holds it. Each starts from the settings as the template has them.
test.use({ template: 'settings-draft' });

test.beforeEach(async ({ app }) => putBack(app.database.db));

/** The password that the users these tests add choose. */
const password = 'a password long enough';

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

/** The field of the organisation's name, in either language. */
function nameField(page: Page): Locator {
	return page
		.getByRole('region', { name: 'Organisation', exact: true })
		.getByLabel(/^(Name|Namn)$/);
}

/** Changes the organisation's name, as one change, once the draft's check of it has been answered. */
async function changeName(page: Page): Promise<void> {
	const checked = page.waitForResponse((response) => response.url().endsWith('/settings?/review'));
	await nameField(page).fill('Example Group');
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

/**
 * Signs in again in the dialog, in either language, with the email it shows
 * unless another is given, and waits for the answer, whether it signs the
 * user in or not.
 */
async function signInAgain(dialog: Locator, password: string, email?: string): Promise<void> {
	if (email !== undefined) await dialog.getByLabel(/^(Email|E-postadress)$/).fill(email);
	await dialog.getByLabel(/^(Password|Lösenord)$/).fill(password);
	const responded = dialog
		.page()
		.waitForResponse((response) => response.url().endsWith('/sign-in?/signIn'));
	await dialog.getByRole('button', { name: /^(Sign in|Logga in)$/ }).click();
	await responded;
}

/** The id of the user with the email. */
async function idOf(app: App, email: string): Promise<string> {
	const [found] = await app.database.db
		.select({ id: user.id })
		.from(user)
		.where(eq(user.email, email));
	return found.id;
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

test('typing after the sign-in has ended opens the dialog, and never asks to leave, and the draft is checked once the user has signed in again', async ({
	page,
	app,
	browser
}) => {
	await openSettings(page);
	await endSession(page, browser, app);
	let checks = 0;
	page.on('request', (request) => {
		if (request.url().endsWith('/settings?/review')) checks++;
	});

	await nameField(page).fill('');

	const dialog = signInDialog(page);
	await expect(dialog).toBeVisible();
	await expect(page.getByRole('dialog', { name: 'Leave without saving?' })).toHaveCount(0);
	await expect(page).toHaveURL(`${app.url}/settings`);
	await expect(page).toBeAccessible();
	// The check that found the sign-in ended, and none while the dialog is open.
	expect(checks).toBe(1);

	await signInAgain(dialog, administrator.password);

	await expect(dialog).toBeHidden();
	await expect(nameField(page)).toHaveAccessibleDescription('Changed Must not be empty.');
	await expect(bar(page)).toContainText('1 change is not saved');
	expect(checks).toBe(2);
	await expect(page.getByRole('dialog', { name: 'Leave without saving?' })).toHaveCount(0);
});

test('signing in again as a user who may no longer change the settings says so, and keeps the draft', async ({
	page,
	app,
	browser
}) => {
	const alan = await addTestUser(app, { name: 'Alan Turing', role: 'administrator', password });
	await openSettings(page, { email: alan.email, password });
	await changeName(page);
	await endSession(page, browser, app);
	// Another administrator makes them an observer meanwhile.
	await app.database.db
		.update(member)
		.set({ role: 'observer' })
		.where(eq(member.userId, await idOf(app, alan.email)));

	await bar(page).getByRole('button', { name: 'Review and save' }).click();
	await signInAgain(signInDialog(page), password);

	const review = reviewDialog(page);
	await expect(review).toContainText('The review could not be made.');
	await expect(review).toContainText(
		'Your role no longer lets you change the settings. The changes stay on this page until you leave it, so that you can copy what you need.'
	);
	await expect(page).toBeAccessible();
	await review.getByRole('button', { name: 'Close' }).first().click();
	await expect(bar(page)).toContainText('1 change is not saved');
	await expect(nameField(page)).toHaveValue('Example Group');
});

test('signing in again as another user asks before the page reloads, which throws the draft away', async ({
	page,
	app,
	browser
}) => {
	const alan = await addTestUser(app, { name: 'Alan Turing', role: 'administrator', password });
	await openSettings(page);
	await changeName(page);
	await endSession(page, browser, app);
	// From another address, since the test signs in more often than one may in ten seconds.
	await page.setExtraHTTPHeaders({ 'X-Forwarded-For': newClientAddress() });

	await bar(page).getByRole('button', { name: 'Review and save' }).click();
	await signInAgain(signInDialog(page), password, alan.email);

	const asking = page.getByRole('dialog', { name: 'You signed in as another user' });
	await expect(asking).toContainText(
		'This page was opened by Ada Lovelace, and what is typed on it is never sent in another user’s name. To go on as the user who signed in, reload the page, which throws away what was typed.'
	);
	await expect(page).toBeAccessible();
	await expect(bar(page)).toContainText('1 change is not saved');

	// Back to the form, which the user whose page it is could sign in with.
	await asking.getByRole('button', { name: 'Sign in as Ada Lovelace' }).click();
	await expect(signInDialog(page).getByLabel('Email')).toHaveValue(administrator.email);
	await signInAgain(signInDialog(page), password, alan.email);

	// The browser's own question before leaving, were it asked.
	const questions: string[] = [];
	page.on('dialog', (dialog) => {
		questions.push(dialog.type());
		void dialog.dismiss();
	});
	await asking.getByRole('button', { name: 'Reload the page' }).click();

	await expect(page.getByRole('banner').getByRole('button', { name: 'Alan Turing' })).toBeVisible();
	await expect(page).toHaveURL(`${app.url}/settings`);
	await expect(nameField(page)).toHaveValue(held.name);
	await expect(bar(page)).toBeHidden();
	expect(questions).toEqual([]);
});

test('a wrong email or password in the dialog gets sign-in’s one message, and its limit on attempts', async ({
	page,
	app,
	browser
}) => {
	await openSettings(page);
	await changeName(page);
	await endSession(page, browser, app);
	// From an address of its own, which has not signed in yet.
	await page.setExtraHTTPHeaders({ 'X-Forwarded-For': newClientAddress() });
	await bar(page).getByRole('button', { name: 'Review and save' }).click();
	const dialog = signInDialog(page);

	for (const [email, given] of [
		[administrator.email, 'not the password at all'],
		['nobody@example.com', administrator.password],
		[administrator.email, 'not the password either']
	]) {
		await signInAgain(dialog, given, email);
		await expect(dialog.getByRole('alert')).toHaveText('Wrong email or password.');
	}
	await expect(page).toBeAccessible();

	// Refused even with the right password.
	await signInAgain(dialog, administrator.password, administrator.email);
	await expect(dialog.getByRole('alert')).toHaveText(
		'Too many attempts to sign in from here. Wait a moment and try again.'
	);
	await expect(bar(page)).toContainText('1 change is not saved');

	await page.setExtraHTTPHeaders({ 'X-Forwarded-For': newClientAddress() });
	await signInAgain(dialog, administrator.password);
	await expect(dialog).toBeHidden();
	await expect(reviewDialog(page).getByRole('button', { name: 'Save' })).toBeEnabled();
});

test.describe('in Swedish', () => {
	test.use({ locale: 'sv-SE' });

	test('the dialog, and its question after another user signs in, are in Swedish', async ({
		page,
		app,
		browser
	}) => {
		const alan = await addTestUser(app, { name: 'Alan Turing', role: 'administrator', password });
		await openSettings(page);
		await endSession(page, browser, app);

		await nameField(page).fill('Example Group');

		const dialog = page.getByRole('dialog', { name: 'Din inloggning har upphört' });
		await expect(dialog).toContainText(
			'Logga in igen för att fortsätta där du var. Sidan är kvar som den är, med det du har skrivit.'
		);
		await expect(dialog.getByLabel('E-postadress')).toHaveValue(administrator.email);
		await expect(page).toBeAccessible();

		await signInAgain(dialog, password, alan.email);

		const asking = page.getByRole('dialog', { name: 'Du loggade in som en annan användare' });
		await expect(asking).toContainText(
			'Sidan öppnades av Ada Lovelace, och det som är skrivet på den skickas aldrig i en annan användares namn. Ladda om sidan för att fortsätta som den som loggade in. Det som är skrivet kastas då bort.'
		);
		await expect(asking.getByRole('button', { name: 'Logga in som Ada Lovelace' })).toBeVisible();
		await expect(asking.getByRole('button', { name: 'Ladda om sidan' })).toBeVisible();
		await expect(page).toBeAccessible();
	});
});
