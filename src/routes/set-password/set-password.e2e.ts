import type { Page } from '@playwright/test';
import { eq, sql } from 'drizzle-orm';
import { user } from '#lib/server/db/schema.ts';
import { linkAddress, makeLink, passwordLinkLifetimes } from '#lib/server/links.ts';
import { passwordLink } from '#test/browser/commands.ts';
import { expect, newClientAddress, test, type App } from '#test/browser/test.ts';
import { addTestUser, sendSignIn, signIn } from '#test/browser/users.ts';
import { administrator } from '#test/browser/templates.ts';

// The example organisation, with its administrator, to which each test adds users of its own.
test.use({ template: 'users', timezoneId: 'Europe/Stockholm' });

test('a password link opens a page on which the user chooses a password, and is signed in on the Overview', async ({
	page,
	app
}) => {
	const grace = await addTestUser(app, { name: 'Grace Hopper' });

	await page.goto(grace.link);

	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Choose a password');
	await expect(page.getByRole('main')).toContainText('Example Ltd');
	await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
	await expect(page.getByLabel('The same again')).toBeVisible();
	await expect(page).toBeAccessible();

	await page.getByLabel('Password', { exact: true }).fill('a password long enough');
	await page.getByLabel('The same again').fill('a password long enough');
	await page.getByRole('button', { name: 'Save and sign in' }).click();

	await expect(page).toHaveURL(`${app.url}/`);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Overview');
	await page.getByRole('button', { name: 'Grace Hopper' }).click();
	await expect(page.getByRole('menu')).toContainText(grace.email);
});

test('the page says whose the link is, and until when it works, in the browser’s time zone', async ({
	page,
	app
}) => {
	const grace = await addTestUser(app, { name: 'Grace Hopper' });
	const [{ id }] = await app.database.db
		.select({ id: user.id })
		.from(user)
		.where(eq(user.email, grace.email));
	const token = await makeLink(app.database.db, {
		purpose: 'password',
		userId: id,
		now: new Date('2098-12-25T12:00:00Z'),
		lifetime: passwordLinkLifetimes.settings
	});

	await page.goto(linkAddress(app.url, '/set-password', token));

	await expect(
		page.getByText(`For ${grace.email}. This link works once, until 1 Jan 2099, 13:00.`)
	).toBeVisible();
});

