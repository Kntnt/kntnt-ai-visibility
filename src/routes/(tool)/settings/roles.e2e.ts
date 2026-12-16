import type { Browser, Locator, Page } from '@playwright/test';
import { eq, sql } from 'drizzle-orm';
import { member, organisation, run, user } from '#lib/server/db/schema.ts';
import { showSection } from '#test/browser/settings.ts';
import { expect, newClientAddress, test, type App } from '#test/browser/test.ts';
import { administrator } from '#test/browser/templates.ts';
import { addTestUser, signIn, type TestUser } from '#test/browser/users.ts';

// The example organisation, with its administrator, to which tests add users with emails of their own.
test.use({ template: 'users' });

/** The password that the users these tests add choose. */
const password = 'a password long enough';

/**
 * Signs a user in, the administrator unless another is given, and opens
 * Settings by its tab, at its Users section, by its heading in the page's
 * language.
 */
async function openSettings(
	page: Page,
	{ email, password }: { email: string; password: string } = administrator,
	users = 'Users'
): Promise<void> {
	await signIn(page, email, password);
	await page
		.getByRole('banner')
		.getByRole('link', { name: /^(Settings|Inställningar)$/ })
		.click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^(Settings|Inställningar)$/);
	await showSection(page, users);
}

/** The row of the users' table that holds the email. */
function rowOf(page: Page, { email }: { email: string }): Locator {
	return page.getByRole('row').filter({ hasText: email });
}

/** The select of the user's role, in their row. */
function roleOf(page: Page, user: { email: string }): Locator {
	return rowOf(page, user).getByRole('combobox');
}

/** The Settings tab of the header. */
function settingsTab(page: Page): Locator {
	return page.getByRole('banner').getByRole('link', { name: /^(Settings|Inställningar)$/ });
}

/** The Status tab of the header. */
function statusTab(page: Page): Locator {
	return page.getByRole('banner').getByRole('link', { name: 'Status' });
}

/** The role that the user menu of the page shows, which it opens and closes again to read. */
async function roleInMenu(page: Page, user: TestUser): Promise<string> {
	await page.getByRole('banner').getByRole('button', { name: user.name }).click();
	const role = page.getByRole('menu').getByText(/^(Administrator|Integrator|Observer)$/);
	const text = (await role.textContent())!;
	await page.keyboard.press('Escape');
	await expect(page.getByRole('menu')).toHaveCount(0);
	return text;
}

/** The region of the page that holds its toasts. */
function toasts(page: Page): Locator {
	return page.getByRole('region', { name: /^(Notifications|Aviseringar)/ });
}

/**
 * Makes the administrator of the template the organisation's only one, by
 * making observers of those that the tests before this one have added.
 */
async function leaveOneAdministrator(app: App): Promise<void> {
	await app.database.db.execute(
		sql`update member set role = 'observer' where role = 'administrator'
			and user_id <> (select id from "user" where email = ${administrator.email})`
	);
}

