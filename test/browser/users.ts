import { randomUUID } from 'node:crypto';
import type { Browser, Page } from '@playwright/test';
import { hashPassword } from 'better-auth/crypto';
import { organisation } from '#lib/server/db/schema.ts';
import type { Role } from '#lib/server/installation.ts';
import { linkAddress } from '#lib/server/links.ts';
import { addUser, setPassword } from '#lib/server/users.ts';
import { administrator } from './templates.ts';
import { expect } from './test.ts';
import type { App } from './test.ts';

/** A user that a test has added, with an email of their own, so that tests sharing a database never meet. */
export interface TestUser {
	name: string;
	email: string;
	/** The password link they were given, which works once, for 7 days. */
	link: string;
}

/**
 * Adds a user to the app's organisation, as an administrator does in
 * Settings, with an email no other test has. With a password, they choose it
 * through their link at once, which then works no more.
 */
export async function addTestUser(
	app: App,
	{ name, role = 'observer', password }: { name: string; role?: Role; password?: string }
): Promise<TestUser> {
	const { db } = app.database;
	const [{ id: organisationId }] = await db.select({ id: organisation.id }).from(organisation);
	const email = `${name.split(' ')[0].toLowerCase()}-${randomUUID().slice(0, 8)}@example.com`;
	const added = await addUser(db, new Date(), { organisationId, name, email, role });
	if (added.status !== 'added') throw new Error(`${email} is in use.`);
	if (password) {
		await setPassword(db, new Date(), {
			token: added.token,
			passwordHash: await hashPassword(password)
		});
	}
	return { name, email, link: linkAddress(app.url, '/set-password', added.token) };
}

/** Signs a user in on the sign-in page, in either language, and waits for the Overview. */
export async function signIn(page: Page, email: string, password: string): Promise<void> {
	await page.goto('/sign-in');
	await sendSignIn(page, email, password);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^(Overview|Översikt)$/);
}

/** Signs the template's administrator in, as `signIn` does. */
export const signInTheAdministrator = (page: Page) =>
	signIn(page, administrator.email, administrator.password);

/**
 * Fills in the sign-in form that the page shows, in either language, sends
 * it, and waits for the response, whether it signs the user in or not.
 */
export async function sendSignIn(page: Page, email: string, password: string): Promise<void> {
	await page.getByLabel(/^(Email|E-postadress)$/).fill(email);
	await page.getByLabel(/^(Password|Lösenord)$/).fill(password);
	const responded = page.waitForResponse(
		(response) => response.request().method() === 'POST' && response.url().includes('/sign-in')
	);
	await page.getByRole('button', { name: /^(Sign in|Logga in)$/ }).click();
	await responded;
}

/**
 * Ends the page's session, as signing out does in another browser that holds
 * it, so that the page's next request comes without a valid session.
 */
export async function endSession(page: Page, browser: Browser, app: App): Promise<void> {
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
