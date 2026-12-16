import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { linkAddress, makeLink, setUpLinkLifetime } from '#lib/server/links.ts';
import { setUpLink } from '#test/browser/commands.ts';
import { expect, test, type App } from '#test/browser/test.ts';
import packageJson from '../../../package.json' with { type: 'json' };

// An installation with nothing in it, which each test sets up anew.
test.use({ template: 'set-up', timezoneId: 'Europe/Stockholm' });

test.beforeEach(async ({ app }) => {
	await app.database.db.execute(
		sql`delete from link; delete from "user"; delete from organisation`
	);
});

test('an installation with no administrator shows on every page how to make a set-up link, with a link to the guide of the release that runs', async ({
	page
}) => {
	for (const path of ['/', '/?p=28', '/sign-in', '/set-up']) {
		const response = await page.goto(path);
		expect(response?.status()).toBe(200);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('The tool is not set up yet');
		await expect(
			page.getByText('docker compose exec worker node src/worker/cli.ts link')
		).toBeVisible();
		await expect(
			page.getByRole('link', { name: 'The guide to running the tool says more.' })
		).toHaveAttribute(
			'href',
			`https://github.com/Kntnt/kntnt-ai-visibility/blob/v${packageJson.version}/docs/running.md#the-first-administrator`
		);
	}
	await expect(page).toBeAccessible();
});

test('the set-up link makes the first administrator and the organisation, and signs them in on the Overview', async ({
	page,
	app
}) => {
	await page.goto(await setUpLink(app));

	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Set up the tool');
	await expect(
		page.getByText(
			'This link works once. It makes you the first administrator. Whoever runs the server made it with a command.'
		)
	).toBeVisible();
	await expect(page.getByLabel('Time zone')).toHaveValue('Europe/Stockholm');
	await expect(page).toBeAccessible();

	await page.getByLabel('Your name').fill('Ada Lovelace');
	await page.getByLabel('Your email').fill('Ada@Example.com');
	await page.getByLabel('Password').fill('a password long enough');
	await page.getByLabel('Organisation').fill('Example Ltd');
	await page.getByLabel('Time zone').selectOption('Asia/Tokyo');
	await page.getByRole('button', { name: 'Set up' }).click();

	await expect(page).toHaveURL(`${app.url}/`);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Overview');
	await expect(page.getByRole('banner')).toContainText('Example Ltd');
	await page.getByRole('button', { name: 'Ada Lovelace' }).click();
	await expect(page.getByRole('menu')).toContainText('ada@example.com');
	await expect(page.getByRole('menu')).toContainText('Administrator');
});

test('the set-up page has the theme button', async ({ page, app }) => {
	// Once the page has hydrated, which it has when the browser has loaded all it needs.
	await page.goto(await setUpLink(app), { waitUntil: 'networkidle' });
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Set up the tool');

	await page.getByRole('button', { name: 'Theme: Auto' }).click();
	await page.getByRole('menuitemradio', { name: 'Dark' }).click();

	await expect(page.getByRole('button', { name: 'Theme: Dark' })).toBeVisible();
	await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(34, 34, 38)');
});

test('the set-up refuses a password under 12 characters, and keeps the link working', async ({
	page,
	app
}) => {
	await page.goto(await setUpLink(app));
	await page.getByLabel('Your name').fill('Ada Lovelace');
	await page.getByLabel('Your email').fill('ada@example.com');
	await page.getByLabel('Password').fill('elevenchars');
	await page.getByLabel('Organisation').fill('Example Ltd');
	await page.getByRole('button', { name: 'Set up' }).click();

	await expect(page.getByText('Give a password of at least 12 characters.')).toBeVisible();
	await expect(page.getByLabel('Your name')).toHaveValue('Ada Lovelace');
	await expect(page).toBeAccessible();

	await page.getByLabel('Password').fill('twelve chars');
	await page.getByRole('button', { name: 'Set up' }).click();

	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Overview');
});

