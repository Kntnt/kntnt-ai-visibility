import type { BrowserContext } from '@playwright/test';
import { test as base, newClientAddress } from './test.ts';
import { administrator } from './templates.ts';

export { expect } from './test.ts';

/** The cookies of a session, as Playwright keeps a browser's state. */
type Session = Awaited<ReturnType<BrowserContext['storageState']>>;

/**
 * The browser tests' `test`, with every page opened by the administrator of
 * a template that has one, `administrator`, signed in: each worker signs in
 * once, through the sign-in page, and its tests start with that session, so
 * that a file of many tests of what a signed-in user sees spends no time
 * signing in. A test file names its template at its top, as with `test.ts`:
 *
 *     test.use({ template: 'measurement' });
 *
 * A test that is to start signed out, to sign in as another user, says so:
 *
 *     test.use({ storageState: { cookies: [], origins: [] } });
 */
export const test = base.extend<object, { session: Session }>({
	session: [
		async ({ app, browser }, use) => {
			// In English, which WebKit, outside a test's own page, doesn't speak
			// unless told to where the system speaks another language.
			const page = await browser.newPage({
				baseURL: app.url,
				locale: 'en-GB',
				extraHTTPHeaders: { 'X-Forwarded-For': newClientAddress() }
			});
			await page.goto('/sign-in');
			await page.getByLabel('Email').fill(administrator.email);
			await page.getByLabel('Password').fill(administrator.password);
			await page.getByRole('button', { name: 'Sign in' }).click();
			await page.waitForURL(`${app.url}/`);
			const state = await page.context().storageState();
			// The session alone, without Paraglide's cookie of the language, so that
			// the language is chosen as in a browser that has not chosen one, by its
			// preferred languages.
			const session = {
				...state,
				cookies: state.cookies.filter((cookie) => cookie.name !== 'PARAGLIDE_LOCALE')
			};
			await page.close();
			await use(session);
		},
		{ scope: 'worker' }
	],
	storageState: async ({ session }, use) => use(session)
});
