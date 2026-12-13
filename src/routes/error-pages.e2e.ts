import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { expect, test, type App } from '#test/browser/test.ts';
import { administrator } from '#test/browser/templates.ts';
import { addTestUser, signIn as signInAs } from '#test/browser/users.ts';

// The example organisation, set up with one administrator, where the tests
// add observers.
test.use({ template: 'users' });

const observerPassword = 'an observer password';

/** Adds an observer who has chosen a password, and signs them in. */
async function signInAnObserver(page: Page, app: App): Promise<void> {
	const observer = await addTestUser(app, { name: 'Olive Observer', password: observerPassword });
	await signInAs(page, observer.email, observerPassword);
}

/** Signs the administrator in, on a sign-in page in either language. */
async function signIn(page: Page): Promise<void> {
	await page.goto('/sign-in');
	await page.getByLabel(/^(Email|E-postadress)$/).fill(administrator.email);
	await page.getByLabel(/^(Password|Lösenord)$/).fill(administrator.password);
	await page.getByRole('button', { name: /^(Sign in|Logga in)$/ }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^(Overview|Översikt)$/);
}

/** What a fault inside the tool says in the tests, which must never reach a page. */
const fault = 'a fault inside the tool';

/**
 * Makes the database refuse every new session, as a fault inside the tool
 * would, so that signing in fails. Gives what puts it right again.
 */
async function refuseSessions(app: App): Promise<() => Promise<void>> {
	await app.database.db.execute(
		sql.raw(`create function refuse_session() returns trigger language plpgsql
			as $$ begin raise exception '${fault}'; end $$;
			create trigger refuse_session before insert on session
			for each row execute function refuse_session()`)
	);
	return async () => {
		await app.database.db.execute(
			sql`drop trigger refuse_session on session; drop function refuse_session()`
		);
	};
}

/**
 * Makes a table unreadable, as a fault inside the tool, or a database that
 * the tool can't reach, would. Without `member`, the tool can't tell who is
 * signed in; without `account`, Settings can't list the users. Gives what
 * puts it right again.
 */
async function hide(app: App, table: 'member' | 'account'): Promise<() => Promise<void>> {
	await app.database.db.execute(sql.raw(`alter table ${table} rename to ${table}_elsewhere`));
	return async () => {
		await app.database.db.execute(sql.raw(`alter table ${table}_elsewhere rename to ${table}`));
	};
}

test('an address that leads nowhere gives a page that says so, and leads to sign-in', async ({
	page,
	app
}) => {
	const response = await page.goto('/no-such-page');

	expect(response?.status()).toBe(404);
	await expect(page).toHaveTitle('Page not found · Kntnt AI Visibility');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found');
	await expect(page.getByRole('main')).toContainText('No page of the tool has this address.');
	await expect(page.getByRole('main')).toContainText('Error 404');
	await expect(page.getByRole('navigation')).toHaveCount(0);
	await expect(page).toBeAccessible();

	await page.getByRole('link', { name: 'Sign in' }).click();
	await expect(page).toHaveURL(`${app.url}/sign-in`);
});

test('a user signed in sees an address that leads nowhere with the header, and a way back to the Overview', async ({
	page,
	app
}) => {
	await signIn(page);

	const response = await page.goto('/no-such-page');

	expect(response?.status()).toBe(404);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found');
	const header = page.getByRole('banner');
	await expect(header).toContainText('Kntnt AI Visibility');
	await expect(header).toContainText('Example Ltd');
	await expect(header.getByRole('link', { name: 'Overview' })).not.toHaveAttribute('aria-current');
	await expect(header.getByRole('button', { name: administrator.name })).toBeVisible();
	await expect(page).toBeAccessible();

	await page.getByRole('main').getByRole('link', { name: 'Go to the Overview' }).click();
	await expect(page).toHaveURL(`${app.url}/`);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Overview');
});

