import type { Locator, Page } from '@playwright/test';
import { breakdownCard, percent, type Counted } from '#test/browser/overview.ts';
import { expect, test } from '#test/browser/signed-in.ts';
import { answers, november, putBack, trackedBrands } from '#test/browser/tracked-brands.ts';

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

/** The bar that counts the changes not saved, with Review and save, and Discard. */
function bar(page: Page): Locator {
	return page.getByRole('region', { name: 'Changes not saved' });
}

/** Opens the review of the draft, and gives its dialog. */
async function openReview(page: Page): Promise<Locator> {
	await bar(page).getByRole('button', { name: 'Review and save' }).click();
	return page.getByRole('dialog', { name: 'Review and save' });
}

/** The items of a list in a part of the review, by its heading. */
function listed(review: Locator, part: string): Locator {
	return review.getByRole('region', { name: part, exact: true }).getByRole('listitem');
}

/** Saves what the review shows, and waits until it is saved. */
async function save(review: Locator): Promise<void> {
	await review.getByRole('button', { name: 'Save' }).click();
	await expect(review).toContainText('The changes are saved.');
}

/** The row of a tracked brand in the Overview's brand table, whose first cell is its name, marked if it is the own brand. */
function brandRow(page: Page, name: string): Locator {
	const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	return breakdownCard(page)
		.getByRole('tabpanel')
		.locator('tbody tr')
		.filter({ has: page.getByRole('cell', { name: new RegExp(`^${escaped}( own brand)?$`) }) });
}

/** The answers that mention or cite a tracked brand, of those `tracked-brands.ts` describes. */
function exposing(name: string): Counted {
	const withHit = answers.filter((a) => a.mentions.includes(name) || a.cites.includes(name));
	return { withHit: withHit.length, basis: answers.length };
}

test('a rename keeps the brand’s hits and its figures on the Overview, and works nothing out again', async ({
	page
}) => {
	const overview = `/?from=${november.from}&to=${november.to}&t=brand`;
	await page.goto(overview);
	const before = brandRow(page, 'Sample & Co');
	await expect(before).toContainText(percent(exposing('Sample & Co')));
	const figures = await before.getByRole('cell').allInnerTexts();

	await openSettings(page);
	await brand(page, 'Sample & Co').getByLabel('Name', { exact: true }).fill('Sample Group');
	// The brand goes by its new name in the draft.
	const name = brand(page, 'Sample Group').getByLabel('Name', { exact: true });
	await expect(name).toHaveAccessibleDescription('Changed');
	await expect(bar(page)).toContainText('1 change is not saved');

	const review = await openReview(page);
	await expect(listed(review, 'The change records it makes')).toHaveText([
		'Tracked brand renamed from Sample & Co to Sample Group.'
	]);
	await expect(review.getByRole('region', { name: 'What takes time or costs' })).toHaveCount(0);
	await save(review);
	await expect(review.getByRole('region', { name: /^The hits of/ })).toHaveCount(0);
	await expect(listed(review, 'The change records made')).toHaveText([
		'Tracked brand renamed from Sample & Co to Sample Group.'
	]);

	await page.goto(overview);
	const after = brandRow(page, 'Sample Group');
	await expect(after).toContainText(percent(exposing('Sample & Co')));
	expect((await after.getByRole('cell').allInnerTexts()).slice(1)).toEqual(figures.slice(1));
	await expect(brandRow(page, 'Sample & Co')).toHaveCount(0);
});

