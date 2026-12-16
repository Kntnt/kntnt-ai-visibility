import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { expect, newClientAddress, test, type App } from '#test/browser/test.ts';
import { administrator } from '#test/browser/templates.ts';
import { addTestUser, signIn, signInTheAdministrator } from '#test/browser/users.ts';

// The example organisation, set up with one administrator, where the tests
// add observers.
test.use({ template: 'users' });

const observerPassword = 'an observer password';

/** Adds an observer who has chosen a password, and signs them in. */
async function signInAnObserver(page: Page, app: App): Promise<void> {
	const observer = await addTestUser(app, { name: 'Olive Observer', password: observerPassword });
	await signIn(page, observer.email, observerPassword);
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

/**
 * The error ID that the page shows, as "Error ID: 7F3A9C2D" in English, or
 * as "Fel-ID: 7F3A9C2D" in Swedish.
 */
async function errorIdOn(page: Page, label = 'Error ID'): Promise<string> {
	const shown = new RegExp(`${label}: ([0-9A-Z]{8})`);
	const line = page.getByText(shown);
	await expect(line).toBeVisible();
	return shown.exec((await line.textContent())!)![1];
}

/** The lines that the app has logged with the error ID, without their prefix. */
function loggedWith(app: App, errorId: string): string[] {
	const prefix = `error app [${errorId}]: `;
	return app
		.logged()
		.split('\n')
		.filter((line) => line.startsWith(prefix))
		.map((line) => line.slice(prefix.length));
}

test('an address that leads nowhere gives a page that says so, and leads to sign-in', async ({
	page,
	app
}) => {
	const response = await page.goto('/no-such-page');

	expect(response?.status()).toBe(404);
	await expect(page).toHaveTitle('Page not found · Konzilo AI Visibility');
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
	await signInTheAdministrator(page);

	const response = await page.goto('/no-such-page');

	expect(response?.status()).toBe(404);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found');
	const header = page.getByRole('banner');
	await expect(header).toContainText('Konzilo AI Visibility');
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
	await expect(page).toHaveTitle('Access refused · Konzilo AI Visibility');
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
	// The app is shared by the tests before this one, whose failed sign-ins
	// Better Auth warns of.
	const since = app.logged().length;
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
		// Logged once, by the database's own reason, never by the query, which
		// would give away the session's token.
		const errorId = await errorIdOn(page);
		await expect
			.poll(() => loggedWith(app, errorId)[0])
			.toBe(`POST /sign-in?/signIn, role none: ${fault}`);
		const loggedHere = app.logged().slice(since);
		expect(loggedHere).not.toContain('Failed query');
		expect(loggedHere).not.toContain('Better Auth');
		expect(loggedHere).not.toContain('SERVER_ERROR');
	} finally {
		await putRight();
	}
});

test('an error in the tool shows a user signed in the page with the header, and an error ID that the log holds with the method, the route and the role', async ({
	page,
	app
}) => {
	await signInTheAdministrator(page);
	const putRight = await hide(app, 'account');
	try {
		const response = await page.goto('/settings');

		expect(response?.status()).toBe(500);
		expect(await response?.text()).not.toContain('does not exist');
		await expect(page).toHaveTitle('Something went wrong · Konzilo AI Visibility');
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Something went wrong');
		await expect(page.getByRole('main')).toContainText('Error 500');
		const errorId = await errorIdOn(page);
		await expect
			.poll(() => loggedWith(app, errorId)[0])
			.toBe('GET /(tool)/settings, role administrator: relation "account" does not exist');
		// Its stack follows, without the query that Drizzle's message holds.
		const lines = loggedWith(app, errorId);
		expect(lines[1]).toMatch(/^\s+at /);
		expect(lines.join('\n')).not.toMatch(/select|from "account"/i);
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
	await signInTheAdministrator(page);
	const putRight = await hide(app, 'member');
	try {
		const response = await page.goto('/');

		expect(response?.status()).toBe(500);
		expect(await response?.text()).not.toContain('does not exist');
		await expect(page.locator('html')).toHaveAttribute('lang', 'en-GB');
		await expect(page).toHaveTitle('Something went wrong · Konzilo AI Visibility');
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Something went wrong');
		await expect(page.getByRole('main')).toContainText(
			'The tool could not show this page. Try again in a while, and if it happens again, tell whoever runs the server.'
		);
		await expect(page.getByRole('main')).toContainText('Error 500');
		const errorId = await errorIdOn(page);
		await expect
			.poll(() => loggedWith(app, errorId)[0])
			.toBe('GET /(tool), role none: relation "member" does not exist');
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
		await expect(header).toContainText('Konzilo AI Visibility');
		await expect(header).toContainText('Something went wrong');
		await expect(footer).toContainText(
			'The tool measures what the providers’ APIs answer. A person using the ChatGPT, Claude or Gemini apps may get another answer.'
		);
		await expect(footer).toContainText(/Printed \d{1,2} \w{3} \d{4}/);
	} finally {
		await putRight();
	}
});

test('where even an error page of the tool’s own can’t be drawn, SvelteKit’s fallback page says so in English and Swedish, with the error ID', async ({
	page,
	app
}) => {
	const putRight = await hide(app, 'member');
	try {
		// SvelteKit answers with its static fallback page where the hook fails
		// for a request that asks neither for a page nor for data.
		await page.route('**/*', (route) =>
			route.continue({ headers: { ...route.request().headers(), accept: 'text/plain' } })
		);
		const response = await page.goto('/');

		expect(response?.status()).toBe(500);
		await expect(page).toHaveTitle('Something went wrong · Något gick fel');
		const main = page.getByRole('main');
		await expect(main.getByRole('heading', { level: 1 })).toHaveText([
			'Something went wrong',
			'Något gick fel'
		]);
		await expect(main).toContainText(
			'The tool could not show this page. Try again in a while, and if it happens again, tell whoever runs the server.'
		);
		await expect(main).toContainText(
			'Verktyget kunde inte visa sidan. Försök igen om en stund, och om det händer igen, säg till den som driver servern.'
		);
		await expect(main).toContainText('Error 500');
		await expect(main).toContainText('Felkod 500');
		const errorId = await errorIdOn(page);
		await expect
			.poll(() => loggedWith(app, errorId)[0])
			.toBe('GET /(tool), role none: relation "member" does not exist');
		await expect(page).toBeAccessible();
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
		await expect(page).toHaveTitle('Sidan finns inte · Konzilo AI Visibility');
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sidan finns inte');
		await expect(page.getByRole('main')).toContainText(
			'Ingen sida i verktyget har den här adressen.'
		);
		await expect(page.getByRole('main')).toContainText('Felkod 404');
		await expect(page.getByRole('link', { name: 'Logga in' })).toBeVisible();
		await expect(page).toBeAccessible();
	});

	test('a user signed in sees it in Swedish with the header', async ({ page }) => {
		await signInTheAdministrator(page);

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
			javaScriptEnabled: false,
			extraHTTPHeaders: { 'X-Forwarded-For': newClientAddress() }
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
			const errorId = await errorIdOn(page, 'Fel-ID');
			await expect
				.poll(() => loggedWith(app, errorId)[0])
				.toMatch(/^POST \/sign-in\?\/signIn, role none: /);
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
			await expect(page).toHaveTitle('Något gick fel · Konzilo AI Visibility');
			await expect(page.getByRole('heading', { level: 1 })).toHaveText('Något gick fel');
			await expect(page.getByRole('main')).toContainText('Felkod 500');
			await errorIdOn(page, 'Fel-ID');
			await expect(page).toBeAccessible();
		} finally {
			await putRight();
		}
	});
});