test('an observer who asks for Settings is refused, with the header', async ({ page, app }) => {
	await signInAnObserver(page, app);

	const response = await page.goto('/settings');

	expect(response?.status()).toBe(403);
	await expect(page).toHaveTitle('Access refused · Kntnt AI Visibility');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Access refused');
	await expect(page.getByRole('main')).toContainText(
		'Your role does not give you access to this page. An administrator can change it.'
	);
	await expect(page.getByRole('main')).toContainText('Error 403');
	const header = page.getByRole('banner');
	await expect(header.getByRole('link', { name: 'Overview' })).toBeVisible();
	await expect(header.getByRole('link', { name: 'Settings' })).toHaveCount(0);
	await expect(header.getByRole('button', { name: 'Olive Observer' })).toBeVisible();
	await expect(page).toBeAccessible();
});

test('an error in the tool gives a page that says so, and nothing of the error', async ({
	page,
	app
}) => {
	await page.goto('/sign-in');
	const putRight = await refuseSessions(app);
	try {
		await page.getByLabel('Email').fill(administrator.email);
		await page.getByLabel('Password').fill(administrator.password);
		const answer = page.waitForResponse((response) => response.request().method() === 'POST');
		await page.getByRole('button', { name: 'Sign in' }).click();

		expect(await (await answer).text()).not.toContain(fault);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Something went wrong');
		await expect(page.getByRole('main')).toContainText(
			'The tool could not show this page. Try again in a while, and if it happens again, tell whoever runs the server.'
		);
		await expect(page.getByRole('main')).toContainText('Error 500');
		await expect(page.locator('body')).not.toContainText(fault);
		await expect(page).toBeAccessible();
	} finally {
		await putRight();
	}
});

test('an error in the tool shows a user signed in the page with the header', async ({
	page,
	app
}) => {
	await signIn(page);
	const putRight = await hide(app, 'account');
	try {
		const response = await page.goto('/settings');

		expect(response?.status()).toBe(500);
		expect(await response?.text()).not.toContain('does not exist');
		await expect(page).toHaveTitle('Something went wrong · Kntnt AI Visibility');
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Something went wrong');
		await expect(page.getByRole('main')).toContainText('Error 500');
		const header = page.getByRole('banner');
		await expect(header.getByRole('link', { name: 'Settings' })).toHaveAttribute(
			'aria-current',
			'page'
		);
		await expect(header.getByRole('button', { name: administrator.name })).toBeVisible();
		await expect(page).toBeAccessible();
	} finally {
		await putRight();
	}
});

test('where the tool cannot read who is signed in, every page says that something went wrong', async ({
	page,
	app
}) => {
	await signIn(page);
	const putRight = await hide(app, 'member');
	try {
		const response = await page.goto('/');

		expect(response?.status()).toBe(500);
		expect(await response?.text()).not.toContain('does not exist');
		await expect(page.locator('html')).toHaveAttribute('lang', 'en-GB');
		await expect(page).toHaveTitle('Something went wrong · Kntnt AI Visibility');
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Something went wrong');
		await expect(page.getByRole('main')).toContainText(
			'The tool could not show this page. Try again in a while, and if it happens again, tell whoever runs the server.'
		);
		await expect(page.getByRole('main')).toContainText('Error 500');
		await expect(page).toBeAccessible();
	} finally {
		await putRight();
	}
});

test('where the tool cannot read who is signed in, the page prints with the tool’s own header and footer, in the light theme', async ({
	page,
	context,
	app
}) => {
	await context.addCookies([{ name: 'kav-theme', value: 'dark', url: app.url }]);
	const putRight = await hide(app, 'member');
	try {
		await page.goto('/sign-in');
		const header = page.locator('[data-print="header"]');
		const footer = page.locator('[data-print="footer"]');
		await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(34, 34, 38)');
		await expect(header).toBeHidden();
		await expect(footer).toBeHidden();

		await page.emulateMedia({ media: 'print' });

		await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
		await expect(header).toContainText('Kntnt AI Visibility');
		await expect(header).toContainText('Something went wrong');
		await expect(footer).toContainText(
			'The tool measures what the providers’ APIs answer. A person using the ChatGPT, Claude or Gemini apps may get another answer.'
		);
		await expect(footer).toContainText(/Printed \d{1,2} \w{3} \d{4}/);
	} finally {
		await putRight();
	}
});

