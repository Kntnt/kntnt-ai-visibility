import { expect, test } from '#test/browser/test.ts';

// An installation from before 0.3.0 that holds two organisations.
test.use({ template: 'several-organisations' });

test('every page says that the installation holds several organisations and must be split', async ({
	page
}) => {
	for (const path of ['/', '/?p=28', '/sign-in', '/set-up', '/set-up#a-token']) {
		const response = await page.goto(path);
		// A change of the hash alone loads nothing, and has no response.
		if (response) expect(response.status()).toBe(200);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(
			'This installation holds several organisations'
		);
		const readme = page.getByRole('link', { name: 'The README says how.' });
		await expect(readme).toBeVisible();
		await expect(readme).toHaveAttribute(
			'href',
			'https://github.com/Kntnt/kntnt-ai-visibility#splitting-an-installation'
		);
	}
	await expect(page).toBeAccessible();
});

test('/health still answers', async ({ page }) => {
	const response = await page.goto('/health');

	expect(response?.status()).toBe(200);
	await expect(page.locator('body')).toHaveText('The collection is running.');
});
