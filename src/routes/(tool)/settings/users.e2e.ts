import type { Locator, Page } from '@playwright/test';
import { eq } from 'drizzle-orm';
import { user } from '#lib/server/db/schema.ts';
import { showSection } from '#test/browser/settings.ts';
import { expect, newClientAddress, test } from '#test/browser/test.ts';
import { administrator } from '#test/browser/templates.ts';
import { addTestUser, signIn } from '#test/browser/users.ts';

// The example organisation, with its administrator, to which tests add users with emails of their own.
test.use({ template: 'users', timezoneId: 'Europe/Stockholm' });

/**
 * Signs the administrator in, and opens Settings by its tab, at its Users
 * section, by its heading in the page's language.
 */
async function openSettings(page: Page, users = 'Users'): Promise<void> {
	await signIn(page, administrator.email, administrator.password);
	await page
		.getByRole('banner')
		.getByRole('link', { name: /^(Settings|Inställningar)$/ })
		.click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^(Settings|Inställningar)$/);
	await showSection(page, users);
}

/** The row of the users' table that holds the email. */
function rowOf(page: Page, email: string): Locator {
	return page.getByRole('row').filter({ hasText: email });
}

/** The select of the role in a row of the users' table. */
function roleOf(row: Locator): Locator {
	return row.getByRole('combobox');
}

/** Adds a user on the Settings page, and gives the dialog with their link. */
async function addOnPage(
	page: Page,
	{ name, email, role }: { name: string; email: string; role?: string }
): Promise<Locator> {
	const form = page.getByRole('region', { name: 'Add a user' });
	await form.getByLabel('Name').fill(name);
	await form.getByLabel('Email').fill(email);
	if (role) await form.getByLabel('Role').selectOption({ label: role });
	await form.getByRole('button', { name: 'Add user' }).click();
	return page.getByRole('dialog');
}

/** The link that the dialog shows. */
async function linkIn(dialog: Locator): Promise<string> {
	return (await dialog.getByTestId('password-link').textContent())!.trim();
}

/** A unique email, so that the tests that share a database never meet. */
const uniqueEmail = (name: string) => `${name}-${crypto.randomUUID().slice(0, 8)}@example.com`;

test('an administrator finds every user under the Settings tab, with their role, and whether they await a password', async ({
	page,
	app
}) => {
	const grace = await addTestUser(app, { name: 'Grace Hopper' });
	const alan = await addTestUser(app, {
		name: 'Alan Turing',
		role: 'administrator',
		password: 'a password long enough'
	});

	await openSettings(page);

	// The Settings tab, at its Users section.
	await expect(page).toHaveURL(`${app.url}/settings#users`);
	await expect(page).toHaveTitle('Settings · Konzilo AI Visibility');
	await expect(page.getByRole('banner').getByRole('link', { name: 'Settings' })).toHaveAttribute(
		'aria-current',
		'page'
	);
	await expect(page.getByRole('heading', { level: 2, name: 'Users', exact: true })).toBeVisible();
	await expect(
		page.getByText(
			'An administrator changes everything; an observer sees all results and answers, but no settings; an integrator sees what an observer sees, and connects the destinations.'
		)
	).toBeVisible();
	await expect(page.getByRole('columnheader')).toHaveText(['Name', 'Email', 'Role', 'Actions']);

	const ada = rowOf(page, administrator.email);
	await expect(ada).toContainText(administrator.name);
	await expect(roleOf(ada)).toHaveValue('administrator');
	await expect(ada).not.toContainText('awaiting a password');
	await expect(rowOf(page, grace.email)).toContainText('Grace Hopper');
	await expect(roleOf(rowOf(page, grace.email))).toHaveValue('observer');
	await expect(roleOf(rowOf(page, grace.email))).toHaveAccessibleName('Role of Grace Hopper');
	await expect(roleOf(rowOf(page, grace.email)).getByRole('option')).toHaveText([
		'Administrator',
		'Integrator',
		'Observer'
	]);
	await expect(rowOf(page, grace.email)).toContainText('awaiting a password');
	await expect(roleOf(rowOf(page, alan.email))).toHaveValue('administrator');
	await expect(rowOf(page, alan.email)).not.toContainText('awaiting a password');
	await expect(
		rowOf(page, grace.email).getByRole('button', { name: 'New password link' })
	).toBeVisible();
	await expect(page).toBeAccessible();
});

