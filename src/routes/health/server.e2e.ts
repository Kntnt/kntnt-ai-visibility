import { expect, test } from '#test/browser/test.ts';

test('reports the database reachable', async ({ page }) => {
	const response = await page.goto('/health');
	expect(response?.status()).toBe(200);
	await expect(page.locator('body')).toHaveText('The collection is running.');
});
