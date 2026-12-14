import type { Locator, Page } from '@playwright/test';
import { putBack, trackedBrands } from '#test/browser/tracked-brands.ts';
import { expect, test } from '#test/browser/signed-in.ts';

// Settings' Tracked brands section, over the example organisation, with its
// administrator signed in, and a few answers from Claude, which
// `tracked-brands.ts` describes. Each test starts from its tracked brands.
test.use({ template: 'tracked-brands' });

test.beforeEach(async ({ app }) => putBack(app.database.db));

/** The Tracked brands section. */
function section(page: Page): Locator {
	return page.getByRole('region', { name: 'Tracked brands', exact: true });
}

/** A tracked brand in the section, by its name in the draft. */
function brand(page: Page, name: string): Locator {
	return section(page).getByRole('region', { name, exact: true });
}

/** The name variants a tracked brand shows. */
function nameVariants(brand: Locator): Locator {
	return brand.getByRole('list', { name: 'Name variants' }).getByRole('listitem');
}

/** Opens Settings, once it has hydrated, so that its fields change the draft. */
async function openSettings(page: Page): Promise<void> {
	await page.goto('/settings', { waitUntil: 'networkidle' });
}

test('Tracked brands shows the own brand and the competitors, with their name variants and domains', async ({
	page
}) => {
	await openSettings(page);

	const brands = section(page).getByRole('region');
	await expect(brands.getByRole('heading', { level: 3 })).toHaveText(
		trackedBrands.map((b) => b.name)
	);
	for (const { name, own, nameVariants: variants, domains } of trackedBrands) {
		const shown = brand(page, name);
		await expect(shown).toContainText(own ? 'Own brand' : 'Competitor');
		await expect(shown.getByLabel('Name', { exact: true })).toHaveValue(name);
		// Their order means nothing, so they are held sorted.
		await expect(nameVariants(shown)).toHaveText(variants.toSorted());
		const listed = shown.getByRole('list', { name: 'Domains' }).getByRole('listitem');
		if (domains.length === 0) await expect(shown).toContainText('No domains');
		else {
			await expect(listed).toHaveCount(domains.length);
			for (const [i, d] of domains.entries()) {
				await expect(listed.nth(i)).toContainText(d.name);
				await expect(listed.nth(i)).toContainText(d.pattern);
			}
		}
		// The domains are shown, not edited, here.
		await expect(shown.getByRole('textbox', { name: /domain/i })).toHaveCount(0);
	}

	// The own brand offers no removal, and says why; a competitor can be removed or made the own brand.
	const own = brand(page, 'Example Ltd');
	await expect(own.getByRole('button', { name: 'Make own brand' })).toHaveCount(0);
	const removeOwn = own.getByRole('button', { name: 'Remove Example Ltd' });
	await expect(removeOwn).toHaveAttribute('aria-disabled', 'true');
	await expect(removeOwn).toHaveAccessibleDescription(
		'The own brand cannot be removed. Make another tracked brand the own brand first.'
	);
	await removeOwn.click({ force: true });
	await expect(own).toBeVisible();
	await expect(page.getByRole('region', { name: 'Changes not saved' })).toBeHidden();
	for (const name of ['Sample & Co', 'Demo Partners']) {
		await expect(brand(page, name).getByRole('button', { name: 'Make own brand' })).toBeVisible();
		await expect(brand(page, name).getByRole('button', { name: `Remove ${name}` })).toBeEnabled();
	}

	await expect(page).toBeAccessible();
});
