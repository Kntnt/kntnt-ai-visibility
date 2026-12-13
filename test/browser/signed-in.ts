import type { BrowserContext } from '@playwright/test';
import { test as base } from './test.ts';
import { administrator } from './templates.ts';

export { expect } from './test.ts';

/** The cookies of a session, as Playwright keeps a browser's state. */
type Session = Awaited<ReturnType<BrowserContext['storageState']>>;

/**
 * The browser tests' `test`, with every page opened by the administrator of
 * a template that has one, `administrator`, signed in: each worker signs in
 * once, through the sign-in page, and its tests start with that session, so
 * that they sign in no more often than the rate limiting allows. A test file
 * names its template at its top, as with `test.ts`:
 *
 *     test.use({ template: 'measurement' });
 */
export const test = base.extend<object, { session: Session }>({
	session: [
		async ({ app, browser }, use) => {
			const page = await browser.newPage({ baseURL: app.url });
			await page.goto('/sign-in');
			await page.getByLabel('Email').fill(administrator.email);
			await page.getByLabel('Password').fill(administrator.password);
			await page.getByRole('button', { name: 'Sign in' }).click();
			await page.waitForURL(`${app.url}/`);
			const session = await page.context().storageState();
			await page.close();
			await use(session);
		},
		{ scope: 'worker' }
	],
	storageState: async ({ session }, use) => use(session)
});
