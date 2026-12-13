import { expect, test } from '#test/browser/test.ts';

test('has expected h1', async ({ page }) => {
	await page.goto('/');
	await expect(page.locator('h1')).toBeVisible();
});

test('draws a shadcn-svelte button in the theme', async ({ page }) => {
	await page.goto('/');
	const button = page.locator('[data-slot="button"]');
	await expect(button).toBeVisible();
	await expect(button).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
});

test('is accessible', async ({ page }) => {
	await page.goto('/');
	await expect(page).toBeAccessible();
});