test('the page refuses a password under 12 characters, and two that differ, and keeps the link working', async ({
	page,
	app
}) => {
	const grace = await addTestUser(app, { name: 'Grace Hopper' });
	await page.goto(grace.link);

	await page.getByLabel('Password', { exact: true }).fill('elevenchars');
	await page.getByLabel('The same again').fill('elevenchars');
	await page.getByRole('button', { name: 'Save and sign in' }).click();
	await expect(page.getByText('Give a password of at least 12 characters.')).toBeVisible();
	await expect(page).toBeAccessible();

	await page.getByLabel('Password', { exact: true }).fill('a password long enough');
	await page.getByLabel('The same again').fill('a password long enougH');
	await page.getByRole('button', { name: 'Save and sign in' }).click();
	await expect(page.getByText('The two passwords differ.')).toBeVisible();

	await page.getByLabel('Password', { exact: true }).fill('a password long enough');
	await page.getByLabel('The same again').fill('a password long enough');
	await page.getByRole('button', { name: 'Save and sign in' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Overview');
});

test('signing in with the password chosen counts with the sign-ins from the address, and once they are too many, leaves the user to sign in later', async ({
	page,
	app
}) => {
	const grace = await addTestUser(app, { name: 'Grace Hopper' });
	await page.goto('/sign-in');
	for (let attempt = 1; attempt <= 3; attempt++) {
		await sendSignIn(page, grace.email, 'not the password at all');
		await expect(page.getByRole('alert')).toHaveText('Wrong email or password.');
	}

	await page.goto(grace.link);
	await page.getByLabel('Password', { exact: true }).fill('a password long enough');
	await page.getByLabel('The same again').fill('a password long enough');
	await page.getByRole('button', { name: 'Save and sign in' }).click();

	await expect(page).toHaveURL(`${app.url}/sign-in`);
	await page.setExtraHTTPHeaders({ 'X-Forwarded-For': newClientAddress() });
	await signIn(page, grace.email, 'a password long enough');
});

test('a new password replaces the old one, and signs the user out everywhere else', async ({
	page,
	app,
	browser
}) => {
	const grace = await addTestUser(app, { name: 'Grace Hopper', password: 'the old password' });
	const elsewhere = await browser.newContext({
		baseURL: app.url,
		extraHTTPHeaders: { 'X-Forwarded-For': newClientAddress() }
	});
	const other = await elsewhere.newPage();
	await signIn(other, grace.email, 'the old password');

	await page.goto(await passwordLink(app, grace.email));
	await page.getByLabel('Password', { exact: true }).fill('the new password');
	await page.getByLabel('The same again').fill('the new password');
	await page.getByRole('button', { name: 'Save and sign in' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Overview');

	await other.reload();
	await expect(other).toHaveURL(`${app.url}/sign-in`);
	await other.getByLabel('Email').fill(grace.email);
	await other.getByLabel('Password').fill('the old password');
	await other.getByRole('button', { name: 'Sign in' }).click();
	await expect(other.getByRole('alert')).toHaveText('Wrong email or password.');
	await signIn(other, grace.email, 'the new password');

	await page.reload();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Overview');
	await elsewhere.close();
});

test('a password link that has been used says to ask an administrator for a new one', async ({
	page,
	app
}) => {
	const grace = await addTestUser(app, { name: 'Grace Hopper' });
	await page.goto(grace.link);
	await page.getByLabel('Password', { exact: true }).fill('a password long enough');
	await page.getByLabel('The same again').fill('a password long enough');
	await page.getByRole('button', { name: 'Save and sign in' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Overview');
	await page.context().clearCookies();

	await page.goto(grace.link);

	await expect(page.getByRole('heading', { level: 1 })).toHaveText('This link no longer works');
	await expect(page.getByText('Ask an administrator for a new one.')).toBeVisible();
	await expect(page).toBeAccessible();
});

test('a password link that has expired, or that a newer one has replaced, says to ask an administrator', async ({
	page,
	app
}) => {
	const grace = await addTestUser(app, { name: 'Grace Hopper' });
	await passwordLink(app, grace.email);

	await page.goto(grace.link);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('This link no longer works');

	const [{ id }] = await app.database.db
		.select({ id: user.id })
		.from(user)
		.where(eq(user.email, grace.email));
	const expired = await makeLink(app.database.db, {
		purpose: 'password',
		userId: id,
		now: new Date(Date.now() - passwordLinkLifetimes.settings - 1000),
		lifetime: passwordLinkLifetimes.settings
	});
	await page.goto(linkAddress(app.url, '/set-password', expired));
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('This link no longer works');
	await expect(page.getByText('Ask an administrator for a new one.')).toBeVisible();
});

test('a link that a newer one replaces while its page is open says so when it is sent', async ({
	page,
	app
}) => {
	const grace = await addTestUser(app, { name: 'Grace Hopper' });
	await page.goto(grace.link);
	await expect(page.getByLabel('The same again')).toBeVisible();
	await passwordLink(app, grace.email);

	await page.getByLabel('Password', { exact: true }).fill('a password long enough');
	await page.getByLabel('The same again').fill('a password long enough');
	await page.getByRole('button', { name: 'Save and sign in' }).click();

	await expect(page.getByRole('heading', { level: 1 })).toHaveText('This link no longer works');
});

test('the set-password page without a link says to ask an administrator', async ({ page }) => {
	await page.goto('/set-password');

	await expect(page.getByRole('heading', { level: 1 })).toHaveText('This link no longer works');
});

test('the set-password page has the theme button', async ({ page, app }) => {
	const grace = await addTestUser(app, { name: 'Grace Hopper' });
	await page.goto(grace.link);
	await expect(page.getByLabel('The same again')).toBeVisible();

	await page.getByRole('button', { name: 'Theme: Auto' }).click();
	await page.getByRole('menuitemradio', { name: 'Dark' }).click();

	await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(34, 34, 38)');
});

test('the administrator rescued by link <email> chooses a new password', async ({ page, app }) => {
	const rescue = await passwordLink(app, administrator.email);
	expect(rescue).toMatch(new RegExp(`^${app.url}/set-password#[A-Za-z0-9_-]{43}$`));

	await page.goto(rescue);
	await expect(page.getByText(`For ${administrator.email}.`)).toBeVisible();
	// The administrator keeps the password the other tests sign in with.
	await page.getByLabel('Password', { exact: true }).fill(administrator.password);
	await page.getByLabel('The same again').fill(administrator.password);
	await page.getByRole('button', { name: 'Save and sign in' }).click();

	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Overview');
	await page.getByRole('button', { name: administrator.name }).click();
	await expect(page.getByRole('menu')).toContainText('Administrator');
});

/**
 * Makes the links unreadable, as a fault inside the tool, or a database that
 * the tool can't reach, would. Gives what puts it right again.
 */
async function hideLinks(app: App): Promise<() => Promise<void>> {
	await app.database.db.execute(sql`alter table link rename to link_elsewhere`);
	return async () => {
		await app.database.db.execute(sql`alter table link_elsewhere rename to link`);
	};
}

/** The reference that the page shows, as "Reference: 7F3A9C2D". */
async function referenceOn(page: Page): Promise<string> {
	const shown = /Reference: ([0-9A-F]{8})/;
	const line = page.getByText(shown);
	await expect(line).toBeVisible();
	return shown.exec((await line.textContent())!)![1];
}

/** The address of the request with which the page opens its link. */
const opening = /\/set-password\?\/open$/;

test('a password link that the tool fails to open says so, with a reference that stands in the log, and not that the link no longer works', async ({
	page,
	app
}) => {
	const grace = await addTestUser(app, { name: 'Grace Hopper' });
	const putRight = await hideLinks(app);
	try {
		await page.goto(grace.link);

		await expect(page.getByRole('heading', { level: 1 })).toHaveText(
			'The link could not be opened'
		);
		await expect(page.getByRole('main')).toContainText('Example Ltd');
		await expect(
			page.getByText(
				'Something went wrong in the tool. Try again, and if it happens again, tell whoever runs the server.'
			)
		).toBeVisible();
		const reference = await referenceOn(page);
		await expect
			.poll(() => app.logged())
			.toContain(
				`error app [${reference}]: POST /set-password?/open, role none: relation "link" does not exist`
			);
		await expect(page).toBeAccessible();
	} finally {
		await putRight();
	}

	await page.getByRole('button', { name: 'Try again' }).click();

	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Choose a password');
	await expect(page.getByText(`For ${grace.email}.`)).toBeVisible();
});

test('a password link that gets no answer says so, rather than that it is opening, and opens once tried again', async ({
	page,
	app
}) => {
	const grace = await addTestUser(app, { name: 'Grace Hopper' });
	await page.route(opening, (route) => route.abort('internetdisconnected'));

	await page.goto(grace.link);

	await expect(page.getByRole('heading', { level: 1 })).toHaveText('The link could not be opened');
	await expect(
		page.getByText('The tool did not answer. Check the connection, and try again.')
	).toBeVisible();
	await expect(page.getByText('Opening the link…')).toHaveCount(0);
	await expect(page).toBeAccessible();

	await page.unroute(opening);
	await page.getByRole('button', { name: 'Try again' }).click();

	await expect(page.getByText(`For ${grace.email}.`)).toBeVisible();
});

test('a password that fails to be saved in the tool says so, with a reference, and keeps what was typed', async ({
	page,
	app
}) => {
	const grace = await addTestUser(app, { name: 'Grace Hopper' });
	await page.goto(grace.link);
	await expect(page.getByLabel('The same again')).toBeVisible();
	const putRight = await hideLinks(app);
	try {
		await page.getByLabel('Password', { exact: true }).fill('a password long enough');
		await page.getByLabel('The same again').fill('a password long enough');
		await page.getByRole('button', { name: 'Save and sign in' }).click();

		const toasts = page.getByRole('region', { name: /^Notifications/ });
		await expect(toasts).toContainText('The password could not be saved.');
		await expect(toasts).toContainText(/Reference: [0-9A-F]{8}/);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Choose a password');
		await expect(page.getByLabel('The same again')).toHaveValue('a password long enough');
	} finally {
		await putRight();
	}
});

test.describe('in Swedish', () => {
	test.use({ locale: 'sv-SE' });

	test('the set-password page and a link that no longer works are in Swedish', async ({
		page,
		app
	}) => {
		const grace = await addTestUser(app, { name: 'Grace Hopper' });
		await page.goto(grace.link);

		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Välj ett lösenord');
		await expect(page.getByText(`För ${grace.email}.`)).toBeVisible();
		await expect(page).toBeAccessible();
		await page.getByLabel('Lösenord', { exact: true }).fill('ett tillräckligt långt lösenord');
		await page.getByLabel('Samma igen').fill('ett tillräckligt långt lösenord');
		await page.getByRole('button', { name: 'Spara och logga in' }).click();
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Översikt');
		await page.context().clearCookies();

		await page.goto(grace.link);

		await expect(page.getByRole('heading', { level: 1 })).toHaveText(
			'Den här länken fungerar inte längre'
		);
		await expect(page.getByText('Be en administratör om en ny.')).toBeVisible();
		await expect(page).toBeAccessible();
	});

	test('a password link that gets no answer says so in Swedish', async ({ page, app }) => {
		const grace = await addTestUser(app, { name: 'Grace Hopper' });
		await page.route(opening, (route) => route.abort('internetdisconnected'));

		await page.goto(grace.link);

		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Länken kunde inte öppnas');
		await expect(
			page.getByText('Verktyget svarade inte. Kontrollera anslutningen och försök igen.')
		).toBeVisible();
		await expect(page.getByRole('button', { name: 'Försök igen' })).toBeVisible();
		await expect(page).toBeAccessible();
	});
});
