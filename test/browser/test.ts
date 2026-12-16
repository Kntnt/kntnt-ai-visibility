import { randomBytes } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import {
	expect as playwrightExpect,
	test as playwrightTest,
	type BrowserContext,
	type Page
} from '@playwright/test';
import { themeAttribute } from '#lib/theme.ts';
import { createTestDatabase, type TestDatabase } from '../database.ts';
import { startReceiver, type Receiver } from '../receiver.ts';
import { startApp } from './app.ts';
import { handedOver } from './run.ts';
import type { Template } from './templates.ts';

/** The app that a worker's tests run against. */
export interface App {
	/** Its address, which `page.goto()` resolves paths against. */
	url: string;
	/** The database of its own that it runs against. */
	database: TestDatabase;
	/** What it has logged since it started, such as `error app [7F3A9C2D]: …`. */
	logged(): string;
}

/**
 * Playwright's `test`, with the built app: each worker runs it on a port of
 * its own, against a copy of a template, so that workers never see each
 * other's writes. The template is `migrated`, an empty installation, unless
 * a test file names another at its top, as Playwright requires; its tests then
 * run in workers of their own:
 *
 *     test.use({ template: 'example' });
 *
 * The tests reach the app directly, where Caddy stands in front of it in an
 * installation, and give the client's address as Caddy does, in
 * `X-Forwarded-For`. Each test is a client at an address of its own, so that
 * Better Auth's rate limiting, which allows three sign-ins from one address
 * in ten seconds, counts each test's sign-ins alone. A test that needs
 * another client gives its page another address:
 *
 *     await page.setExtraHTTPHeaders({ 'X-Forwarded-For': newClientAddress() });
 *
 * The app never reaches a provider: it asks the playback server in place of
 * each (see `playback-server.ts`), with no API keys, unless a test file gives
 * keys at its top, as `.env` would. Each key names the recording that the
 * provider's calls get, from `test/recordings/<provider>/`:
 *
 *     test.use({ apiKeys: { claude: keyPlaying('answer-without-search') } });
 *
 * It has no key secret either, unless a test file gives one, as `.env` would,
 * for the keys entered in Settings:
 *
 *     test.use({ keySecret: 'a key secret of at least 32 characters' });
 *
 * A test file whose tests reach the app through Caddy, from the image and with
 * the Caddyfile of an installation, says so at its top. Caddy serves it with
 * HTTPS from a certificate authority of its own, which the browser must
 * accept, and gives the client's address itself, whatever a test sends:
 *
 *     test.use({ behindCaddy: true, ignoreHTTPSErrors: true });
 *
 * The app allows private destinations, as `.env` would, so that it delivers
 * to the fake receiver, which a test that asks for `receiver` gets, started
 * for it alone on the machine's own loopback address (see `../receiver.ts`).
 * A test file whose app is to refuse them says so at its top:
 *
 *     test.use({ allowPrivateDestinations: false });
 *
 * The app tells administrators of a newer release, as `.env` has it when it
 * leaves out `AI_VISIBILITY_CHECK_FOR_RELEASES`. A test file, or a group of
 * its tests, whose app is not to says so:
 *
 *     test.use({ checkForReleases: false });
 *
 * A test fails where a page that it visits, in its own browser context or
 * one it makes with `browser.newContext()`, reports a violation of the
 * Content Security Policy, so that the policy is proven against every page
 * that the tests visit. A test of the policy itself reads the violations
 * from `policyViolations`, each as a line that names the directive, and
 * empties it.
 */
export const test = playwrightTest.extend<
	{ receiver: Receiver; policyViolations: string[] },
	{
		template: Template;
		behindCaddy: boolean;
		apiKeys: Record<string, string>;
		keySecret: string | undefined;
		allowPrivateDestinations: boolean;
		checkForReleases: boolean;
		app: App;
	}