test.describe('in Swedish', () => {
	test.use({ locale: 'sv-SE' });

	test('an address that leads nowhere gives a page in Swedish', async ({ page }) => {
		const response = await page.goto('/no-such-page');

		expect(response?.status()).toBe(404);
		await expect(page.locator('html')).toHaveAttribute('lang', 'sv-SE');
		await expect(page).toHaveTitle('Sidan finns inte · Kntnt AI Visibility');
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sidan finns inte');
		await expect(page.getByRole('main')).toContainText(
			'Ingen sida i verktyget har den här adressen.'
		);
		await expect(page.getByRole('main')).toContainText('Felkod 404');
		await expect(page.getByRole('link', { name: 'Logga in' })).toBeVisible();
		await expect(page).toBeAccessible();
	});

	test('a user signed in sees it in Swedish with the header', async ({ page }) => {
		await signIn(page);

		await page.goto('/no-such-page');

		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sidan finns inte');
		await expect(page.getByRole('banner').getByRole('link', { name: 'Översikt' })).toBeVisible();
		await expect(
			page.getByRole('main').getByRole('link', { name: 'Gå till översikten' })
		).toBeVisible();
		await expect(page).toBeAccessible();
	});

	test('an observer who asks for Settings is refused in Swedish, with the header', async ({
		page,
		app
	}) => {
		await signInAnObserver(page, app);

		const response = await page.goto('/settings');

		expect(response?.status()).toBe(403);
		await expect(page.locator('html')).toHaveAttribute('lang', 'sv-SE');
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Åtkomst nekad');
		await expect(page.getByRole('main')).toContainText(
			'Din roll ger dig inte åtkomst till den här sidan. En administratör kan ändra den.'
		);
		await expect(page.getByRole('main')).toContainText('Felkod 403');
		await expect(page.getByRole('banner').getByRole('link', { name: 'Översikt' })).toBeVisible();
		await expect(page).toBeAccessible();
	});

	test('an error in the tool gives a page in Swedish, also without JavaScript', async ({
		browser,
		app
	}) => {
		const context = await browser.newContext({
			baseURL: app.url,
			locale: 'sv-SE',
			javaScriptEnabled: false
		});
		const page = await context.newPage();
		await page.goto('/sign-in');
		const putRight = await refuseSessions(app);
		try {
			await page.getByLabel('E-postadress').fill(administrator.email);
			await page.getByLabel('Lösenord').fill(administrator.password);
			const answer = page.waitForResponse((response) => response.request().method() === 'POST');
			await page.getByRole('button', { name: 'Logga in' }).click();

			expect((await answer).status()).toBe(500);
			await expect(page.getByRole('heading', { level: 1 })).toHaveText('Något gick fel');
			await expect(page.getByRole('main')).toContainText('Felkod 500');
			// The accessibility check needs JavaScript; the test above runs it on the page.
			await expect(page.locator('body')).not.toContainText(fault);
		} finally {
			await putRight();
			await context.close();
		}
	});

	test('where the tool cannot read who is signed in, the page is in Swedish, in the theme chosen', async ({
		page,
		context,
		app
	}) => {
		await context.addCookies([{ name: 'kav-theme', value: 'dark', url: app.url }]);
		const putRight = await hide(app, 'member');
		try {
			const response = await page.goto('/sign-in');

			expect(response?.status()).toBe(500);
			await expect(page.locator('html')).toHaveAttribute('lang', 'sv-SE');
			await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
			await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(34, 34, 38)');
			await expect(page).toHaveTitle('Något gick fel · Kntnt AI Visibility');
			await expect(page.getByRole('heading', { level: 1 })).toHaveText('Något gick fel');
			await expect(page.getByRole('main')).toContainText('Felkod 500');
			await expect(page).toBeAccessible();
		} finally {
			await putRight();
		}
	});
});