test('name variants are added and removed, and saving works the hits out again once, with each brand’s answers before and after', async ({
	page
}) => {
	await openSettings(page);
	const sample = brand(page, 'Sample & Co');
	const sampleVariants = sample.getByRole('textbox', { name: 'Name variants' });
	await sampleVariants.fill('Sample Company');
	await sampleVariants.press('Enter');
	await expect(nameVariants(sample)).toHaveText(['Sample & Co', 'Sample and Co', 'Sample Company']);
	await expect(sampleVariants).toHaveValue('');
	await expect(sampleVariants).toHaveAccessibleDescription(/^Changed/);

	// A name variant removed and added again is no change.
	const example = brand(page, 'Example Ltd');
	const exampleVariants = example.getByRole('textbox', { name: 'Name variants' });
	await example.getByRole('button', { name: 'Remove the name variant Exampel' }).click();
	await expect(nameVariants(example)).toHaveText(['Example Limited', 'Example Ltd']);
	await expect(bar(page)).toContainText('2 changes are not saved');
	await exampleVariants.fill('Exampel');
	await example.getByRole('button', { name: 'Add a name variant to Example Ltd' }).click();
	await expect(exampleVariants).not.toHaveAccessibleDescription(/Changed/);
	await expect(bar(page)).toContainText('1 change is not saved');

	await example.getByRole('button', { name: 'Remove the name variant Example Limited' }).click();
	await expect(bar(page)).toContainText('2 changes are not saved');
	await expect(page).toBeAccessible();

	const review = await openReview(page);
	const records = [
		'Name variant removed from Example Ltd: "Example Limited".',
		'Name variant added to Sample & Co: "Sample Company".'
	];
	await expect(listed(review, 'The change records it makes')).toHaveText(records);
	await expect(listed(review, 'What takes time or costs')).toHaveText([
		`Recalculating the hits in ${answers.length} answers`
	]);
	await save(review);
	await expect(listed(review, 'The change records made')).toHaveText(records);

	// Counted from `answers`: "Sample Company" is now a mention of Sample & Co,
	// and no answer wrote "Example Limited".
	const hits = review.getByRole('region', {
		name: `The hits of ${answers.length} answers, worked out again`
	});
	const rows = hits.getByRole('table').locator('tbody').getByRole('row');
	await expect(rows.getByRole('rowheader')).toHaveText(trackedBrands.map((b) => b.name));
	await expect(rows.nth(0).getByRole('cell')).toHaveText(['1', '1', '0', '0']);
	await expect(rows.nth(1).getByRole('cell')).toHaveText(['2', '3', '1', '1']);
	await expect(rows.nth(2).getByRole('cell')).toHaveText(['1', '1', '0', '0']);
	await expect(page).toBeAccessible();

	await review.getByRole('button', { name: 'Close' }).first().click();
	await expect(nameVariants(sample)).toHaveText(['Sample & Co', 'Sample Company', 'Sample and Co']);
	await expect(nameVariants(example)).toHaveText(['Exampel', 'Example Ltd']);
});

/** The names of the tracked brands the section shows, in order. */
function shownBrands(page: Page): Locator {
	return section(page).getByRole('region').getByRole('heading', { level: 3 });
}

test('an administrator adds, renames and removes competitors, and the review and the change records say so', async ({
	page
}) => {
	await openSettings(page);
	const newCompetitor = section(page).getByRole('textbox', { name: 'New competitor' });
	await newCompetitor.fill('Trial Partners');
	await newCompetitor.press('Enter');
	await expect(newCompetitor).toHaveValue('');
	// A new competitor goes last, with its name as its name variant.
	await expect(shownBrands(page)).toHaveText([
		...trackedBrands.map((b) => b.name),
		'Trial Partners'
	]);
	const trial = brand(page, 'Trial Partners');
	await expect(trial).toContainText('New');
	await expect(trial).toContainText('Competitor');
	await expect(nameVariants(trial)).toHaveText(['Trial Partners']);
	// Its fields are part of adding it, which is one change.
	const trialVariants = trial.getByRole('textbox', { name: 'Name variants' });
	await trialVariants.fill('Trial & Partners');
	await trialVariants.press('Enter');
	await expect(nameVariants(trial)).toHaveText(['Trial Partners', 'Trial & Partners']);
	await expect(bar(page)).toContainText('1 change is not saved');

	// A new competitor removed leaves the draft.
	await newCompetitor.fill('Passing Fad');
	await section(page).getByRole('button', { name: 'Add competitor' }).click();
	await expect(bar(page)).toContainText('2 changes are not saved');
	await brand(page, 'Passing Fad').getByRole('button', { name: 'Remove Passing Fad' }).click();
	await expect(brand(page, 'Passing Fad')).toHaveCount(0);
	await expect(newCompetitor).toBeFocused();
	await expect(bar(page)).toContainText('1 change is not saved');

	await brand(page, 'Sample & Co').getByLabel('Name', { exact: true }).fill('Sample Group');

	// A competitor removed shows until the draft is saved, and can be kept.
	const demo = brand(page, 'Demo Partners');
	await demo.getByRole('button', { name: 'Remove Demo Partners' }).click();
	await expect(demo).toContainText('Removed when saved');
	await expect(demo.getByRole('textbox')).toHaveCount(0);
	const undo = demo.getByRole('button', { name: 'Undo removing Demo Partners' });
	await expect(undo).toBeFocused();
	await expect(bar(page)).toContainText('3 changes are not saved');
	await expect(page).toBeAccessible();
	await undo.click();
	await expect(demo.getByLabel('Name', { exact: true })).toHaveValue('Demo Partners');
	await expect(demo.getByRole('button', { name: 'Remove Demo Partners' })).toBeFocused();
	await expect(bar(page)).toContainText('2 changes are not saved');
	await demo.getByRole('button', { name: 'Remove Demo Partners' }).click();

	const review = await openReview(page);
	const records = [
		'Tracked brand renamed from Sample & Co to Sample Group.',
		'Tracked brand added: Trial Partners, with the name variants "Trial & Partners" and "Trial Partners".',
		'Tracked brand removed: Demo Partners.'
	];
	await expect(listed(review, 'The change records it makes')).toHaveText(records);
	await expect(listed(review, 'What takes time or costs')).toHaveText([
		`Recalculating the hits in ${answers.length} answers`
	]);
	await expect(page).toBeAccessible();
	await save(review);
	await expect(listed(review, 'The change records made')).toHaveText(records);
	await review.getByRole('button', { name: 'Close' }).first().click();

	await expect(shownBrands(page)).toHaveText(['Example Ltd', 'Sample Group', 'Trial Partners']);
	await expect(brand(page, 'Trial Partners')).not.toContainText('New');
	await page.reload();
	await expect(shownBrands(page)).toHaveText(['Example Ltd', 'Sample Group', 'Trial Partners']);

	// Status lists them, newest first, of those made at once the last first, with who made them.
	await page.goto('/status');
	const rows = page
		.getByRole('region', { name: 'Change records', exact: true })
		.locator('tbody')
		.getByRole('row');
	for (const [i, record] of records.toReversed().entries()) {
		await expect(rows.nth(i)).toContainText(record);
		await expect(rows.nth(i)).toContainText('Ada Lovelace');
	}
});

