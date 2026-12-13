import { test as playwrightTest } from '@playwright/test';
import { createTestDatabase, type TestDatabase } from '../database.ts';
import { startApp } from './app.ts';
import { runVariables } from './global-setup.ts';
import type { Template } from './templates.ts';

/** The app that a worker's tests run against. */
export interface App {
	/** Its address, which `page.goto()` resolves paths against. */
	url: string;
	/** The database of its own that it runs against. */
	database: TestDatabase;
}

/**
 * Playwright's `test`, with the built app: each worker runs it on a port of
 * its own, against a copy of a template, so that workers never see each
 * other's writes. The template is `migrated`, an empty installation, unless
 * a test file names another at its top, as Playwright requires; its tests then
 * run in workers of their own:
 *
 *     test.use({ template: 'example' });
 */
export const test = playwrightTest.extend<object, { template: Template; app: App }>({
	template: ['migrated', { scope: 'worker', option: true }],
	app: [
		async ({ template }, use) => {
			const database = await createTestDatabase(runVariable('serverUrl'), template);
			const app = await startApp(runVariable('app'), database.url);
			await use({ url: app.url, database });
			await app.stop();
			await database.drop();
		},
		{ scope: 'worker' }
	],
	baseURL: async ({ app }, use) => use(app.url)
});

export { expect } from '@playwright/test';

/** What the global set-up has told the workers. */
function runVariable(name: keyof typeof runVariables): string {
	const value = process.env[runVariables[name]];
	if (!value) throw new Error(`${runVariables[name]} is not set: run the tests with Playwright.`);
	return value;
}
