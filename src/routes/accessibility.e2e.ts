import type { Page } from '@playwright/test';
import { expect, test } from '#test/browser/test.ts';
import { administrator } from '#test/browser/templates.ts';

// The example organisation, set up with one administrator.
test.use({ template: 'administrator' });

test('every page has a region that announces its toasts', async ({ page }) => {
	await page.goto('/sign-in');

	const notifications = page.getByRole('region', { name: /^Notifications/ });
	await expect(notifications).toHaveAttribute('aria-live', 'polite');
});

test('with reduced motion, a menu opens without moving', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	// Once the page has hydrated, which it has when the browser has loaded all it needs.
	await page.goto('/sign-in', { waitUntil: 'networkidle' });

	await page.getByRole('button', { name: 'Theme: Auto' }).click();

	const menu = page.getByRole('menu', { name: 'Theme' });
	await expect(menu).toBeVisible();
	const seconds = (duration: string) => Math.max(...duration.split(',').map(parseFloat));
	expect(seconds(await menu.evaluate((e) => getComputedStyle(e).animationDuration))).toBeLessThan(
		0.001
	);
	expect(seconds(await menu.evaluate((e) => getComputedStyle(e).transitionDuration))).toBeLessThan(
		0.001
	);
});

/**
 * Each element that the Tab key reaches on the page, in turn, with whether
 * it then shows a focus ring: an outline at least 2 pixels wide, or a ring
 * drawn as a shadow.
 */
async function focusRings(page: Page): Promise<{ element: string; ring: boolean }[]> {
	const reached: { element: string; ring: boolean }[] = [];
	for (let step = 0; step < 20; step++) {
		await page.keyboard.press('Tab');
		const focused = await page.evaluate(() => {
			const element = document.activeElement;
			if (!element || element === document.body) return undefined;
			const style = getComputedStyle(element);
			const outline = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2;
			return {
				element: [
					element.tagName.toLowerCase(),
					element.id,
					element.getAttribute('aria-label'),
					element.textContent?.trim()
				]
					.filter(Boolean)
					.join(' '),
				ring: outline || style.boxShadow !== 'none'
			};
		});
		if (!focused || reached.some(({ element }) => element === focused.element)) break;
		reached.push(focused);
	}
	return reached;
}

test('every control that the keyboard reaches shows a focus ring', async ({ page }) => {
	await page.goto('/sign-in', { waitUntil: 'networkidle' });
	const onSignIn = await focusRings(page);
	await page.getByLabel('Email').fill(administrator.email);
	await page.getByLabel('Password').fill(administrator.password);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Overview');
	await page.waitForLoadState('networkidle');
	const onOverview = await focusRings(page);

	expect(onSignIn.length).toBeGreaterThanOrEqual(4);
	expect(onOverview.length).toBeGreaterThanOrEqual(4);
	expect([...onSignIn, ...onOverview].filter(({ ring }) => !ring)).toEqual([]);
});