test('adding a user gives a link that works for 7 days, which Copy link copies', async ({
	page,
	context
}) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	const email = uniqueEmail('grace');
	await openSettings(page);

	const form = page.getByRole('region', { name: 'Add a user' });
	await expect(form.getByLabel('Role')).toHaveValue('observer');
	await expect(form.getByLabel('Role').getByRole('option')).toHaveText([
		'Observer',
		'Integrator',
		'Administrator'
	]);
	await expect(form.getByText('The tool sends no email: you get a link to pass on.')).toBeVisible();
	const before = Date.now();
	const dialog = await addOnPage(page, { name: 'Grace Hopper', email });
	const after = Date.now();

	await expect(dialog.getByRole('heading', { name: 'Grace Hopper is added' })).toBeVisible();
	await expect(dialog).toContainText(
		'Send this link to Grace Hopper yourself; the tool sends no email. It works once, for 7 days.'
	);
	await expect(dialog).not.toContainText('Their old password stops working');
	const link = await linkIn(dialog);
	expect(link).toMatch(/\/set-password#[A-Za-z0-9_-]{43}$/);
	await expect(page).toBeAccessible();

	await dialog.getByRole('button', { name: 'Copy link' }).click();
	await expect(page.getByText('Link copied.')).toBeVisible();
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);

	await dialog.getByRole('button', { name: 'Done' }).click();
	await expect(dialog).toBeHidden();
	await expect(rowOf(page, email)).toContainText('Grace Hopper');
	await expect(roleOf(rowOf(page, email))).toHaveValue('observer');
	await expect(rowOf(page, email)).toContainText('awaiting a password');
	await expect(form.getByLabel('Name')).toHaveValue('');

	// The link opens the page for choosing a password, which says it works for 7 days from now.
	const day = new Intl.DateTimeFormat('en-GB', {
		day: 'numeric',
		month: 'short',
		year: 'numeric',
		timeZone: 'Europe/Stockholm'
	});
	const inAWeek = (instant: number) => day.format(instant + 7 * 24 * 60 * 60 * 1000);
	const other = await context.newPage();
	await other.goto(link);
	await expect(other.getByRole('main')).toContainText(
		new RegExp(
			`For ${email.replace('.', '\\.')}\\. This link works once, until (${inAWeek(before)}|${inAWeek(after)}), \\d\\d:\\d\\d\\.`
		)
	);
});

test('adding a user as an administrator gives them that role', async ({ page }) => {
	const email = uniqueEmail('alan');
	await openSettings(page);

	const dialog = await addOnPage(page, { name: 'Alan Turing', email, role: 'Administrator' });
	await dialog.getByRole('button', { name: 'Done' }).click();

	await expect(roleOf(rowOf(page, email))).toHaveValue('administrator');
});

test('adding a user as an integrator gives them that role', async ({ page }) => {
	const email = uniqueEmail('katherine');
	await openSettings(page);

	const dialog = await addOnPage(page, { name: 'Katherine Johnson', email, role: 'Integrator' });
	await dialog.getByRole('button', { name: 'Done' }).click();

	await expect(roleOf(rowOf(page, email))).toHaveValue('integrator');
	await expect(roleOf(rowOf(page, email)).getByRole('option', { selected: true })).toHaveText(
		'Integrator'
	);
	await expect(page).toBeAccessible();
});

test('an email that a user has already, in any case, is refused', async ({ page, app }) => {
	await openSettings(page);

	await addOnPage(page, { name: 'Another Ada', email: administrator.email.toUpperCase() });

	const form = page.getByRole('region', { name: 'Add a user' });
	await expect(form.getByText('A user has this email already.')).toBeVisible();
	await expect(form.getByLabel('Email')).toHaveAttribute('aria-invalid', 'true');
	await expect(form.getByLabel('Name')).toHaveValue('Another Ada');
	await expect(page.getByRole('dialog')).toBeHidden();
	await expect(page).toBeAccessible();
	const named = await app.database.db
		.select({ id: user.id })
		.from(user)
		.where(eq(user.name, 'Another Ada'));
	expect(named).toEqual([]);
});