test('Make own brand swaps a competitor and the own brand, with one change record and nothing worked out again', async ({
	page
}) => {
	await openSettings(page);
	const sample = brand(page, 'Sample & Co');
	const example = brand(page, 'Example Ltd');
	await sample.getByRole('button', { name: 'Make own brand' }).click();
	await expect(sample.getByRole('heading', { name: 'Sample & Co' })).toBeFocused();
	await expect(sample).toContainText('Own brand');
	await expect(sample.getByRole('button', { name: 'Make own brand' })).toHaveCount(0);
	await expect(sample.getByRole('button', { name: 'Remove Sample & Co' })).toHaveAttribute(
		'aria-disabled',
		'true'
	);
	await expect(example).toContainText('Competitor');
	await expect(example.getByRole('button', { name: 'Remove Example Ltd' })).not.toHaveAttribute(
		'aria-disabled'
	);
	await expect(bar(page)).toContainText('1 change is not saved');
	await expect(page).toBeAccessible();

	// Made the own brand again, the own brand held is no change.
	await example.getByRole('button', { name: 'Make own brand' }).click();
	await expect(example).toContainText('Own brand');
	await expect(sample).toContainText('Competitor');
	await expect(bar(page)).toBeHidden();

	await sample.getByRole('button', { name: 'Make own brand' }).click();
	const review = await openReview(page);
	const records = [
		'Own brand swapped from Example Ltd to Sample & Co, which was a competitor. Example Ltd is now a competitor.'
	];
	await expect(listed(review, 'The change records it makes')).toHaveText(records);
	await expect(review.getByRole('region', { name: 'What takes time or costs' })).toHaveCount(0);
	await save(review);
	await expect(listed(review, 'The change records made')).toHaveText(records);
	await expect(review.getByRole('region', { name: /^The hits of/ })).toHaveCount(0);

	await page.reload();
	await expect(brand(page, 'Sample & Co')).toContainText('Own brand');
	await expect(brand(page, 'Example Ltd')).toContainText('Competitor');
	// The Overview's brand table marks the own brand, with its hits.
	await page.goto(`/?from=${november.from}&to=${november.to}&t=brand`);
	const own = brandRow(page, 'Sample & Co');
	await expect(own.getByRole('cell').first()).toHaveText(/^Sample & Co\s*own brand$/);
	await expect(own).toContainText(percent(exposing('Sample & Co')));
});