test('a set-up link that has been used says so, and to sign in', async ({ page, app }) => {
	const link = await setUpLink(app);
	await page.goto(link);
	await page.getByLabel('Your name').fill('Ada Lovelace');
	await page.getByLabel('Your email').fill('ada@example.com');
	await page.getByLabel('Password').fill('a password long enough');
	await page.getByLabel('Organisation').fill('Example Ltd');
	await page.getByRole('button', { name: 'Set up' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Overview');
	await page.context().clearCookies();

	await page.goto(link);

	await expect(page.getByRole('heading', { level: 1 })).toHaveText('This link has been used');
	await expect(page.getByText('The tool is set up.')).toBeVisible();
	await expect(page).toBeAccessible();
	await page.getByRole('link', { name: 'Sign in' }).click();
	await expect(page).toHaveURL(`${app.url}/sign-in`);
});

test('a set-up link that has expired says so, and how to get a new one', async ({ page, app }) => {
	const token = await makeLink(app.database.db, {
		purpose: 'set-up',
		now: new Date(Date.now() - setUpLinkLifetime - 1000),
		lifetime: setUpLinkLifetime
	});

	await page.goto(linkAddress(app.url, '/set-up', token));

	await expect(page.getByRole('heading', { level: 1 })).toHaveText('This link no longer works');
	await expect(
		page.getByText('docker compose exec worker node src/worker/cli.ts link')
	).toBeVisible();
	await expect(page).toBeAccessible();
});

test('a set-up link that a newer one has replaced says so', async ({ page, app }) => {
	const first = await setUpLink(app);
	await setUpLink(app);

	await page.goto(first);

	await expect(page.getByRole('heading', { level: 1 })).toHaveText('This link no longer works');
});

test('a set-up link that a newer one replaces while its page is open says so when it is sent', async ({
	page,
	app
}) => {
	await page.goto(await setUpLink(app));
	await expect(page.getByLabel('Your name')).toBeVisible();
	await setUpLink(app);

	await page.getByLabel('Your name').fill('Ada Lovelace');
	await page.getByLabel('Your email').fill('ada@example.com');
	await page.getByLabel('Password').fill('a password long enough');
	await page.getByLabel('Organisation').fill('Example Ltd');
	await page.getByRole('button', { name: 'Set up' }).click();

	await expect(page.getByRole('heading', { level: 1 })).toHaveText('This link no longer works');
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
const opening = /\/set-up\?\/open$/;

test('a set-up link that the tool fails to open says so, with a reference that stands in the log, and not that the link no longer works', async ({
	page,
	app
}) => {
	const link = await setUpLink(app);
	const putRight = await hideLinks(app);
	try {
		await page.goto(link);

		await expect(page.getByRole('heading', { level: 1 })).toHaveText(
			'The link could not be opened'
		);
		await expect(
			page.getByText(
				'Something went wrong in the tool. Try again, and if it happens again, tell whoever runs the server.'
			)
		).toBeVisible();
		const reference = await referenceOn(page);
		await expect
			.poll(() => app.logged())
			.toContain(
				`error app [${reference}]: POST /set-up?/open, role none: relation "link" does not exist`
			);
		await expect(page).toBeAccessible();
	} finally {
		await putRight();
	}

	await page.getByRole('button', { name: 'Try again' }).click();

	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Set up the tool');
	await expect(page.getByLabel('Your name')).toBeVisible();
});

test('a set-up link that gets no answer says so, rather than that it is opening, and opens once tried again', async ({
	page,
	app
}) => {
	await page.route(opening, (route) => route.abort('internetdisconnected'));

	await page.goto(await setUpLink(app));

	await expect(page.getByRole('heading', { level: 1 })).toHaveText('The link could not be opened');
	await expect(
		page.getByText('The tool did not answer. Check the connection, and try again.')
	).toBeVisible();
	await expect(page.getByText('Opening the link…')).toHaveCount(0);
	await expect(page).toBeAccessible();

	await page.unroute(opening);
	await page.getByRole('button', { name: 'Try again' }).click();

	await expect(page.getByLabel('Your name')).toBeVisible();
});

test('a set-up that fails in the tool says so, with a reference, and keeps what was typed', async ({
	page,
	app
}) => {
	await page.goto(await setUpLink(app));
	await expect(page.getByLabel('Your name')).toBeVisible();
	const putRight = await hideLinks(app);
	try {
		await page.getByLabel('Your name').fill('Ada Lovelace');
		await page.getByLabel('Your email').fill('ada@example.com');
		await page.getByLabel('Password').fill('a password long enough');
		await page.getByLabel('Organisation').fill('Example Ltd');
		await page.getByRole('button', { name: 'Set up' }).click();

		const toasts = page.getByRole('region', { name: /^Notifications/ });
		await expect(toasts).toContainText('The tool could not be set up.');
		await expect(toasts).toContainText(/Reference: [0-9A-F]{8}/);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Set up the tool');
		await expect(page.getByLabel('Your name')).toHaveValue('Ada Lovelace');
		await expect(page.getByLabel('Organisation')).toHaveValue('Example Ltd');
	} finally {
		await putRight();
	}
});