test('adding a user needs a name and an email', async ({ page }) => {
	await openSettings(page);

	await addOnPage(page, { name: ' ', email: 'not an email' });

	const form = page.getByRole('region', { name: 'Add a user' });
	await expect(form.getByText('Give the user’s name.')).toBeVisible();
	await expect(form.getByText('Give an email address, such as ada@example.com.')).toBeVisible();
	await expect(page.getByRole('dialog')).toBeHidden();
});

test('a new password link voids the earlier ones, and says that the old password stops working', async ({
	page,
	app,
	context
}) => {
	const grace = await addTestUser(app, { name: 'Grace Hopper' });
	await openSettings(page);

	await rowOf(page, grace.email).getByRole('button', { name: 'New password link' }).click();

	const dialog = page.getByRole('dialog');
	await expect(
		dialog.getByRole('heading', { name: 'A new password link for Grace Hopper' })
	).toBeVisible();
	await expect(dialog).toContainText(
		'Send this link to Grace Hopper yourself; the tool sends no email. It works once, for 7 days. ' +
			'Their old password stops working once they use it.'
	);
	await expect(page).toBeAccessible();
	const link = await linkIn(dialog);
	await dialog.getByRole('button', { name: 'Done' }).click();

	const other = await context.newPage();
	await other.goto(grace.link);
	await expect(other.getByRole('heading', { level: 1 })).toHaveText('This link no longer works');
	await other.goto('about:blank');
	await other.goto(link);
	await expect(other.getByRole('heading', { level: 1 })).toHaveText('Choose a password');
	await expect(other.getByLabel('The same again')).toBeVisible();
});

test('a new observer goes from the link to the Overview, and sees no settings', async ({
	page,
	app,
	browser
}) => {
	const email = uniqueEmail('grace');
	await openSettings(page);
	const dialog = await addOnPage(page, { name: 'Grace Hopper', email });
	const link = await linkIn(dialog);

	const theirs = await browser.newContext({
		baseURL: app.url,
		extraHTTPHeaders: { 'X-Forwarded-For': newClientAddress() }
	});
	const observer = await theirs.newPage();
	await observer.goto(link);
	await expect(observer.getByText(`For ${email}.`)).toBeVisible();
	await observer.getByLabel('Password', { exact: true }).fill('a password long enough');
	await observer.getByLabel('The same again').fill('a password long enough');
	await observer.getByRole('button', { name: 'Save and sign in' }).click();

	await expect(observer).toHaveURL(`${app.url}/`);
	await expect(observer.getByRole('heading', { level: 1 })).toHaveText('Overview');
	await expect(observer.getByRole('banner').getByRole('link', { name: 'Overview' })).toBeVisible();
	await expect(observer.getByRole('banner').getByRole('link', { name: 'Settings' })).toHaveCount(0);
	await observer.getByRole('button', { name: 'Grace Hopper' }).click();
	await expect(observer.getByRole('menu')).toContainText(email);
	await expect(observer.getByRole('menu')).toContainText('Observer');
	await expect(observer).toBeAccessible();

	// The server refuses the observer Settings and its actions, also when asked directly.
	const settings = await observer.goto('/settings');
	expect(settings?.status()).toBe(403);
	for (const [action, form] of [
		['add', { name: 'Mallory', email: uniqueEmail('mallory'), role: 'administrator' }],
		['newLink', { user: email }]
	] as const) {
		const response = await observer.request.post(`/settings?/${action}`, {
			form,
			headers: { origin: app.url }
		});
		expect(response.status(), action).toBe(403);
	}
	const mallory = await app.database.db
		.select({ id: user.id })
		.from(user)
		.where(eq(user.name, 'Mallory'));
	expect(mallory).toEqual([]);

	// Since the link has been used, Grace no longer awaits a password.
	await page.reload();
	await expect(rowOf(page, email)).not.toContainText('awaiting a password');
	await theirs.close();
});

