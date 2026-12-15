import type { Locator, Page } from '@playwright/test';
import { showSection } from '#test/browser/settings.ts';
import { expect, test } from '#test/browser/signed-in.ts';
import { answers, putBack } from '#test/browser/settings-domains.ts';

// The domains of the tracked brands in Settings' Tracked brands section, over
// the example organisation, with its administrator signed in, and a few
// answers from Claude whose source references point to the domains, which
// `settings-domains.ts` describes. Each test starts from its tracked brands.
test.use({ template: 'settings-domains' });

test.beforeEach(async ({ app }) => putBack(app.database.db));

/** The patterns that the simple mode makes for example.com, as an administrator would write them. */
const patterns = {
	subdomains: '^https?://([a-z0-9-]+\\.)*example\\.com(:[0-9]+)?([/?#]|$)',
	domainOnly: '^https?://(www\\.)?example\\.com(:[0-9]+)?([/?#]|$)',
	accounting: '^https?://(www\\.)?example\\.com(:[0-9]+)?/accounting([/?#]|$)'
};

/**
 * Opens Settings at its Tracked brands section, by its heading in the page's
 * language, once it has hydrated, so that its fields change the draft.
 */
async function openSettings(page: Page, trackedBrands = 'Tracked brands'): Promise<void> {
	await page.goto('/settings', { waitUntil: 'networkidle' });
	await showSection(page, trackedBrands);
}

/** A tracked brand in the Tracked brands section, by its name. */
function brand(page: Page, name: string): Locator {
	return page
		.getByRole('region', { name: 'Tracked brands', exact: true })
		.getByRole('region', { name, exact: true });
}

/** A domain of a tracked brand, by its name. */
function domain(brand: Locator, name: string): Locator {
	return brand.getByRole('group', { name, exact: true });
}

/** The domains a tracked brand shows, by their names. */
function domains(brand: Locator): Locator {
	return brand.getByRole('list', { name: 'Domains' }).getByRole('listitem');
}

/** The simple mode's choice of which links count. */
function choice(domain: Locator): Locator {
	return domain.getByRole('combobox', { name: 'Which links count' });
}

/** The switch between the simple mode and Advanced. */
function advanced(domain: Locator): Locator {
	return domain.getByRole('switch', { name: 'Advanced' });
}

/** The pattern, as Advanced shows it. */
function pattern(domain: Locator): Locator {
	return domain.getByRole('textbox', { name: 'Pattern', exact: true });
}

/** The box that tests a web address. */
function testBox(domain: Locator): Locator {
	return domain.getByRole('textbox', { name: 'Test a web address' });
}

/** The bar that counts the changes not saved. */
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

test('each domain shows its pattern in the simple mode, or as Custom pattern, and under Advanced as the regular expression', async ({
	page
}) => {
	await openSettings(page);
	const example = brand(page, 'Example Ltd');
	await expect(domains(example)).toHaveText([/^example\.com/, /^example\.org/]);
	await expect(domains(brand(page, 'Sample & Co'))).toHaveText([/^sample\.example/]);
	await expect(brand(page, 'Demo Partners')).toContainText('No domains');

	const com = domain(example, 'example.com');
	await expect(choice(com)).toHaveValue('subdomains');
	await expect(choice(com).locator('option:checked')).toHaveText(
		'The whole domain and its subdomains'
	);
	// The example's pattern for example.org is no choice of the simple mode's.
	const org = domain(example, 'example.org');
	await expect(choice(org).locator('option:checked')).toHaveText('Custom pattern');
	await expect(choice(org)).toHaveAccessibleDescription(
		'A regular expression that the simple mode cannot show. Advanced shows it.'
	);
	await expect(pattern(org)).toHaveCount(0);

	await advanced(org).click();
	await expect(advanced(org)).toBeChecked();
	await expect(pattern(org)).toHaveValue('^https?://(www\\.)?example\\.org/accounting/');
	await expect(choice(org)).toHaveCount(0);
	await expect(bar(page)).toBeHidden();
	await expect(page).toBeAccessible();
});