/** The id of the user with the email. */
async function idOf(app: App, email: string): Promise<string> {
	const [found] = await app.database.db
		.select({ id: user.id })
		.from(user)
		.where(eq(user.email, email));
	return found.id;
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

test('an observer made an administrator finds Settings at their next request', async ({
	page,
	app,
	browser
}) => {
	const grace = await addTestUser(app, { name: 'Grace Hopper', password });
	const theirs = await signedInElsewhere(browser, app, grace);
	await expect(settingsTab(theirs)).toHaveCount(0);
	await openSettings(page);
	await expect(roleOf(page, grace)).toHaveAccessibleName('Role of Grace Hopper');

	await roleOf(page, grace).selectOption({ label: 'Administrator' });

	await expect(page.getByText('Grace Hopper is now an administrator.')).toBeVisible();
	await page.reload();
	await expect(roleOf(page, grace)).toHaveValue('administrator');
	await theirs.reload();
	await expect(settingsTab(theirs)).toBeVisible();
	expect((await theirs.goto('/settings'))?.status()).toBe(200);
	await theirs.context().close();
});

test('a demoted administrator gets 403 from Settings at their next request', async ({
	page,
	app,
	browser
}) => {
	const alan = await addTestUser(app, { name: 'Alan Turing', role: 'administrator', password });
	const theirs = await signedInElsewhere(browser, app, alan);
	expect((await theirs.goto('/settings'))?.status()).toBe(200);
	await openSettings(page);

	await roleOf(page, alan).selectOption({ label: 'Observer' });

	await expect(page.getByText('Alan Turing is now an observer.')).toBeVisible();
	expect((await theirs.goto('/settings'))?.status()).toBe(403);
	const response = await theirs.request.post('/settings?/newLink', {
		form: { user: 'anyone' },
		headers: { origin: app.url }
	});
	expect(response.status()).toBe(403);
	await theirs.goto('/');
	await expect(settingsTab(theirs)).toHaveCount(0);
	await expect(page).toBeAccessible();
	await theirs.context().close();
});

test('a role changed to and from integrator takes effect at the user’s next request', async ({
	page,
	app,
	browser
}) => {
	const grace = await addTestUser(app, { name: 'Grace Hopper', password });
	const theirs = await signedInElsewhere(browser, app, grace);
	expect(await roleInMenu(theirs, grace)).toBe('Observer');
	await openSettings(page);

	await roleOf(page, grace).selectOption({ label: 'Integrator' });

	await expect(toasts(page)).toContainText('Grace Hopper is now an integrator.');
	await page.reload();
	await expect(roleOf(page, grace)).toHaveValue('integrator');
	await theirs.reload();
	expect(await roleInMenu(theirs, grace)).toBe('Integrator');
	await expect(settingsTab(theirs)).toHaveCount(0);
	expect((await theirs.goto('/settings'))?.status()).toBe(403);

	await roleOf(page, grace).selectOption({ label: 'Administrator' });

	await expect(toasts(page)).toContainText('Grace Hopper is now an administrator.');
	await theirs.goto('/');
	await expect(settingsTab(theirs)).toBeVisible();
	expect((await theirs.goto('/settings'))?.status()).toBe(200);
	await expect(page).toBeAccessible();
	await theirs.context().close();
});

test('an administrator made an integrator is refused Settings and Status at their next request, by a link or by the address', async ({
	page,
	app,
	browser
}) => {
	const alan = await addTestUser(app, { name: 'Alan Turing', role: 'administrator', password });
	// Two pages of theirs, drawn while they were an administrator, with the tabs.
	const theirs = await signedInElsewhere(browser, app, alan);
	await theirs.waitForLoadState('networkidle');
	const another = await theirs.context().newPage();
	await another.goto('/', { waitUntil: 'networkidle' });
	await expect(settingsTab(theirs)).toBeVisible();
	await expect(statusTab(another)).toBeVisible();
	await openSettings(page);

	await roleOf(page, alan).selectOption({ label: 'Integrator' });
	await expect(toasts(page)).toContainText('Alan Turing is now an integrator.');

	// The tabs that the pages still show lead to a refusal.
	await settingsTab(theirs).click();
	await expect(theirs.getByRole('heading', { level: 1 })).toHaveText('Access refused');
	await expect(theirs.getByRole('main')).toContainText('Error 403');
	await statusTab(another).click();
	await expect(another.getByRole('heading', { level: 1 })).toHaveText('Access refused');
	await expect(another.getByRole('main')).toContainText('Error 403');

	// So does the address, typed.
	for (const address of ['/settings', '/status']) {
		expect((await theirs.goto(address))?.status(), address).toBe(403);
		await expect(theirs.getByRole('heading', { level: 1 })).toHaveText('Access refused');
	}
	await theirs.goto('/');
	await expect(theirs.getByRole('banner').getByRole('navigation').getByRole('link')).toHaveText([
		'Overview',
		'Destinations'
	]);
	expect(await roleInMenu(theirs, alan)).toBe('Integrator');

	await roleOf(page, alan).selectOption({ label: 'Observer' });

	await expect(toasts(page)).toContainText('Alan Turing is now an observer.');
	await theirs.reload();
	expect(await roleInMenu(theirs, alan)).toBe('Observer');
	await theirs.context().close();
});

test('the server refuses an integrator every action of Settings and Status, with 403', async ({
	page,
	app
}) => {
	const { db } = app.database;
	const katherine = await addTestUser(app, {
		name: 'Katherine Johnson',
		role: 'integrator',
		password
	});
	const grace = await addTestUser(app, { name: 'Grace Hopper' });
	await signIn(page, katherine.email, password);
	const ada = await idOf(app, administrator.email);
	const runsBefore = await db.$count(run);
	const edits = JSON.stringify([{ edit: 'organisation', set: { name: 'Example Group' } }]);

	for (const [address, form] of [
		['/settings?/review', { edits, fingerprint: 'any' }],
		['/settings?/save', { edits, fingerprint: 'any' }],
		['/settings?/add', { name: 'Mallory', email: 'mallory@example.com', role: 'administrator' }],
		['/settings?/newLink', { user: ada }],
		['/settings?/role', { user: ada, role: 'observer' }],
		['/settings?/remove', { user: await idOf(app, grace.email) }],
		['/status?/start', {}]
	] as const) {
		const response = await page.request.post(address, { form, headers: { origin: app.url } });
		expect(response.status(), address).toBe(403);
	}

	const [{ name }] = await db.select({ name: organisation.name }).from(organisation);
	expect(name).toBe('Example Ltd');
	expect(await db.$count(user, eq(user.name, 'Mallory'))).toBe(0);
	expect(await db.$count(user, eq(user.email, grace.email))).toBe(1);
	const [{ role }] = await db
		.select({ role: member.role })
		.from(member)
		.where(eq(member.userId, ada));
	expect(role).toBe('administrator');
	expect(await db.$count(run)).toBe(runsBefore);
});

for (const role of ['Observer', 'Integrator']) {
	test(`an administrator who makes themselves an ${role.toLowerCase()} goes to the Overview`, async ({
		page,
		app
	}) => {
		const alan = await addTestUser(app, { name: 'Alan Turing', role: 'administrator', password });
		await openSettings(page, { email: alan.email, password });

		await roleOf(page, alan).selectOption({ label: role });

		await expect(page).toHaveURL(`${app.url}/`);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Overview');
		await expect(toasts(page)).toContainText(`Alan Turing is now an ${role.toLowerCase()}.`);
		await expect(settingsTab(page)).toHaveCount(0);
	});
}

test('a change of role after the sign-in has ended says no change was made, and makes none, until the administrator has signed in again', async ({
	page,
	app,
	browser
}) => {
	const grace = await addTestUser(app, { name: 'Grace Hopper', password });
	await openSettings(page);
	// The administrator signs out in another browser, with the same session.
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

	await roleOf(page, grace).selectOption({ label: 'Integrator' });

	const dialog = page.getByRole('dialog', { name: 'Your sign-in has ended' });
	await expect(dialog).toBeVisible();
	await expect(page).toHaveURL(`${app.url}/settings#users`);
	await expect(roleOf(page, grace)).toHaveValue('observer');
	await expect(toasts(page)).not.toContainText('is now');
	const roleOfGrace = async () => {
		const [{ role }] = await app.database.db
			.select({ role: member.role })
			.from(member)
			.where(eq(member.userId, await idOf(app, grace.email)));
		return role;
	};
	expect(await roleOfGrace()).toBe('observer');

	await dialog.getByLabel('Password').fill(administrator.password);
	await dialog.getByRole('button', { name: 'Sign in' }).click();

	await expect(toasts(page)).toContainText('Grace Hopper is now an integrator.');
	await expect(roleOf(page, grace)).toHaveValue('integrator');
	expect(await roleOfGrace()).toBe('integrator');
});

test('removing a user asks first, and their next request goes to sign-in', async ({
	page,
	app,
	browser
}) => {
	const grace = await addTestUser(app, { name: 'Grace Hopper', password });
	const theirs = await signedInElsewhere(browser, app, grace);
	await openSettings(page);
	const remove = rowOf(page, grace).getByRole('button', { name: 'Remove' });
	await expect(remove).toHaveAccessibleName('Remove Grace Hopper');

	await remove.click();
	const dialog = page.getByRole('dialog');
	await expect(dialog.getByRole('heading', { name: 'Remove Grace Hopper?' })).toBeVisible();
	await expect(dialog).toContainText('They can no longer sign in. Nothing they did is undone.');
	await expect(page).toBeAccessible();
	await dialog.getByRole('button', { name: 'Cancel' }).click();
	await expect(dialog).toBeHidden();
	await expect(rowOf(page, grace)).toBeVisible();
	await theirs.reload();
	await expect(theirs.getByRole('heading', { level: 1 })).toHaveText('Overview');

	await remove.click();
	await dialog.getByRole('button', { name: 'Remove', exact: true }).click();

	await expect(page.getByText('Grace Hopper removed.')).toBeVisible();
	await expect(dialog).toBeHidden();
	await expect(rowOf(page, grace)).toHaveCount(0);
	await theirs.reload();
	await expect(theirs).toHaveURL(`${app.url}/sign-in`);
	await theirs.getByLabel('Email').fill(grace.email);
	await theirs.getByLabel('Password').fill(password);
	await theirs.getByRole('button', { name: 'Sign in' }).click();
	await expect(theirs.getByText('Wrong email or password.')).toBeVisible();
	await theirs.context().close();
});

test('an administrator who removes themselves while another remains is signed out', async ({
	page,
	app
}) => {
	const alan = await addTestUser(app, { name: 'Alan Turing', role: 'administrator', password });
	await openSettings(page, { email: alan.email, password });

	await rowOf(page, alan).getByRole('button', { name: 'Remove' }).click();
	await page.getByRole('dialog').getByRole('button', { name: 'Remove', exact: true }).click();

	await expect(page).toHaveURL(`${app.url}/sign-in`);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sign in');
	await page.goto('/settings');
	await expect(page).toHaveURL(`${app.url}/sign-in?to=${encodeURIComponent('/settings')}`);

	await page.setExtraHTTPHeaders({ 'X-Forwarded-For': newClientAddress() });
	await openSettings(page);
	await expect(rowOf(page, alan)).toHaveCount(0);
	await expect(rowOf(page, administrator)).toBeVisible();
});

test('the last administrator can be neither removed nor demoted, and the page says why', async ({
	page,
	app
}) => {
	await leaveOneAdministrator(app);
	await openSettings(page);
	const remove = rowOf(page, administrator).getByRole('button', { name: 'Remove' });

	await expect(remove).toBeDisabled();
	await remove.focus();
	await expect(page.getByRole('tooltip')).toHaveText(
		'The organisation keeps at least one administrator.'
	);
	await expect(remove).toHaveAccessibleDescription(
		'The organisation keeps at least one administrator.'
	);
	await expect(page).toBeAccessible();
	await remove.click({ force: true });
	await expect(page.getByRole('dialog')).toHaveCount(0);

	for (const role of ['Observer', 'Integrator']) {
		await roleOf(page, administrator).selectOption({ label: role });

		await expect(toasts(page)).toContainText('The organisation keeps at least one administrator.');
		await expect(roleOf(page, administrator)).toHaveValue('administrator');
		await page.reload();
		await expect(roleOf(page, administrator)).toHaveValue('administrator');
		await expect(settingsTab(page)).toBeVisible();
	}
});

test('with another administrator, the last one can be removed again', async ({ page, app }) => {
	await leaveOneAdministrator(app);
	await openSettings(page);
	await expect(rowOf(page, administrator).getByRole('button', { name: 'Remove' })).toBeDisabled();

	await addTestUser(app, { name: 'Alan Turing', role: 'administrator' });
	await page.reload();

	await expect(rowOf(page, administrator).getByRole('button', { name: 'Remove' })).toBeEnabled();
});

test('the server refuses to remove or demote the last administrator, also when asked directly', async ({
	page,
	app
}) => {
	await leaveOneAdministrator(app);
	await signIn(page, administrator.email, administrator.password);
	const id = await idOf(app, administrator.email);

	for (const [action, form] of [
		['role', { user: id, role: 'observer' }],
		['role', { user: id, role: 'integrator' }],
		['remove', { user: id }]
	] as const) {
		const response = await page.request.post(`/settings?/${action}`, {
			form,
			headers: { origin: app.url }
		});
		expect(response.status(), `${action} ${JSON.stringify(form)}`).toBe(409);
	}

	await page.goto('/settings');
	await showSection(page, 'Users');
	await expect(roleOf(page, administrator)).toHaveValue('administrator');
});

test.describe('in Swedish', () => {
	test.use({ locale: 'sv-SE' });

	test('a change of role, removing and the last administrator are in Swedish', async ({
		page,
		app
	}) => {
		await leaveOneAdministrator(app);
		const grace = await addTestUser(app, { name: 'Grace Hopper' });
		await openSettings(page, administrator, 'Användare');

		const ada = rowOf(page, administrator).getByRole('button', { name: 'Ta bort' });
		await expect(ada).toBeDisabled();
		await ada.focus();
		await expect(page.getByRole('tooltip')).toHaveText(
			'Organisationen behåller minst en administratör.'
		);
		await expect(page).toBeAccessible();
		await roleOf(page, administrator).selectOption({ label: 'Observatör' });
		await expect(toasts(page)).toContainText('Organisationen behåller minst en administratör.');
		await expect(roleOf(page, administrator)).toHaveValue('administrator');

		await expect(roleOf(page, grace)).toHaveAccessibleName('Roll för Grace Hopper');
		await roleOf(page, grace).selectOption({ label: 'Administratör' });
		await expect(toasts(page)).toContainText('Grace Hopper är nu administratör.');
		await roleOf(page, grace).selectOption({ label: 'Integratör' });
		await expect(toasts(page)).toContainText('Grace Hopper är nu integratör.');
		await roleOf(page, grace).selectOption({ label: 'Observatör' });
		await expect(toasts(page)).toContainText('Grace Hopper är nu observatör.');

		await rowOf(page, grace).getByRole('button', { name: 'Ta bort Grace Hopper' }).click();
		const dialog = page.getByRole('dialog');
		await expect(dialog.getByRole('heading', { name: 'Ta bort Grace Hopper?' })).toBeVisible();
		await expect(dialog).toContainText(
			'Användaren kan inte längre logga in. Inget av det användaren har gjort görs ogjort.'
		);
		await expect(dialog.getByRole('button', { name: 'Avbryt' })).toBeVisible();
		await expect(page).toBeAccessible();
		await dialog.getByRole('button', { name: 'Ta bort', exact: true }).click();
		await expect(toasts(page)).toContainText('Grace Hopper har tagits bort.');
		await expect(rowOf(page, grace)).toHaveCount(0);
	});
});
