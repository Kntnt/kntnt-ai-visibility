import { eq } from 'drizzle-orm';
import { user } from '#lib/server/db/schema.ts';
import { linkAddress, makeLink, passwordLinkLifetimes } from '#lib/server/links.ts';
import { passwordLink } from '#test/browser/commands.ts';
import { expect, newClientAddress, test } from '#test/browser/test.ts';
import { addTestUser, signIn } from '#test/browser/users.ts';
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
		await page.getByLabel('Email').fill(grace.email);
		await page.getByLabel('Password').fill('not the password at all');
		await page.getByRole('button', { name: 'Sign in' }).click();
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
	const elsewhere = await browser.newContext({ baseURL: app.url });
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
});
