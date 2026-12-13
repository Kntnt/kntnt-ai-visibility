import { setUpLink } from '#test/browser/commands.ts';
import { expect, test } from '#test/browser/test.ts';

// The example organisation, which an import made, with no users yet.
test.use({ template: 'set-up-after-import' });

test('the set-up asks nothing about an organisation that an import made, and makes its administrator', async ({
	page,
	app
}) => {
	await page.goto(await setUpLink(app));
	await expect(page.getByLabel('Your name')).toBeVisible();

	await expect(page.getByLabel('Organisation')).toHaveCount(0);
	await expect(page.getByLabel('Time zone')).toHaveCount(0);
	await expect(page).toBeAccessible();

	await page.getByLabel('Your name').fill('Grace Hopper');
	await page.getByLabel('Your email').fill('grace@example.com');
	await page.getByLabel('Password').fill('a password long enough');
	await page.getByRole('button', { name: 'Set up' }).click();

	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Overview');
	await expect(page.getByRole('banner')).toContainText('Example Ltd');
});