>({
	template: ['migrated', { scope: 'worker', option: true }],
	behindCaddy: [false, { scope: 'worker', option: true }],
	apiKeys: [{}, { scope: 'worker', option: true }],
	keySecret: [undefined, { scope: 'worker', option: true }],
	allowPrivateDestinations: [true, { scope: 'worker', option: true }],
	checkForReleases: [true, { scope: 'worker', option: true }],
	app: [
		async (
			{ template, behindCaddy, apiKeys, keySecret, allowPrivateDestinations, checkForReleases },
			use
		) => {
			const run = handedOver();
			const database = await createTestDatabase(run.serverUrl, template);
			const reaching = { playback: run.playback, apiKeys, keySecret };
			const app = await startApp(run.app, database.url, reaching, {
				behindCaddy,
				allowPrivateDestinations,
				checkForReleases
			});
			await use({ url: app.url, database, logged: () => app.logged() });
			await app.stop();
			await database.drop();
		},
		{ scope: 'worker' }
	],
	// eslint-disable-next-line no-empty-pattern -- Playwright reads a fixture's dependencies from its pattern.
	receiver: async ({}, use) => {
		const receiver = await startReceiver();
		await use(receiver);
		await receiver.stop();
	},
	baseURL: async ({ app }, use) => use(app.url),
	context: async ({ context, extraHTTPHeaders, policyViolations }, use) => {
		await watchPolicy(context, policyViolations);
		await context.setExtraHTTPHeaders({
			...extraHTTPHeaders,
			'X-Forwarded-For': newClientAddress()
		});
		await use(context);
	},
	policyViolations: [
		async ({ browser }, use) => {
			const violations: string[] = [];
			// Watches the contexts that the test makes itself too, besides its
			// own, which `context` watches, should it be made before this.
			// eslint-disable-next-line @typescript-eslint/unbound-method -- called on the browser, and put back as it was.
			const newContext = browser.newContext;
			browser.newContext = async (options) => {
				const context = await newContext.call(browser, options);
				await watchPolicy(context, violations);
				return context;
			};
			try {
				await use(violations);
			} finally {
				browser.newContext = newContext;
			}
			playwrightExpect(violations, 'The pages broke the Content Security Policy.').toEqual([]);
		},
		{ auto: true }
	]
});

/** The browser contexts whose pages report violations of the Content Security Policy already. */
const watched = new WeakSet<BrowserContext>();

/**
 * Has every page of the context, and every frame in it, report each
 * violation of the Content Security Policy, as the browser reports it to
 * the page, into the list: which directive blocked what, where, on which
 * page.
 */
async function watchPolicy(context: BrowserContext, violations: string[]): Promise<void> {
	if (watched.has(context)) return;
	watched.add(context);
	await context.exposeBinding('reportPolicyViolation', (_source, violation: string) => {
		violations.push(violation);
	});
	await context.addInitScript(() => {
		document.addEventListener(
			'securitypolicyviolation',
			(event) => {
				const blocked = event.blockedURI || 'inline';
				const at = event.sourceFile ? ` at ${event.sourceFile}:${event.lineNumber}` : '';
				const page = window as unknown as { reportPolicyViolation(text: string): Promise<void> };
				void page.reportPolicyViolation(
					`${event.effectiveDirective} blocked ${blocked}${at} on ${location.href}`
				);
			},
			true
		);
	});
}

/** An address for a client of a test's own, picked at random among the private ones, 10.0.0.0/8. */
export function newClientAddress(): string {
	const [b, c, d] = randomBytes(3);
	return `10.${b}.${c}.${d}`;
}

/** The rules that the accessibility check applies: those of WCAG 2.0, 2.1 and 2.2 at levels A and AA. */
const wcag22aa = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** The themes that the accessibility check runs the page in. */
const checkedThemes = ['light', 'dark'] as const;

/**
 * Playwright's `expect`, with the accessibility check, which fails on any
 * violation of WCAG 2.2 AA that axe-core finds on the page as it is now, in
 * the light theme and in the dark, once anything that fades or moves in,
 * such as a menu or a change of colour, has come to rest. It then gives the
 * page back the theme it had:
 *
 *     await expect(page).toBeAccessible();
 */
export const expect = playwrightExpect.extend({
	async toBeAccessible(page: Page) {
		const chosen = await page.locator('html').getAttribute(themeAttribute);
		const found: string[] = [];
		try {
			for (const theme of checkedThemes) {
				await drawIn(page, theme);
				const { violations } = await new AxeBuilder({ page }).withTags(wcag22aa).analyze();
				if (violations.length === 0) continue;
				found.push(
					`in the ${theme} theme:`,
					...violations.map(
						(v) => `- ${v.id}: ${v.help}, at ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`
					)
				);
			}
		} finally {
			await drawIn(page, chosen);
		}
		return {
			name: 'toBeAccessible',
			pass: found.length === 0,
			message: () =>
				found.length === 0
					? 'Expected a violation of WCAG 2.2 AA on the page, but axe-core found none.'
					: `axe-core found violations of WCAG 2.2 AA on the page ${found.join('\n')}`
		};
	}
});

/**
 * Draws the page in a theme, as the server would have drawn it, or with no
 * theme, and waits until what fades or moves has come to rest: text that is
 * still fading in, or changing colour, has too little contrast.
 */
async function drawIn(page: Page, theme: string | null): Promise<void> {
	await page.evaluate(
		async ([attribute, theme]) => {
			const html = document.documentElement;
			if (theme === null) html.removeAttribute(attribute);
			else html.setAttribute(attribute, theme);
			await Promise.all(
				document
					.getAnimations()
					.filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
					.map((animation) => animation.finished.catch(() => undefined))
			);
		},
		[themeAttribute, theme] as const
	);
}
