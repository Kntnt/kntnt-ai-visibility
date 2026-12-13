import type { BrowserContext, Cookie, Page } from '@playwright/test';
import { eq, sql } from 'drizzle-orm';
import { session } from '#lib/server/db/schema.ts';
import { expect, test, type App } from '#test/browser/test.ts';
import { administrator } from '#test/browser/templates.ts';

// The example organisation, set up with one administrator.
test.use({ template: 'administrator' });

const hour = 60 * 60 * 1000;
const day = 24 * hour;

/** Signs the administrator in, and waits for the Overview. */
async function signIn(page: Page): Promise<void> {
	await page.goto('/sign-in');
	await page.getByLabel('Email').fill(administrator.email);
	await page.getByLabel('Password').fill(administrator.password);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Overview');
}

/** The cookie that holds the browser's session, as Better Auth names it. */
async function sessionCookie(context: BrowserContext): Promise<Cookie> {
	const cookie = (await context.cookies()).find(({ name }) => name.endsWith('session_token'));
	if (!cookie) throw new Error('The browser holds no session cookie.');
	return cookie;
}

/** The session's token, which the cookie holds signed, as `token.signature`. */
function tokenOf(cookie: Cookie): string {
	return decodeURIComponent(cookie.value).split('.')[0];
}

/** When the browser's session expires, as the database holds it. */
async function expiry(app: App, context: BrowserContext): Promise<number> {
	const token = tokenOf(await sessionCookie(context));
	const [row] = await app.database.db
		.select({ expiresAt: session.expiresAt })
		.from(session)
		.where(eq(session.token, token));
	return row.expiresAt.getTime();
}

/**
 * Makes the browser's session as old as if it had been made or renewed this
 * long ago: its expiry in the database and its cookie's in the browser both
 * move back by as much.
 */
async function age(app: App, context: BrowserContext, by: number): Promise<void> {
	const cookie = await sessionCookie(context);
	await app.database.db.execute(
		sql`update session set expires_at = expires_at - ${`${by} milliseconds`}::interval where token = ${tokenOf(cookie)}`
	);
	await context.addCookies([{ ...cookie, expires: cookie.expires - by / 1000 }]);
}

test('a session lasts 30 days', async ({ page, context, app }) => {
	await signIn(page);

	const now = Date.now();
	expect((await sessionCookie(context)).expires * 1000).toBeGreaterThan(now + 30 * day - 60_000);
	expect((await sessionCookie(context)).expires * 1000).toBeLessThan(now + 30 * day + 60_000);
	expect(await expiry(app, context)).toBeGreaterThan(now + 30 * day - 60_000);
	expect(await expiry(app, context)).toBeLessThan(now + 30 * day + 60_000);
});

test('a session used within a day of its last renewal keeps its expiry', async ({
	page,
	context,
	app
}) => {
	await signIn(page);
	await age(app, context, 23 * hour);
	const before = {
		cookie: (await sessionCookie(context)).expires,
		database: await expiry(app, context)
	};

	await page.goto('/');

	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Overview');
	expect((await sessionCookie(context)).expires).toBe(before.cookie);
	expect(await expiry(app, context)).toBe(before.database);
});

test('a session used a day or more after its last renewal is renewed for 30 days', async ({
	page,
	context,
	app
}) => {
	await signIn(page);
	await age(app, context, 25 * hour);

	await page.goto('/');

	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Overview');
	const now = Date.now();
	expect((await sessionCookie(context)).expires * 1000).toBeGreaterThan(now + 30 * day - 60_000);
	expect(await expiry(app, context)).toBeGreaterThan(now + 30 * day - 60_000);
});

test('a session that has expired leads to sign-in, even where the browser still holds its cookie', async ({
	page,
	context,
	app
}) => {
	await signIn(page);
	const token = tokenOf(await sessionCookie(context));
	await app.database.db.execute(
		sql`update session set expires_at = now() - interval '1 minute' where token = ${token}`
	);

	await page.goto('/');

	await expect(page).toHaveURL(`${app.url}/sign-in`);
});

test('a session ended in the database stops working at the next request', async ({
	page,
	context,
	app
}) => {
	await signIn(page);
	const token = tokenOf(await sessionCookie(context));
	await app.database.db.delete(session).where(eq(session.token, token));

	await page.goto('/');

	await expect(page).toHaveURL(`${app.url}/sign-in`);
});