test('the simple mode changes the pattern, the test box says what counts, and saving works the hits out again once', async ({
	page
}) => {
	await openSettings(page);
	const example = brand(page, 'Example Ltd');
	const com = domain(example, 'example.com');

	// The test box counts as the analysis does.
	await testBox(com).fill('https://shop.example.com/offer');
	await expect(com).toContainText(
		'https://shop.example.com/offer counts as a citation of Example Ltd'
	);
	await choice(com).selectOption({ label: 'The domain only, with or without www' });
	await expect(com).toContainText(
		'https://shop.example.com/offer does not count as a citation of Example Ltd'
	);
	// A web address with no scheme is tested with https:// before it, as one in an answer is.
	await testBox(com).fill('www.example.com/offer');
	await expect(testBox(com)).toHaveAccessibleDescription(
		'https://www.example.com/offer counts as a citation of Example Ltd'
	);
	await expect(choice(com)).toHaveAccessibleDescription(/^Changed/);
	await expect(bar(page)).toContainText('1 change is not saved');

	// Only under a path, with a field for it.
	await choice(com).selectOption({ label: 'Only under a path' });
	const path = com.getByRole('textbox', { name: 'Path' });
	await path.fill('accounting');
	await expect(path).toHaveValue('/accounting');
	await expect(com).toContainText(
		'https://www.example.com/offer does not count as a citation of Example Ltd'
	);
	await testBox(com).fill('https://www.example.com/accounting/tax');
	await expect(com).toContainText(
		'https://www.example.com/accounting/tax counts as a citation of Example Ltd'
	);
	await advanced(com).click();
	await expect(pattern(com)).toHaveValue(patterns.accounting);
	// The test box is there under Advanced too.
	await expect(com).toContainText(
		'https://www.example.com/accounting/tax counts as a citation of Example Ltd'
	);
	await advanced(com).click();

	// Back to the domain only, with or without www, which the save keeps.
	await choice(com).selectOption({ label: 'The domain only, with or without www' });
	await expect(bar(page)).toContainText('1 change is not saved');
	await expect(page).toBeAccessible();

	const review = await openReview(page);
	const records = [
		`Pattern for example.com changed from ${patterns.subdomains} to ${patterns.domainOnly}`
	];
	await expect(listed(review, 'The change records it makes')).toHaveText(records);
	await expect(listed(review, 'What takes time or costs')).toHaveText([
		`Recalculating the hits in ${answers.length} answers`
	]);
	await review.getByRole('button', { name: 'Save' }).click();
	await expect(review).toContainText('The changes are saved.');
	await expect(listed(review, 'The change records made')).toHaveText(records);

	// Counted from `answers`: shop.example.com no longer counts for Example Ltd.
	const hits = review.getByRole('region', {
		name: `The hits of ${answers.length} answers, worked out again`
	});
	const rows = hits.getByRole('table').locator('tbody').getByRole('row');
	await expect(rows.getByRole('rowheader')).toHaveText([
		'Example Ltd',
		'Sample & Co',
		'Demo Partners'
	]);
	await expect(rows.nth(0).getByRole('cell')).toHaveText(['1', '1', '3', '2']);
	await expect(rows.nth(1).getByRole('cell')).toHaveText(['1', '1', '1', '1']);
	await expect(rows.nth(2).getByRole('cell')).toHaveText(['1', '1', '0', '0']);
	await expect(page).toBeAccessible();
	await review.getByRole('button', { name: 'Close' }).first().click();

	await page.reload();
	await expect(
		choice(domain(brand(page, 'Example Ltd'), 'example.com')).locator('option:checked')
	).toHaveText('The domain only, with or without www');
});

