import { expect, test } from '#test/browser/test.ts';
import { signInTheAdministrator } from '#test/browser/users.ts';

// The example organisation, set up with one administrator.
test.use({ template: 'administrator' });

test("the tab shows the tool's own icon, as SVG, as ICO and for a phone's home screen, rather than Svelte's", async ({
	page,
	request
}) => {
	await page.goto('/sign-in');

	const svg = await page
		.locator('head link[rel="icon"][type="image/svg+xml"]')
		.getAttribute('href');
	// The build puts a file this small in the page, as a data: address.
	const comma = svg!.indexOf(',');
	const [head, data] = [svg!.slice(0, comma), svg!.slice(comma + 1)];
	const drawn = !svg!.startsWith('data:')
		? await (await request.get(svg!)).text()
		: head.endsWith(';base64')
			? Buffer.from(data, 'base64').toString()
			: decodeURIComponent(data);
	expect(drawn).toContain('<title>Konzilo AI Visibility</title>');
	expect(drawn).not.toMatch(/svelte/i);

	const ico = await page.locator('head link[rel="icon"][sizes="32x32"]').getAttribute('href');
	const icon = await request.get(ico!);
	expect(icon.ok()).toBe(true);
	// An ICO file begins with a reserved 0 and its type, 1.
	expect([...(await icon.body()).subarray(0, 4)]).toEqual([0, 0, 1, 0]);

	const touch = await page.locator('head link[rel="apple-touch-icon"]').getAttribute('href');
	const home = await request.get(touch!);
	expect(home.ok()).toBe(true);
	expect(home.headers()['content-type']).toContain('image/png');
});

test("the logo stands beside the product's name, on the sign-in page and in the tool's header", async ({
	page
}) => {
	await page.goto('/sign-in');
	await expect(page.locator('main [data-logo]')).toBeVisible();

	await signInTheAdministrator(page);
	await expect(page.getByRole('banner').locator('[data-logo]')).toBeVisible();
});