test('the same request to an action from an administrator is let through', async ({
	page,
	app
}) => {
	await signIn(page, administrator.email, administrator.password);
	const email = uniqueEmail('mary');

	const response = await page.request.post('/settings?/add', {
		form: { name: 'Mary Somerville', email, role: 'observer' },
		headers: { origin: app.url }
	});

	expect(response.status()).toBe(200);
	await page.goto('/settings');
	await showSection(page, 'Users');
	await expect(rowOf(page, email)).toContainText('Mary Somerville');
});

test('a visitor without a session is sent from Settings to sign-in, and back', async ({
	page,
	app
}) => {
	await page.goto('/settings');

	await expect(page).toHaveURL(`${app.url}/sign-in?to=${encodeURIComponent('/settings')}`);
});

test.describe('in Swedish', () => {
	test.use({ locale: 'sv-SE' });

	test('Settings, its users and the link’s dialog are in Swedish', async ({ page, app }) => {
		const grace = await addTestUser(app, { name: 'Grace Hopper' });
		const email = uniqueEmail('alan');
		await openSettings(page, 'Användare');

		await expect(page).toHaveTitle('Inställningar · Konzilo AI Visibility');
		await expect(
			page.getByRole('heading', { level: 2, name: 'Användare', exact: true })
		).toBeVisible();
		await expect(
			page.getByText(
				'En administratör ändrar allt; en observatör ser alla resultat och svar, men inga inställningar; en integratör ser det som en observatör ser och kopplar in destinationerna.'
			)
		).toBeVisible();
		await expect(page.getByRole('columnheader')).toHaveText([
			'Namn',
			'E-postadress',
			'Roll',
			'Åtgärder'
		]);
		await expect(roleOf(rowOf(page, grace.email))).toHaveValue('observer');
		await expect(roleOf(rowOf(page, grace.email))).toHaveAccessibleName('Roll för Grace Hopper');
		await expect(
			roleOf(rowOf(page, grace.email)).getByRole('option', { selected: true })
		).toHaveText('Observatör');
		await expect(roleOf(rowOf(page, grace.email)).getByRole('option')).toHaveText([
			'Administratör',
			'Integratör',
			'Observatör'
		]);
		await expect(rowOf(page, grace.email)).toContainText('väntar på ett lösenord');
		await expect(page).toBeAccessible();

		const form = page.getByRole('region', { name: 'Lägg till en användare' });
		await form.getByLabel('Namn').fill('Alan Turing');
		await form.getByLabel('E-postadress').fill(email);
		await form.getByLabel('Roll').selectOption({ label: 'Integratör' });
		await form.getByRole('button', { name: 'Lägg till användare' }).click();

		const dialog = page.getByRole('dialog');
		await expect(dialog.getByRole('heading', { name: 'Alan Turing har lagts till' })).toBeVisible();
		await expect(dialog).toContainText(
			'Skicka den här länken till Alan Turing själv; verktyget skickar ingen e-post. Den fungerar en gång, i 7 dagar.'
		);
		await expect(dialog.getByRole('button', { name: 'Kopiera länken' })).toBeVisible();
		await expect(page).toBeAccessible();
		await dialog.getByRole('button', { name: 'Klar' }).click();
		await expect(roleOf(rowOf(page, email))).toHaveValue('integrator');
		await expect(roleOf(rowOf(page, email)).getByRole('option', { selected: true })).toHaveText(
			'Integratör'
		);
		await expect(page).toBeAccessible();

		await rowOf(page, grace.email).getByRole('button', { name: 'Ny lösenordslänk' }).click();
		await expect(
			dialog.getByRole('heading', { name: 'En ny lösenordslänk för Grace Hopper' })
		).toBeVisible();
		await expect(dialog).toContainText(
			'Det gamla lösenordet slutar fungera när länken har använts.'
		);
	});
});