test('domains are added and removed, a new competitor’s with it, and the review and the hits say so', async ({
	page
}) => {
	await openSettings(page);
	const demo = brand(page, 'Demo Partners');
	const newDomain = demo.getByRole('textbox', { name: 'New domain' });
	await newDomain.fill('Demo.Example');
	await newDomain.press('Enter');
	await expect(newDomain).toHaveValue('');
	// It is held in lower case, with the whole domain and its subdomains at first.
	const added = domain(demo, 'demo.example');
	await expect(added).toContainText('New');
	await expect(choice(added)).toHaveValue('subdomains');
	await testBox(added).fill('https://demo.example/advice');
	await expect(added).toContainText(
		'https://demo.example/advice counts as a citation of Demo Partners'
	);
	await expect(bar(page)).toContainText('1 change is not saved');

	// A new domain removed leaves the draft.
	await newDomain.fill('passing.example');
	await demo.getByRole('button', { name: 'Add a domain to Demo Partners' }).click();
	await expect(bar(page)).toContainText('2 changes are not saved');
	await domain(demo, 'passing.example')
		.getByRole('button', { name: 'Remove the domain passing.example' })
		.click();
	await expect(domain(demo, 'passing.example')).toHaveCount(0);
	await expect(newDomain).toBeFocused();
	await expect(bar(page)).toContainText('1 change is not saved');

	// A domain held, removed, shows until the draft is saved, and can be kept.
	const sample = domain(brand(page, 'Sample & Co'), 'sample.example');
	await sample.getByRole('button', { name: 'Remove the domain sample.example' }).click();
	await expect(sample).toContainText('Removed when saved');
	await expect(choice(sample)).toHaveCount(0);
	const undo = sample.getByRole('button', { name: 'Undo removing the domain sample.example' });
	await expect(undo).toBeFocused();
	await expect(bar(page)).toContainText('2 changes are not saved');
	await expect(page).toBeAccessible();
	await undo.click();
	await expect(choice(sample)).toHaveValue('subdomains');
	await expect(
		sample.getByRole('button', { name: 'Remove the domain sample.example' })
	).toBeFocused();
	await sample.getByRole('button', { name: 'Remove the domain sample.example' }).click();

	// A new competitor's domains are part of adding it.
	const newCompetitor = page
		.getByRole('region', { name: 'Tracked brands', exact: true })
		.getByRole('textbox', { name: 'New competitor' });
	await newCompetitor.fill('Trial Partners');
	await newCompetitor.press('Enter');
	const trial = brand(page, 'Trial Partners');
	await trial.getByRole('textbox', { name: 'New domain' }).fill('trial.example');
	await trial.getByRole('textbox', { name: 'New domain' }).press('Enter');
	await choice(domain(trial, 'trial.example')).selectOption({
		label: 'The domain only, with or without www'
	});
	await expect(bar(page)).toContainText('4 changes are not saved');

	const review = await openReview(page);
	const records = [
		'Domain added to Demo Partners: demo.example, with the pattern ^https?://([a-z0-9-]+\\.)*demo\\.example(:[0-9]+)?([/?#]|$)',
		'Domain removed from Sample & Co: sample.example.',
		'Tracked brand added: Trial Partners, with the name variants "Trial Partners".',
		'Domain added to Trial Partners: trial.example, with the pattern ^https?://(www\\.)?trial\\.example(:[0-9]+)?([/?#]|$)'
	];
	await expect(listed(review, 'The change records it makes')).toHaveText(records);
	await review.getByRole('button', { name: 'Save' }).click();
	await expect(review).toContainText('The changes are saved.');

	// Counted from `answers`: demo.example is now Demo Partners', and sample.example no one's.
	const rows = review
		.getByRole('region', { name: `The hits of ${answers.length} answers, worked out again` })
		.getByRole('table')
		.locator('tbody')
		.getByRole('row');
	await expect(rows.getByRole('rowheader')).toHaveText([
		'Example Ltd',
		'Sample & Co',
		'Demo Partners',
		'Trial Partners'
	]);
	await expect(rows.nth(1).getByRole('cell')).toHaveText(['1', '1', '1', '0']);
	await expect(rows.nth(2).getByRole('cell')).toHaveText(['1', '1', '0', '1']);
	await expect(rows.nth(3).getByRole('cell')).toHaveText(['–', '0', '–', '0']);
	await review.getByRole('button', { name: 'Close' }).first().click();

	await page.reload();
	await expect(domains(brand(page, 'Demo Partners'))).toHaveText([/^demo\.example/]);
	await expect(brand(page, 'Sample & Co')).toContainText('No domains');
	await expect(
		choice(domain(brand(page, 'Trial Partners'), 'trial.example')).locator('option:checked')
	).toHaveText('The domain only, with or without www');
});

