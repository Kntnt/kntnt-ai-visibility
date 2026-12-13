import AxeBuilder from '@axe-core/playwright';
import { expect as playwrightExpect, test as playwrightTest, type Page } from '@playwright/test';
import { createTestDatabase, type TestDatabase } from '../database.ts';
import { startApp } from './app.ts';
import { handedOver } from './run.ts';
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
			const run = handedOver();
			const database = await createTestDatabase(run.serverUrl, template);
			const app = await startApp(run.app, database.url);
			await use({ url: app.url, database });
			await app.stop();
			await database.drop();
		},
		{ scope: 'worker' }
	],
	baseURL: async ({ app }, use) => use(app.url)
});

/** The rules that the accessibility check applies: those of WCAG 2.0, 2.1 and 2.2 at levels A and AA. */
const wcag22aa = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/**
 * Playwright's `expect`, with the accessibility check, which fails on any
 * violation of WCAG 2.2 AA that axe-core finds on the page as it is now,
 * once anything that fades or moves in, such as a menu, has come to rest:
 *
 *     await expect(page).toBeAccessible();
 */
export const expect = playwrightExpect.extend({
	async toBeAccessible(page: Page) {
		// Text that is still fading in has too little contrast.
		await page.evaluate(() =>
			Promise.all(
				document
					.getAnimations()
					.filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
					.map((animation) => animation.finished.catch(() => undefined))
			)
		);
		const { violations } = await new AxeBuilder({ page }).withTags(wcag22aa).analyze();
		const found = violations.map(
			(v) => `- ${v.id}: ${v.help}, at ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`
		);
		return {
			name: 'toBeAccessible',
			pass: violations.length === 0,
			message: () =>
				violations.length === 0
					? 'Expected a violation of WCAG 2.2 AA on the page, but axe-core found none.'
					: `axe-core found violations of WCAG 2.2 AA on the page:\n${found.join('\n')}`
		};
	}
});
