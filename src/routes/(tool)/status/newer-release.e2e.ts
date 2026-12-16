import type { Page } from '@playwright/test';
import { latestRelease } from '#lib/server/db/schema.ts';
import { expect, test } from '#test/browser/signed-in.ts';
import type { App } from '#test/browser/test.ts';
import { addTestUser, signIn } from '#test/browser/users.ts';
import packageJson from '../../../../package.json' with { type: 'json' };

// The notice of a newer release in Status, as the worker learnt it from
// GitHub, which the tests store as the worker would: the browser never asks
// GitHub. The example organisation, with its administrator signed in.
test.use({ template: 'status' });

/** Stores the latest release that the worker learnt, by its tag, as the worker does. */
async function learn(app: App, tag: string): Promise<void> {
	await app.database.db
		.insert(latestRelease)
		.values({ askedAt: new Date(), tag })
		.onConflictDoUpdate({ target: latestRelease.id, set: { tag } });
}

/** The newer release, which no release of the tool will reach. */
const newer = '99.0.0';

/** The address of the changelog at the newer release's tag. */
const changelog = `https://github.com/konzilo/konzilo-ai-visibility/blob/v${newer}/CHANGELOG.md`;

/** The notice, wherever it is on the page. */
const notice = (page: Page, text: string) => page.getByText(text, { exact: true });

test.beforeAll(({ app }) => learn(app, `v${newer}`));
// The other files of the template may run in the same app after this one.
test.afterAll(({ app }) => app.database.db.delete(latestRelease));

test('an administrator is told of a newer release beside the release that runs, with one link, to its changelog', async ({
	page
}) => {
	await page.goto('/status');

	await expect(
		page.getByText(`Konzilo AI Visibility ${packageJson.version}`, { exact: true })
	).toBeVisible();
	const told = notice(
		page,
		`Release ${newer} is out. Ask whoever runs the server to upgrade the tool.`
	);
	await expect(told).toBeVisible();
	await expect(told.getByRole('link')).toHaveCount(1);
	await expect(told.getByRole('link', { name: `Release ${newer} is out.` })).toHaveAttribute(
		'href',
		changelog
	);
	await expect(page).toBeAccessible();
});

test.describe('in Swedish', () => {
	test.use({ locale: 'sv-SE' });

	test('the notice is in Swedish, with the same link', async ({ page }) => {
		await page.goto('/status');

		const told = notice(
			page,
			`Version ${newer} finns. Be den som driver servern att uppgradera verktyget.`
		);
		await expect(told).toBeVisible();
		await expect(told.getByRole('link', { name: `Version ${newer} finns.` })).toHaveAttribute(
			'href',
			changelog
		);
	});
});

test('Status tells of no release the same as the one that runs, a lower one, or one whose tag has another form', async ({
	page,
	app
}) => {
	try {
		for (const tag of [`v${packageJson.version}`, 'v0.0.1', `v${newer}-rc.1`, newer]) {
			await learn(app, tag);
			await page.goto('/status');

			await expect(page.getByRole('heading', { level: 1 })).toHaveText('Status');
			await expect(page.locator('main'), tag).not.toContainText(' is out.');
		}
	} finally {
		await learn(app, `v${newer}`);
	}
});

test('the Overview, which is the printed report, holds no newer release', async ({ page }) => {
	await page.goto('/');
	await page.emulateMedia({ media: 'print' });

	await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
	await expect(page.locator('body')).not.toContainText(newer);
});

test.describe('an observer and an integrator', () => {
	test.use({ storageState: { cookies: [], origins: [] } });

	for (const role of ['observer', 'integrator'] as const) {
		test(`never see the newer release, as an ${role}`, async ({ page, app }) => {
			const password = 'a password long enough';
			const user = await addTestUser(app, { name: 'Grace Hopper', role, password });
			await signIn(page, user.email, password);

			for (const path of ['/', '/status', '/destinations']) {
				await page.goto(path);
				await expect(page.locator('body'), path).not.toContainText(newer);
			}
		});
	}
});