test('a pattern written under Advanced that the simple mode cannot show is Custom pattern, and one that does not compile says why', async ({
	page
}) => {
	await openSettings(page);
	const com = domain(brand(page, 'Example Ltd'), 'example.com');
	await advanced(com).click();
	await expect(pattern(com)).toHaveValue(patterns.subdomains);
	await pattern(com).fill('^https://example\\.com/(offer|deal)s?/');
	await testBox(com).fill('https://example.com/deals/');
	await expect(com).toContainText('https://example.com/deals/ counts as a citation of Example Ltd');
	await expect(pattern(com)).toHaveAccessibleDescription(/^Changed/);

	await advanced(com).click();
	await expect(choice(com).locator('option:checked')).toHaveText('Custom pattern');
	await expect(com).toContainText('https://example.com/deals/ counts as a citation of Example Ltd');
	// A choice replaces it, and Custom pattern brings back the pattern held, which is no change.
	await choice(com).selectOption({ label: 'The domain only, with or without www' });
	await expect(bar(page)).toContainText('1 change is not saved');
	await choice(com).selectOption({ label: 'The whole domain and its subdomains' });
	await expect(bar(page)).toBeHidden();

	const org = domain(brand(page, 'Example Ltd'), 'example.org');
	await choice(org).selectOption({ label: 'The whole domain and its subdomains' });
	await expect(bar(page)).toContainText('1 change is not saved');
	await choice(org).selectOption({ label: 'Custom pattern' });
	await expect(bar(page)).toBeHidden();

	await advanced(com).click();
	await pattern(com).fill('^https://(example\\.com');
	await expect(pattern(com)).toHaveAccessibleDescription(
		/^Changed .* The pattern does not compile: .*\.$/
	);
	await expect(com).toContainText('Put the pattern right to test a web address.');
	await expect(page).toBeAccessible();

	const review = await openReview(page);
	await expect(review).toContainText(
		'A field breaks a rule, as it shows. Put it right, then save.'
	);
	await expect(review.getByRole('button', { name: 'Save' })).toBeDisabled();
});

test('a new domain must be a domain alone, and not one the brand has', async ({ page }) => {
	await openSettings(page);
	const example = brand(page, 'Example Ltd');
	const newDomain = example.getByRole('textbox', { name: 'New domain' });
	const add = example.getByRole('button', { name: 'Add a domain to Example Ltd' });

	await add.click();
	await expect(newDomain).toHaveAccessibleDescription(/Must not be empty\.$/);
	await newDomain.fill('https://example.net/page');
	await add.click();
	await expect(newDomain).toHaveAccessibleDescription(
		/Give the domain alone, such as "example\.com", with no "https:\/\/" and no path\.$/
	);
	await newDomain.fill('Example.com');
	await add.click();
	await expect(newDomain).toHaveAccessibleDescription(/The name "example\.com" is taken\.$/);
	await expect(bar(page)).toBeHidden();
	await expect(page).toBeAccessible();

	// Removed in the draft, its name is free.
	await domain(example, 'example.com')
		.getByRole('button', { name: 'Remove the domain example.com' })
		.click();
	await newDomain.fill('example.com');
	await add.click();
	await expect(domain(example, 'example.com')).toHaveCount(2);
	await expect(bar(page)).toContainText('2 changes are not saved');
});

