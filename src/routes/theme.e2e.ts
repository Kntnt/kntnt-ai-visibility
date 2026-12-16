import type { Page } from '@playwright/test';
import { expect, test } from '#test/browser/test.ts';
import { administrator } from '#test/browser/templates.ts';

// The example organisation, set up with one administrator.
test.use({ template: 'administrator' });

/** The background of the page in each theme, as the spec's colours give it. */
const background = { light: 'rgb(255, 255, 255)', dark: 'rgb(34, 34, 38)' };

test('the theme button on sign-in switches to Dark, and the choice holds on the next visit', async ({
	page,
	context
}) => {
	// Once the page has hydrated, which it has when the browser has loaded all it needs.
	await page.goto('/sign-in', { waitUntil: 'networkidle' });
	await expect(page.locator('body')).toHaveCSS('background-color', background.light);

	await page.getByRole('button', { name: 'Theme: Auto' }).click();
	await page.getByRole('menuitemradio', { name: 'Dark' }).click();

	await expect(page.locator('body')).toHaveCSS('background-color', background.dark);
	await expect(page.getByRole('button', { name: 'Theme: Dark' })).toBeVisible();
	// Sent to the tool alone, over HTTP too where the tool is served so.
	expect((await context.cookies()).find(({ name }) => name === 'kav-theme')).toMatchObject({
		value: 'dark',
		sameSite: 'Lax',
		secure: false
	});

	const next = await context.newPage();
	await next.goto('/sign-in');
	await expect(next.locator('body')).toHaveCSS('background-color', background.dark);
	await expect(next.getByRole('button', { name: 'Theme: Dark' })).toBeVisible();
});

test('the theme button in the header of the tool switches the theme, which holds on the next page', async ({
	page
}) => {
	await page.goto('/sign-in');
	await page.getByLabel('Email').fill(administrator.email);
	await page.getByLabel('Password').fill(administrator.password);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Overview');
	// Once the Overview has hydrated, should signing in have loaded it whole.
	await page.waitForLoadState('networkidle');

	const button = page.getByRole('banner').getByRole('button', { name: 'Theme: Auto' });
	await button.click();
	const menu = page.getByRole('menu', { name: 'Theme' });
	await expect(menu.getByRole('menuitemradio', { name: 'Auto' })).toHaveAttribute(
		'aria-checked',
		'true'
	);
	await expect(menu.getByRole('menuitemradio', { name: 'Auto' })).toContainText(
		'follows the system'
	);
	await expect(menu).toContainText('Remembered in this browser.');
	await expect(page).toBeAccessible();
	await menu.getByRole('menuitemradio', { name: 'Dark' }).click();

	await expect(page.locator('body')).toHaveCSS('background-color', background.dark);
	await page.getByRole('link', { name: 'Overview' }).click();
	await expect(page.getByRole('banner').getByRole('button', { name: 'Theme: Dark' })).toBeVisible();
	await page.reload();
	await expect(page.locator('body')).toHaveCSS('background-color', background.dark);
});

test('the icon of the theme button shows the choice: a sun, a moon or a screen', async ({
	page
}) => {
	// Once the page has hydrated, which it has when the browser has loaded all it needs.
	await page.goto('/sign-in', { waitUntil: 'networkidle' });

	for (const [theme, icon] of [
		['Light', 'sun'],
		['Dark', 'moon'],
		['Auto', 'monitor']
	]) {
		await page.getByRole('button', { name: /^Theme: / }).click();
		await page.getByRole('menuitemradio', { name: theme }).click();

		const button = page.getByRole('button', { name: `Theme: ${theme}` });
		await expect(button.locator(`svg.lucide-${icon}`)).toBeVisible();
	}
});

test('the tooltip of the theme button shows on keyboard focus, as on hover', async ({ page }) => {
	// Once the page has hydrated, which it has when the browser has loaded all it needs.
	await page.goto('/sign-in', { waitUntil: 'networkidle' });
	const button = page.getByRole('button', { name: 'Theme: Auto' });

	await page.keyboard.press('Tab');
	await expect(button).toBeFocused();
	await expect(page.getByRole('tooltip')).toHaveText('Theme: Auto');
	await expect(page).toBeAccessible();

	await page.keyboard.press('Tab');
	await expect(page.getByRole('tooltip')).toBeHidden();

	await button.hover();
	await expect(page.getByRole('tooltip')).toHaveText('Theme: Auto');
});

test.describe('in Swedish', () => {
	test.use({ locale: 'sv-SE' });

	test('the theme button and its menu are in Swedish', async ({ page }) => {
		// Once the page has hydrated, which it has when the browser has loaded all it needs.
		await page.goto('/sign-in', { waitUntil: 'networkidle' });

		await page.getByRole('button', { name: 'Tema: Auto' }).click();

		const menu = page.getByRole('menu', { name: 'Tema' });
		await expect(menu.getByRole('menuitemradio')).toHaveText([
			'Ljust',
			'Mörkt',
			'Auto följer systemet'
		]);
		await expect(menu).toContainText('Sparas i den här webbläsaren.');
		await expect(page).toBeAccessible();
		await menu.getByRole('menuitemradio', { name: 'Mörkt' }).click();
		await expect(page.getByRole('button', { name: 'Tema: Mörkt' })).toBeVisible();
	});
});

