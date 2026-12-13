import { expect, test } from './test.ts';

test('the accessibility check fails on a page with a known violation', async ({ page }) => {
	// An image with no text alternative, on a page that is otherwise in order.
	await page.setContent(`<!doctype html>
		<html lang="en">
			<head><title>A page</title></head>
			<body><main><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></main></body>
		</html>`);
	await expect(expect(page).toBeAccessible()).rejects.toThrow(/image-alt/);
});

for (const theme of ['light', 'dark'] as const) {
	test(`the accessibility check fails on a page with a violation in the ${theme} theme alone`, async ({
		page
	}) => {
		// Dark grey text on a background of a darker grey, in one theme only.
		await page.setContent(`<!doctype html>
			<html lang="en" data-theme="auto">
				<head>
					<title>A page</title>
					<style>[data-theme='${theme}'] body { background: #222; color: #444; }</style>
				</head>
				<body><main><p>Hard to read</p></main></body>
			</html>`);

		await expect(expect(page).toBeAccessible()).rejects.toThrow(
			new RegExp(`in the ${theme} theme:\\n- color-contrast`)
		);
		await expect(page.locator('html')).toHaveAttribute('data-theme', 'auto');
	});
}
