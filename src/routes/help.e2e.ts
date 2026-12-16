import type { Page } from '@playwright/test';
import type { Role } from '#lib/server/installation.ts';
import { administrator } from '#test/browser/templates.ts';
import { expect, test, type App } from '#test/browser/test.ts';
import { addTestUser, signIn } from '#test/browser/users.ts';
import packageJson from '../../package.json' with { type: 'json' };

// Help in the user menu, for each role, in the example organisation, set up
// with one administrator, to which the tests add users of their own. GitHub
// is stood in for, since the tests never leave the machine.
test.use({ template: 'administrator' });

test.beforeEach(async ({ context }) => {
	await context.route('https://github.com/**', (route) =>
		route.fulfill({ contentType: 'text/html', body: '<title>A guide</title>' })
	);
});

/** The guide to using the tool, at the tag of the release that runs. */
const usingGuide = `https://github.com/konzilo/konzilo-ai-visibility/blob/v${packageJson.version}/docs/using.md`;

/** Signs in a user of the role, the template's administrator for an administrator, and gives their name. */
async function signInAs(page: Page, app: App, role: Role): Promise<string> {
	if (role === 'administrator') {
		await signIn(page, administrator.email, administrator.password);
		return administrator.name;
	}
	const password = 'a password long enough';
	const user = await addTestUser(app, { name: 'Grace Hopper', role, password });
	await signIn(page, user.email, password);
	return user.name;
}

for (const role of ['administrator', 'integrator', 'observer'] as const) {
	test(`Help in the user menu opens the guide to using the tool at the tag of the release that runs, for an ${role}, in a tab of its own`, async ({
		page,
		app,
		context
	}) => {
		const name = await signInAs(page, app, role);
		await page.waitForLoadState('networkidle');

		await page.getByRole('button', { name }).click();
		const help = page.getByRole('menu').getByRole('menuitem', { name: 'Help' });
		await expect(help).toHaveAttribute('href', usingGuide);
		const opened = context.waitForEvent('page');
		await help.click();

		const guide = await opened;
		await expect(guide).toHaveURL(usingGuide);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Overview');
	});
}

test('Help is not printed, with the user menu open either', async ({ page }) => {
	await signIn(page, administrator.email, administrator.password);
	await page.waitForLoadState('networkidle');
	await page.getByRole('button', { name: administrator.name }).click();
	const help = page.getByRole('menuitem', { name: 'Help' });
	await expect(help).toBeVisible();

	await page.emulateMedia({ media: 'print' });

	await expect(help).toBeHidden();
});

test.describe('in Swedish', () => {
	test.use({ locale: 'sv-SE' });

	test('Help is Hjälp, and opens the same guide', async ({ page }) => {
		await signIn(page, administrator.email, administrator.password);
		await page.waitForLoadState('networkidle');

		await page.getByRole('button', { name: administrator.name }).click();

		await expect(page.getByRole('menuitem', { name: 'Hjälp' })).toHaveAttribute('href', usingGuide);
	});
});

test('a visitor of the sign-in page is not told the release', async ({ page }) => {
	const response = await page.goto('/sign-in');

	expect(await response?.text()).not.toContain(packageJson.version);
});