test.describe('in Swedish', () => {
	test.use({ locale: 'sv-SE' });

	test('the domains, the simple mode, Advanced and the test box are in Swedish', async ({
		page
	}) => {
		await openSettings(page, 'Bevakade varumärken');
		const example = page
			.getByRole('region', { name: 'Bevakade varumärken', exact: true })
			.getByRole('region', { name: 'Example Ltd', exact: true });
		await expect(example.getByRole('list', { name: 'Domäner' })).toContainText('example.com');
		const com = domain(example, 'example.com');
		const which = com.getByRole('combobox', { name: 'Vilka länkar som räknas' });
		await expect(which.locator('option:checked')).toHaveText('Hela domänen och dess underdomäner');
		await expect(
			domain(example, 'example.org')
				.getByRole('combobox', { name: 'Vilka länkar som räknas' })
				.locator('option:checked')
		).toHaveText('Eget mönster');

		const box = com.getByRole('textbox', { name: 'Testa en webbadress' });
		await box.fill('https://shop.example.com/offer');
		await expect(com).toContainText(
			'https://shop.example.com/offer räknas som en hänvisning till Example Ltd'
		);
		await which.selectOption({ label: 'Bara domänen, med eller utan www' });
		await expect(com).toContainText(
			'https://shop.example.com/offer räknas inte som en hänvisning till Example Ltd'
		);
		await which.selectOption({ label: 'Bara under en sökväg' });
		await com.getByRole('textbox', { name: 'Sökväg' }).fill('/offer');
		await com.getByRole('switch', { name: 'Avancerat' }).click();
		await expect(com.getByRole('textbox', { name: 'Mönster', exact: true })).toHaveValue(
			'^https?://(www\\.)?example\\.com(:[0-9]+)?/offer([/?#]|$)'
		);

		const newDomain = example.getByRole('textbox', { name: 'Ny domän' });
		await newDomain.fill('example.co.uk');
		await example.getByRole('button', { name: 'Lägg till en domän för Example Ltd' }).click();
		await expect(domain(example, 'example.co.uk')).toContainText('Ny');
		await domain(example, 'example.org')
			.getByRole('button', { name: 'Ta bort domänen example.org' })
			.click();
		await expect(domain(example, 'example.org')).toContainText('Tas bort när det sparas');
		await expect(page).toBeAccessible();

		await page
			.getByRole('region', { name: 'Ändringar som inte är sparade' })
			.getByRole('button', { name: 'Granska och spara' })
			.click();
		const review = page.getByRole('dialog', { name: 'Granska och spara' });
		await expect(listed(review, 'Ändringsposterna det gör')).toHaveText([
			`Mönster för example.com ändrat från ${patterns.subdomains} till ^https?://(www\\.)?example\\.com(:[0-9]+)?/offer([/?#]|$)`,
			'Domän tillagd för Example Ltd: example.co.uk, med mönstret ^https?://([a-z0-9-]+\\.)*example\\.co\\.uk(:[0-9]+)?([/?#]|$)',
			'Domän borttagen från Example Ltd: example.org.'
		]);
		await review.getByRole('button', { name: 'Spara' }).click();
		await expect(review).toContainText('Ändringarna är sparade.');
		await expect(page).toBeAccessible();
	});
});

test('at phone width, the domains fit the screen', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await openSettings(page);
	const com = domain(brand(page, 'Example Ltd'), 'example.com');
	await choice(com).selectOption({ label: 'Only under a path' });
	await com.getByRole('textbox', { name: 'Path' }).fill('/accounting');
	await testBox(com).fill('https://www.example.com/accounting/a-rather-long-page-name');
	await advanced(domain(brand(page, 'Example Ltd'), 'example.org')).click();
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
	await expect(page).toBeAccessible();
});
