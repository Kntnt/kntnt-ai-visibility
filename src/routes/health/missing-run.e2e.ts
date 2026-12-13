import { expect, test } from '#test/browser/test.ts';

// The example organisation, imported long ago, with no runs since.
test.use({ template: 'example' });

test('reports a scheduled run missing', async ({ page }) => {
	const response = await page.goto('/health');
	expect(response?.status()).toBe(503);
	await expect(page.locator('body')).toHaveText(
		'The day’s scheduled run is missing for 1 organisation.'
	);
});
