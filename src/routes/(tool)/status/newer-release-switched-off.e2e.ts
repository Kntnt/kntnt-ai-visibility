import { latestRelease } from '#lib/server/db/schema.ts';
import { expect, test } from '#test/browser/signed-in.ts';
import packageJson from '../../../../package.json' with { type: 'json' };

// Status with AI_VISIBILITY_CHECK_FOR_RELEASES set to false in .env, and a
// newer release learnt before it was. The example organisation, with its
// administrator signed in.
test.use({ template: 'status', checkForReleases: false });

test.beforeAll(({ app }) =>
	app.database.db.insert(latestRelease).values({ askedAt: new Date(), tag: 'v99.0.0' })
);
test.afterAll(({ app }) => app.database.db.delete(latestRelease));

test('Status tells of no newer release, even one learnt before it was switched off', async ({
	page
}) => {
	await page.goto('/status');

	await expect(
		page.getByText(`Konzilo AI Visibility ${packageJson.version}`, { exact: true })
	).toBeVisible();
	await expect(page.locator('body')).not.toContainText('99.0.0');
});