test('the choice is kept in the cookie kav-theme for a year', async ({ page, context }) => {
	// Once the page has hydrated, which it has when the browser has loaded all it needs.
	await page.goto('/sign-in', { waitUntil: 'networkidle' });

	await page.getByRole('button', { name: 'Theme: Auto' }).click();
	await page.getByRole('menuitemradio', { name: 'Light' }).click();

	await expect(page.getByRole('button', { name: 'Theme: Light' })).toBeVisible();
	const cookie = (await context.cookies()).find(({ name }) => name === 'kav-theme');
	expect(cookie?.value).toBe('light');
	const year = 365 * 24 * 60 * 60;
	expect(cookie?.expires).toBeGreaterThan(Date.now() / 1000 + year - 60);
	expect(cookie?.expires).toBeLessThan(Date.now() / 1000 + year + 60);
});

test.describe('without JavaScript', () => {
	test.use({ javaScriptEnabled: false });

	test('the first response from the server is drawn in the theme the cookie chooses', async ({
		page,
		context,
		app
	}) => {
		for (const [theme, colour] of Object.entries(background)) {
			await context.addCookies([{ name: 'kav-theme', value: theme, url: app.url }]);
			for (const colorScheme of ['light', 'dark'] as const) {
				await page.emulateMedia({ colorScheme });
				await page.goto('/sign-in');
				await expect(page.locator('body')).toHaveCSS('background-color', colour);
			}
		}
	});

	test('Auto, the default, follows the system', async ({ page, context, app }) => {
		for (const cookies of [[], [{ name: 'kav-theme', value: 'auto', url: app.url }]]) {
			await context.clearCookies();
			await context.addCookies(cookies);
			for (const colorScheme of ['light', 'dark'] as const) {
				await page.emulateMedia({ colorScheme });
				await page.goto('/sign-in');
				await expect(page.locator('body')).toHaveCSS('background-color', background[colorScheme]);
			}
		}
	});
});

/**
 * The spec's colours, in the theme variables that they are given in, light
 * and dark: those of the table of the look, where it gives the dark theme's
 * surfaces and lines alone, and those of the charts.
 */
const colours: { variable: string; light?: string; dark: string }[] = [
	{ variable: 'background', light: '#ffffff', dark: '#222226' },
	{ variable: 'card', dark: '#2a2a2f' },
	{ variable: 'popover', dark: '#2a2a2f' },
	{ variable: 'accent', dark: '#323238' },
	{ variable: 'muted', dark: '#323238' },
	{ variable: 'border', dark: '#3b3b42' },
	{ variable: 'input', dark: '#4d4d55' },
	{ variable: 'foreground', light: '#0a0a0b', dark: '#f4f4f5' },
	{ variable: 'secondary-foreground', light: '#52525b', dark: '#b8b8c0' },
	{ variable: 'muted-foreground', light: '#71717a', dark: '#a1a1ab' },
	{ variable: 'ring', light: '#257de0', dark: '#338ced' },
	{ variable: 'up', light: '#1b64be', dark: '#6aabf1' },
	{ variable: 'down', light: '#c2410c', dark: '#fb923c' },
	{ variable: 'chart-1', light: '#257de0', dark: '#338ced' },
	{ variable: 'chart-2', light: '#b57c00', dark: '#d28e05' },
	{ variable: 'chart-3', light: '#e74d8c', dark: '#e35590' },
	{ variable: 'chart-4', light: '#ec4647', dark: '#eb6263' },
	{ variable: 'chart-5', light: '#ea570c', dark: '#e76624' },
	{ variable: 'chart-6', light: '#008a17', dark: '#0aac23' },
	{ variable: 'chart-7', light: '#6a4ce2', dark: '#9887ef' },
	{ variable: 'chart-8', light: '#00997b', dark: '#00a888' }
];

/** A colour such as `#257de0` as the browser computes it, `rgb(37, 125, 224)`. */
function rgb(hex: string): string {
	const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
	return `rgb(${r}, ${g}, ${b})`;
}

/** The colour that each theme variable gives on the page, as the browser computes it. */
function variables(page: Page, names: string[]): Promise<Record<string, string>> {
	return page.evaluate((names) => {
		const probe = document.body.appendChild(document.createElement('div'));
		const found = Object.fromEntries(
			names.map((name) => {
				probe.style.color = `var(--${name})`;
				return [name, getComputedStyle(probe).color];
			})
		);
		probe.remove();
		return found;
	}, names);
}

for (const theme of ['light', 'dark'] as const) {
	test(`the ${theme} theme uses the spec's colours`, async ({ page, context, app }) => {
		await context.addCookies([{ name: 'kav-theme', value: theme, url: app.url }]);
		await page.goto('/sign-in');

		const given = colours.filter((colour) => colour[theme] !== undefined);
		const found = await variables(
			page,
			given.map(({ variable }) => variable)
		);

		expect(found).toEqual(
			Object.fromEntries(given.map((colour) => [colour.variable, rgb(colour[theme]!)]))
		);
	});
}
