import type { Browser, Locator, Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { expect, newClientAddress, test, type App } from '#test/browser/test.ts';
import { addTestUser, signIn, type TestUser } from '#test/browser/users.ts';

// The example organisation, with its administrator, to which tests add users with emails of their own.
test.use({ template: 'users' });

/** The password that the users these tests add choose, and the one they change it to. */
const password = 'a password long enough';
const newPassword = 'another password long enough';

/** Opens Change password from the user menu, and gives its dialog. */
async function openChangePassword(page: Page, user: TestUser): Promise<Locator> {
	await page.getByRole('button', { name: user.name }).click();
	await page.getByRole('menuitem', { name: /^(Change password|Byt lösenord)$/ }).click();
	return page.getByRole('dialog');
}

/** Fills in the dialog, and sends it, waiting for the server's response. */
async function change(dialog: Locator, current: string, chosen: string): Promise<void> {
	await dialog.getByLabel(/^(Current password|Nuvarande lösenord)$/).fill(current);
	await dialog.getByLabel(/^(New password|Nytt lösenord)$/).fill(chosen);
	const responded = dialog
		.page()
		.waitForResponse((response) => response.request().method() === 'POST');
	await dialog.getByRole('button', { name: /^(Change password|Byt lösenord)$/ }).click();
	await responded;
}

/** The region of the page that holds its toasts. */
function toasts(page: Page): Locator {
	return page.getByRole('region', { name: /^(Notifications|Aviseringar)/ });
}

/**
 * Signs a user in in a browser of their own, as a client at an address of its
 * own, and gives its page, on the Overview.
 */
async function signedInElsewhere(browser: Browser, app: App, user: TestUser): Promise<Page> {
	const context = await browser.newContext({
		baseURL: app.url,
		extraHTTPHeaders: { 'X-Forwarded-For': newClientAddress() }
	});
	const page = await context.newPage();
	await signIn(page, user.email, password);
	return page;
}

test('changing one’s own password needs the current one, and signs out one’s other sessions but not this one', async ({
	page,
	app,
	browser
}) => {
	const grace = await addTestUser(app, { name: 'Grace Hopper', password });
	const elsewhere = await signedInElsewhere(browser, app, grace);
	await signIn(page, grace.email, password);

	const dialog = await openChangePassword(page, grace);
	await expect(dialog.getByRole('heading', { name: 'Change password' })).toBeVisible();
	await expect(dialog).toContainText('You are then signed out everywhere but here.');
	await expect(dialog.getByLabel('New password')).toHaveAccessibleDescription(
		'At least 12 characters.'
	);
	await expect(page).toBeAccessible();

	await change(dialog, 'not the password at all', newPassword);
	await expect(dialog.getByText('The current password is wrong.')).toBeVisible();
	await expect(dialog.getByLabel('Current password')).toHaveAttribute('aria-invalid', 'true');
	await expect(page).toBeAccessible();
	await change(dialog, password, 'too short');
	await expect(dialog.getByText('Give a password of at least 12 characters.')).toBeVisible();
	await elsewhere.reload();
	await expect(elsewhere.getByRole('heading', { level: 1 })).toHaveText('Overview');

	await change(dialog, password, newPassword);

	await expect(toasts(page)).toContainText('Password changed.');
	await expect(dialog).toBeHidden();
	await page.reload();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Overview');
	await elsewhere.reload();
	await expect(elsewhere).toHaveURL(`${app.url}/sign-in`);
	await elsewhere.getByLabel('Email').fill(grace.email);
	await elsewhere.getByLabel('Password').fill(password);
	await elsewhere.getByRole('button', { name: 'Sign in' }).click();
	await expect(elsewhere.getByText('Wrong email or password.')).toBeVisible();
	await signIn(elsewhere, grace.email, newPassword);
	await elsewhere.context().close();
});

test('a change of password that fails says so in the dialog, which keeps what was typed, and the page stays', async ({
	page,
	app,
	context
}) => {
	const grace = await addTestUser(app, { name: 'Grace Hopper', password });
	await signIn(page, grace.email, password);
	const dialog = await openChangePassword(page, grace);
	await dialog.getByLabel('Current password').fill(password);
	await dialog.getByLabel('New password').fill(newPassword);

	await context.setOffline(true);
	try {
		await dialog.getByRole('button', { name: 'Change password' }).click();
		await expect(dialog).toContainText(
			'The tool did not answer, so it can’t tell whether the password was changed. If the current password is refused when you try again, the new one is in force.'
		);
	} finally {
		await context.setOffline(false);
	}
	await expect(dialog.getByLabel('Current password')).toHaveValue(password);
	await expect(dialog.getByLabel('New password')).toHaveValue(newPassword);
	await expect(page).toBeAccessible();

	// A fault inside the tool, as the database refusing the new password.
	const { db } = app.database;
	await db.execute(
		sql.raw(`create function refuse_password() returns trigger language plpgsql
			as $$ begin raise exception 'a fault inside the tool'; end $$;
			create trigger refuse_password before update on account
			for each row execute function refuse_password()`)
	);
	try {
		await change(dialog, password, newPassword);
		await expect(dialog).toContainText(
			'The password could not be changed. Something went wrong in the tool. Try again, and if it happens again, tell whoever runs the server. Reference: '
		);
		const reference = /Reference: ([0-9A-Z]{8})/.exec((await dialog.textContent())!)![1];
		await expect
			.poll(() => app.logged())
			.toContain(`error app [${reference}]: POST /sign-in?/changePassword`);
	} finally {
		await db.execute(sql`drop trigger refuse_password on account; drop function refuse_password()`);
	}
	await expect(dialog.getByLabel('New password')).toHaveValue(newPassword);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Overview');
});

test('a change of password that the tool doesn’t answer within 30 seconds says that it can’t tell whether it was made', async ({
	page,
	app
}) => {
	const grace = await addTestUser(app, { name: 'Grace Hopper', password });
	await page.clock.install();
	await signIn(page, grace.email, password);
	const dialog = await openChangePassword(page, grace);
	await dialog.getByLabel('Current password').fill(password);
	await dialog.getByLabel('New password').fill(newPassword);
	// The tool never answers.
	await page.route(
		(url) => url.search === '?/changePassword',
		() => {}
	);

	await dialog.getByRole('button', { name: 'Change password' }).click();
	await page.clock.runFor(29_000);
	await expect(dialog).not.toContainText('The tool did not answer');
	await page.clock.runFor(1_000);

	await expect(dialog).toContainText(
		'The tool did not answer, so it can’t tell whether the password was changed.'
	);
	await expect(dialog.getByLabel('New password')).toHaveValue(newPassword);
	await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('Cancel leaves the password as it was', async ({ page, app }) => {
	const grace = await addTestUser(app, { name: 'Grace Hopper', password });
	await signIn(page, grace.email, password);

	const dialog = await openChangePassword(page, grace);
	await dialog.getByLabel('Current password').fill(password);
	await dialog.getByLabel('New password').fill(newPassword);
	await dialog.getByRole('button', { name: 'Cancel' }).click();

	await expect(dialog).toBeHidden();
	await page.getByRole('button', { name: grace.name }).click();
	await page.getByRole('menuitem', { name: 'Sign out' }).click();
	await signIn(page, grace.email, password);
});

test('a fourth attempt from one address within ten seconds is refused', async ({ page, app }) => {
	const grace = await addTestUser(app, { name: 'Grace Hopper', password });
	await signIn(page, grace.email, password);
	const dialog = await openChangePassword(page, grace);

	for (let attempt = 1; attempt <= 3; attempt++) {
		await change(dialog, 'not the password at all', newPassword);
		await expect(dialog.getByText('The current password is wrong.')).toBeVisible();
	}
	await change(dialog, password, newPassword);

	await expect(
		dialog.getByText(
			'Too many attempts to change the password from here. Wait a moment and try again.'
		)
	).toBeVisible();
	await expect(dialog.getByText('The current password is wrong.')).toBeHidden();
	await expect(page).toBeAccessible();
});

test.describe('in Swedish', () => {
	test.use({ locale: 'sv-SE' });

	test('changing one’s own password is in Swedish', async ({ page, app }) => {
		const grace = await addTestUser(app, { name: 'Grace Hopper', password });
		await signIn(page, grace.email, password);

		const dialog = await openChangePassword(page, grace);
		await expect(dialog.getByRole('heading', { name: 'Byt lösenord' })).toBeVisible();
		await expect(dialog).toContainText('Du loggas då ut överallt utom här.');
		await expect(dialog.getByLabel('Nytt lösenord')).toHaveAccessibleDescription(
			'Minst 12 tecken.'
		);
		await expect(dialog.getByRole('button', { name: 'Avbryt' })).toBeVisible();
		await change(dialog, 'not the password at all', newPassword);
		await expect(dialog.getByText('Det nuvarande lösenordet är fel.')).toBeVisible();
		await expect(page).toBeAccessible();

		await change(dialog, password, newPassword);

		await expect(toasts(page)).toContainText('Lösenordet är bytt.');
	});
});
