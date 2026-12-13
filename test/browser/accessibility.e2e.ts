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
