import type { Locator, Page } from '@playwright/test';
import {
	groupings,
	groupingsHeld,
	putGroupingsBack,
	questions,
	type HeldGroupings
} from '#test/browser/settings-groupings.ts';
import { breakdownCard } from '#test/browser/overview.ts';
import { showSection } from '#test/browser/settings.ts';
import { expect, test } from '#test/browser/signed-in.ts';

// The groupings of Settings, and the questions put in their groups, over the
// example organisation, with its administrator signed in, and a few answers,
// which `settings-groupings.ts` describes. Each test starts from the
// groupings as the template has them.
test.use({ template: 'settings-groupings' });

let template: HeldGroupings;
test.beforeAll(async ({ app }) => {
	template = await groupingsHeld(app.database.db);
});
test.beforeEach(async ({ app }) => putGroupingsBack(app.database.db, template));

/** A section of Settings, by its heading, while it is shown. */
function section(page: Page, name: string): Locator {
	return page.getByRole('region', { name, exact: true });
}

/** The groupings in the Groupings section, each a group named by its name. */
function groupingsListed(page: Page): Locator {
	return section(page, 'Groupings').getByRole('list').first().locator(':scope > li > [role=group]');
}

/** A grouping in the Groupings section, by its name. */
function groupingNamed(page: Page, name: string): Locator {
	return section(page, 'Groupings').getByRole('group', { name, exact: true });
}

/** The fields of a grouping's groups, in their order. */
function groupFields(grouping: Locator): Locator {
	return grouping.getByRole('list', { name: 'Groups' }).getByRole('textbox');
}

/** A question in the Questions section, by its text. */
function questionNamed(page: Page, text: string): Locator {
	return section(page, 'Questions').getByRole('group', { name: text, exact: true });
}

/** The group chosen of a grouping for a question, as its field shows it. */
function chosenGroup(question: Locator, grouping: string): Locator {
	return question.getByLabel(grouping, { exact: true }).locator('option:checked');
}

/** The bar that counts the changes not saved, with Review and save, and Discard. */
function bar(page: Page): Locator {
	return page.getByRole('region', { name: 'Changes not saved' });
}

/** The dialog of the review, which Review and save opens. */
function reviewDialog(page: Page): Locator {
	return page.getByRole('dialog', { name: 'Review and save' });
}

/** The items of a list in a part of the review, by its heading. */
function inReview(review: Locator, part: string): Locator {
	return review.getByRole('region', { name: part, exact: true }).getByRole('listitem');
}

/** Reviews the draft, checks the change records it makes, saves it and closes the review. */
async function reviewAndSave(page: Page, records: string[]): Promise<void> {
	await bar(page).getByRole('button', { name: 'Review and save' }).click();
	const review = reviewDialog(page);
	await expect(inReview(review, 'The change records it makes')).toHaveText(records);
	await review.getByRole('button', { name: 'Save' }).click();
	await expect(inReview(review, 'The change records made')).toHaveText(records);
	await review.getByRole('button', { name: 'Close' }).first().click();
	await expect(bar(page)).toBeHidden();
}

/** The change records in Status, newest first. */
async function changeRecordsInStatus(page: Page): Promise<Locator> {
	await page.goto('/status');
	return page
		.getByRole('region', { name: 'Change records', exact: true })
		.locator('tbody')
		.getByRole('row');
}

/**
 * Opens Settings at its Groupings section, by its heading in the page's
 * language, once it has hydrated, so that its fields change the draft.
 */
async function openSettings(page: Page, groupings = 'Groupings'): Promise<void> {
	await page.goto('/settings', { waitUntil: 'networkidle' });
	await showSection(page, groupings);
}

test('Groupings lists the groupings with their groups, in the order of the settings, and each question the group it is in of each', async ({
	page
}) => {
	await openSettings(page);

	for (const [name, groups] of Object.entries(groupings)) {
		const grouping = groupingNamed(page, name);
		await expect(grouping.getByLabel('Name', { exact: true })).toHaveValue(name);
		await expect(groupFields(grouping)).toHaveCount(groups.length);
		for (const [i, group] of groups.entries()) {
			await expect(groupFields(grouping).nth(i)).toHaveValue(group);
		}
	}
	await showSection(page, 'Questions');
	const leeds = questionNamed(page, questions.leeds);
	await expect(chosenGroup(leeds, 'Area')).toHaveText('Accounting');
	await expect(chosenGroup(leeds, 'Place')).toHaveText('Leeds');
	await expect(leeds.getByLabel('Place').locator('option')).toHaveText(['None', 'Leeds', 'York']);
	const outsource = questionNamed(page, questions.outsource);
	await expect(chosenGroup(outsource, 'Area')).toHaveText('Payroll');
	await expect(chosenGroup(outsource, 'Place')).toHaveText('None');
	await expect(page).toBeAccessible();
});

/** The Overview of November 2026, which holds the answers. */
const november = '/?from=2026-11-01&to=2026-11-30';

/** The Overview's button of the questions, which says what of them is chosen, and opens their menu. */
function questionsButton(page: Page): Locator {
	return page
		.getByRole('region', { name: 'Filters' })
		.getByRole('button', { name: /^Questions?:/ });
}

/** The Overview's chips of the filters that are on. */
function chips(page: Page): Locator {
	return page
		.getByRole('region', { name: 'Filters' })
		.getByRole('list', { name: 'Active filters' })
		.getByRole('listitem');
}

/** The rows of the Overview's group table of a grouping, each as the texts of its name and first figures: the answers with a hit, the basis and the share. */
async function groupTable(page: Page, grouping: string): Promise<string[][]> {
	await breakdownCard(page).getByRole('tab', { name: 'By group' }).click();
	await breakdownCard(page)
		.getByRole('group', { name: 'Grouping' })
		.getByRole('radio', { name: grouping, exact: true })
		.click();
	const table = breakdownCard(page).getByRole('tabpanel').getByRole('table');
	await expect(table.getByRole('columnheader').first()).toHaveText(grouping);
	const rows = table.locator('tbody tr');
	return Promise.all(
		(await rows.all()).map(async (row) =>
			(await row.getByRole('cell').allInnerTexts()).slice(0, 4).map((text) => text.trim())
		)
	);
}

test('an administrator renames a grouping and a group, which keep their questions, and the review, the change records and the Overview show the new names with the same figures', async ({
	page
}) => {
	await page.goto(november, { waitUntil: 'networkidle' });
	// Of the 2 answers to the Leeds question, 1 mentions the own brand, and of the 3 to the York question, 1; none is to a question in no group.
	expect(await groupTable(page, 'Place')).toEqual([
		['Leeds', '1', '2', '50.0%'],
		['York', '1', '3', '33.3%']
	]);

	await openSettings(page);
	const place = groupingNamed(page, 'Place');
	await place.getByLabel('Name', { exact: true }).fill('Town');
	await expect(place.getByLabel('Name', { exact: true })).toHaveAccessibleDescription('Changed');
	await groupFields(place).first().fill('Leeds City');
	await expect(groupFields(place).first()).toHaveAccessibleDescription('Changed');
	await expect(bar(page)).toContainText('2 changes are not saved');
	// The questions follow the draft, in the group they were in.
	await showSection(page, 'Questions');
	await expect(chosenGroup(questionNamed(page, questions.leeds), 'Town')).toHaveText('Leeds City');
	await expect(page).toBeAccessible();

	await bar(page).getByRole('button', { name: 'Review and save' }).click();
	await expect(
		reviewDialog(page).getByRole('region', { name: 'What takes time or costs' })
	).toHaveCount(0);
	await reviewDialog(page).getByRole('button', { name: 'Cancel' }).click();
	const records = [
		'Grouping renamed from Place to Town.',
		'Group in Town renamed from Leeds to Leeds City.'
	];
	await reviewAndSave(page, records);

	await page.reload();
	await expect(chosenGroup(questionNamed(page, questions.leeds), 'Town')).toHaveText('Leeds City');
	await showSection(page, 'Groupings');
	const town = groupingNamed(page, 'Town');
	await expect(town.getByLabel('Name', { exact: true })).toHaveValue('Town');
	await expect(town.getByLabel('Name', { exact: true })).not.toHaveAccessibleDescription(/Changed/);
	await expect(groupFields(town).first()).toHaveValue('Leeds City');

	const rows = await changeRecordsInStatus(page);
	for (const [i, record] of records.toReversed().entries()) {
		await expect(rows.nth(i)).toContainText(record);
		await expect(rows.nth(i)).toContainText('Ada Lovelace');
	}

	await page.goto(november, { waitUntil: 'networkidle' });
	expect(await groupTable(page, 'Town')).toEqual([
		['Leeds City', '1', '2', '50.0%'],
		['York', '1', '3', '33.3%']
	]);

	// The filter offers the group by its new name, and counts its answers as before.
	await questionsButton(page).click();
	await page
		.getByRole('dialog', { name: 'Questions' })
		.getByRole('checkbox', { name: /^Leeds City/ })
		.check();
	await expect(chips(page)).toHaveText(['Town: Leeds City']);
	await expect(page.getByRole('region', { name: 'Exposure rate', exact: true })).toContainText(
		'Basis: 2 answers · 1'
	);

	// An address that names the group by its old name still opens the Overview, with no group chosen.
	const response = await page.goto(`${november}&g=Place:Leeds`);
	expect(response?.status()).toBe(200);
	await expect(page.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible();
	await expect(questionsButton(page)).toHaveText('Questions: All');
	await expect(chips(page)).toHaveCount(0);
	await expect(page.getByRole('region', { name: 'Exposure rate', exact: true })).toContainText(
		'Basis: 5 answers · 2'
	);
});

test('an administrator adds a grouping with a group, and a group to another grouping, each last, and removes a group, which takes its questions out of it', async ({
	page
}) => {
	await openSettings(page);
	const area = groupingNamed(page, 'Area');
	await area.getByLabel('Add a group').fill(' Tax ');
	await area.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(area.getByLabel('Add a group')).toHaveValue('');
	await expect(groupFields(area)).toHaveCount(3);
	await expect(groupFields(area).last()).toHaveValue('Tax');
	await expect(groupFields(area).last()).toHaveAccessibleDescription('New');
	await showSection(page, 'Questions');
	await expect(
		questionNamed(page, questions.leeds).getByLabel('Area', { exact: true }).locator('option')
	).toHaveText(['None', 'Accounting', 'Payroll', 'Tax']);

	await showSection(page, 'Groupings');
	await area.getByRole('button', { name: 'Remove Payroll' }).click();
	// Removed, it shows until the draft is saved, with Undo, and its questions are taken out of it.
	const undo = area.getByRole('button', { name: 'Undo removing Payroll' });
	await expect(undo).toBeFocused();
	await expect(area.getByRole('list', { name: 'Groups' }).getByRole('listitem').nth(1)).toHaveText(
		/^Payroll\s*Removed when saved\s*Undo$/
	);
	await expect(groupFields(area)).toHaveCount(2);
	await expect(groupFields(area).first()).toHaveValue('Accounting');
	await showSection(page, 'Questions');
	await expect(chosenGroup(questionNamed(page, questions.york), 'Area')).toHaveText('None');
	await expect(chosenGroup(questionNamed(page, questions.outsource), 'Area')).toHaveText('None');
	await expect(page).toBeAccessible();
	await showSection(page, 'Groupings');
	await undo.click();
	await expect(groupFields(area).nth(1)).toHaveValue('Payroll');
	await expect(area.getByRole('button', { name: 'Remove Payroll' })).toBeFocused();
	await showSection(page, 'Questions');
	await expect(chosenGroup(questionNamed(page, questions.york), 'Area')).toHaveText('Payroll');
	await showSection(page, 'Groupings');
	await area.getByRole('button', { name: 'Remove Payroll' }).click();

	const groupingsSection = section(page, 'Groupings');
	await groupingsSection.getByLabel('Add a grouping').fill('Channel');
	await groupingsSection.getByRole('button', { name: 'Add', exact: true }).last().click();
	const channel = groupingNamed(page, 'Channel');
	await expect(groupingsListed(page).last()).toHaveAccessibleName('Channel');
	await expect(channel).toHaveAccessibleDescription('New');
	await expect(channel.getByLabel('Add a group')).toBeFocused();
	// A grouping must have a group, as the check of the draft shows.
	await expect(channel.getByRole('list', { name: 'Groups' })).toHaveAccessibleDescription(
		'Give at least one group.'
	);
	await showSection(page, 'Questions');
	await expect(chosenGroup(questionNamed(page, questions.leeds), 'Channel')).toHaveText('None');
	await expect(page).toBeAccessible();
	await showSection(page, 'Groupings');
	await channel.getByLabel('Add a group').fill('Online');
	await channel.getByLabel('Add a group').press('Enter');
	await expect(groupFields(channel)).toHaveCount(1);
	await expect(channel.getByRole('list', { name: 'Groups' })).not.toHaveAccessibleDescription(
		/Give at least one group/
	);
	await expect(bar(page)).toContainText('4 changes are not saved');

	await reviewAndSave(page, [
		'Group added to Area: Tax.',
		'Group removed from Area: Payroll.',
		'Grouping added: Channel, with the groups Online.'
	]);

	await page.reload();
	await expect(groupFields(area)).toHaveCount(2);
	await expect(groupFields(area).last()).toHaveValue('Tax');
	await expect(groupFields(area).last()).not.toHaveAccessibleDescription(/New/);
	await expect(groupingsListed(page).last()).toHaveAccessibleName('Channel');
	await expect(groupFields(channel)).toHaveCount(1);
	await showSection(page, 'Questions');
	await expect(chosenGroup(questionNamed(page, questions.york), 'Area')).toHaveText('None');
});

test('an administrator removes a grouping, which takes its questions out of it, and one added and removed in the draft leaves nothing to save', async ({
	page
}) => {
	await openSettings(page);
	const groupingsSection = section(page, 'Groupings');
	const toAdd = groupingsSection.getByLabel('Add a grouping');
	await toAdd.fill('Channel');
	await toAdd.press('Enter');
	await groupingNamed(page, 'Channel').getByLabel('Add a group').fill('Online');
	await groupingNamed(page, 'Channel').getByLabel('Add a group').press('Enter');
	const leeds = (await showSection(page, 'Questions')).getByRole('group', {
		name: questions.leeds,
		exact: true
	});
	await leeds.getByLabel('Channel', { exact: true }).selectOption('Online');
	await expect(bar(page)).toContainText('3 changes are not saved');
	await showSection(page, 'Groupings');
	await groupingNamed(page, 'Channel').getByRole('button', { name: 'Remove grouping' }).click();
	await expect(groupingNamed(page, 'Channel')).toHaveCount(0);
	await expect(toAdd).toBeFocused();
	await showSection(page, 'Questions');
	await expect(leeds).toBeVisible();
	await expect(leeds.getByLabel('Channel')).toHaveCount(0);
	await expect(bar(page)).toBeHidden();

	await showSection(page, 'Groupings');
	const place = groupingNamed(page, 'Place');
	await place.getByRole('button', { name: 'Remove grouping' }).click();
	// Removed, it shows until the draft is saved, with Undo, and its questions are taken out of it.
	await expect(place).toHaveAccessibleDescription('Removed when saved');
	await expect(place.getByRole('button', { name: 'Undo removing Place' })).toBeFocused();
	await expect(groupFields(place)).toHaveCount(0);
	await showSection(page, 'Questions');
	await expect(leeds).toBeVisible();
	await expect(leeds.getByLabel('Place')).toHaveCount(0);
	await expect(bar(page)).toContainText('1 change is not saved');
	await expect(page).toBeAccessible();
	await showSection(page, 'Groupings');
	await place.getByRole('button', { name: 'Undo removing Place' }).click();
	await expect(bar(page)).toBeHidden();
	await expect(place.getByRole('button', { name: 'Remove grouping' })).toBeFocused();
	await expect(groupFields(place)).toHaveCount(2);
	await showSection(page, 'Questions');
	await expect(chosenGroup(leeds, 'Place')).toHaveText('Leeds');
	await showSection(page, 'Groupings');
	await place.getByRole('button', { name: 'Remove grouping' }).click();
	await reviewAndSave(page, ['Grouping removed: Place.']);

	await page.reload();
	await expect(groupingsListed(page)).toHaveCount(1);
	await expect(place).toHaveCount(0);
	await showSection(page, 'Questions');
	await expect(leeds).toBeVisible();
	await expect(leeds.getByLabel('Place')).toHaveCount(0);
	const rows = await changeRecordsInStatus(page);
	await expect(rows.first()).toContainText('Grouping removed: Place.');
	await expect(rows.first()).toContainText('Ada Lovelace');
});

test('a grouping or group must have a name of its own, and a grouping a group, as each field shows, and the review refuses to save', async ({
	page
}) => {
	await openSettings(page);
	const groupingsSection = section(page, 'Groupings');
	const area = groupingNamed(page, 'Area');
	const toAdd = area.getByLabel('Add a group');
	await area.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(toAdd).toHaveAccessibleDescription('Must not be empty.');
	// Group names are unique among the groups of all groupings.
	await toAdd.fill('Leeds');
	await toAdd.press('Enter');
	await expect(toAdd).toHaveAccessibleDescription('The name "Leeds" is taken.');
	await groupingsSection.getByLabel('Add a grouping').fill(' Area');
	await groupingsSection.getByLabel('Add a grouping').press('Enter');
	await expect(groupingsSection.getByLabel('Add a grouping')).toHaveAccessibleDescription(
		/The name "Area" is taken\.$/
	);
	await expect(bar(page)).toBeHidden();
	await expect(page).toBeAccessible();

	await groupFields(area).first().fill('Payroll');
	await expect(groupFields(area).first()).toHaveAccessibleDescription(
		'Changed The name "Payroll" is taken.'
	);
	const place = groupingNamed(page, 'Place');
	await place.getByLabel('Name', { exact: true }).fill('');
	await expect(place.getByLabel('Name', { exact: true })).toHaveAccessibleDescription(
		'Changed Must not be empty.'
	);
	await place.getByRole('button', { name: 'Remove Leeds' }).click();
	await place.getByRole('button', { name: 'Remove York' }).click();
	await expect(place.getByRole('list', { name: 'Groups' })).toHaveAccessibleDescription(
		'Give at least one group.'
	);
	await expect(page).toBeAccessible();

	await bar(page).getByRole('button', { name: 'Review and save' }).click();
	await expect(reviewDialog(page)).toContainText(
		'3 rules are broken, as the fields show. Put them right, then save.'
	);
	await expect(reviewDialog(page).getByRole('button', { name: 'Save' })).toBeDisabled();
});

test('an administrator puts questions in groups, moves them and takes them out, each marked changed, and a question added in a group added after it', async ({
	page
}) => {
	await openSettings(page);
	await showSection(page, 'Questions');
	const startUp = questionNamed(page, questions.startUp).getByLabel('Place', { exact: true });
	const leeds = questionNamed(page, questions.leeds).getByLabel('Area', { exact: true });
	const york = questionNamed(page, questions.york).getByLabel('Place', { exact: true });

	await startUp.selectOption('York');
	await expect(startUp).toHaveAccessibleDescription('Changed');
	await leeds.selectOption('Payroll');
	await york.selectOption('None');
	await expect(bar(page)).toContainText('3 changes are not saved');
	// Set back as it is held, a group is no longer a change.
	await leeds.selectOption('Accounting');
	await expect(leeds).not.toHaveAccessibleDescription(/Changed/);
	await expect(bar(page)).toContainText('2 changes are not saved');
	await leeds.selectOption('Payroll');
	await expect(page).toBeAccessible();

	const added = 'Which bookkeeping app suits an online shop?';
	const questionsSection = section(page, 'Questions');
	await questionsSection.getByLabel('Add a question').fill(added);
	await questionsSection.getByLabel('Add a question').press('Enter');
	const groupingsSection = await showSection(page, 'Groupings');
	await groupingsSection.getByLabel('Add a grouping').fill('Channel');
	await groupingsSection.getByLabel('Add a grouping').press('Enter');
	await groupingNamed(page, 'Channel').getByLabel('Add a group').fill('Online');
	await groupingNamed(page, 'Channel').getByLabel('Add a group').press('Enter');
	await showSection(page, 'Questions');
	const channel = questionNamed(page, added).getByLabel('Channel', { exact: true });
	await channel.selectOption('Online');
	await expect(channel).not.toHaveAccessibleDescription(/Changed/);

	// The questions' by their texts.
	await reviewAndSave(page, [
		'Grouping added: Channel, with the groups Online.',
		`Question put in York, in Place: "${questions.startUp}"`,
		`Question moved from Accounting to Payroll, in Area: "${questions.leeds}"`,
		`Question added, in Online: "${added}"`,
		`Question taken out of York, in Place: "${questions.york}"`
	]);

	await page.reload();
	await expect(chosenGroup(questionNamed(page, questions.startUp), 'Place')).toHaveText('York');
	await expect(chosenGroup(questionNamed(page, questions.leeds), 'Area')).toHaveText('Payroll');
	await expect(chosenGroup(questionNamed(page, questions.york), 'Place')).toHaveText('None');
	await expect(chosenGroup(questionNamed(page, added), 'Channel')).toHaveText('Online');
	await expect(startUp).not.toHaveAccessibleDescription(/Changed/);
});

test('a question whose text is changed into a new question goes in the groups chosen at its row', async ({
	page
}) => {
	const reworded = 'Who can run the payroll for a restaurant with ten staff in York?';
	await openSettings(page);
	await showSection(page, 'Questions');
	await questionNamed(page, questions.york)
		.getByRole('textbox', { name: 'Text', exact: true })
		.fill(reworded);
	const row = questionNamed(page, reworded);
	await expect(row.getByRole('radio', { name: 'New question' })).toBeChecked();
	await row.getByLabel('Area', { exact: true }).selectOption('Accounting');
	await expect(row.getByLabel('Area', { exact: true })).toHaveAccessibleDescription('Changed');

	await reviewAndSave(page, [
		`Question archived: "${questions.york}"`,
		`Question added, in Accounting and York: "${reworded}"`
	]);

	await page.reload();
	await expect(chosenGroup(questionNamed(page, reworded), 'Area')).toHaveText('Accounting');
	await expect(chosenGroup(questionNamed(page, reworded), 'Place')).toHaveText('York');
});

test('at phone width, the groupings and their groups fit the screen', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await openSettings(page);
	const groupingsSection = section(page, 'Groupings');
	await groupingsSection.getByLabel('Add a grouping').fill('Channel');
	await groupingsSection.getByLabel('Add a grouping').press('Enter');
	await groupingNamed(page, 'Channel').getByLabel('Add a group').fill('Online');
	await groupingNamed(page, 'Channel').getByLabel('Add a group').press('Enter');
	await groupFields(groupingNamed(page, 'Area')).first().fill('Accounting and bookkeeping');
	await expect(groupingNamed(page, 'Channel')).toBeVisible();
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
	await expect(page).toBeAccessible();
});

test.describe('in Swedish', () => {
	test.use({ locale: 'sv-SE' });

	test('the section, its groupings and groups, the questions’ groups and their change records are in Swedish', async ({
		page
	}) => {
		await openSettings(page, 'Grupperingar');
		const groupingsSection = section(page, 'Grupperingar');
		const place = groupingsSection.getByRole('group', { name: 'Place', exact: true });
		await place.getByLabel('Namn', { exact: true }).fill('Ort');
		await expect(place.getByLabel('Namn', { exact: true })).toHaveAccessibleDescription('Ändrat');
		const groups = place.getByRole('list', { name: 'Grupper' });
		await expect(groups.getByRole('textbox', { name: 'Grupp 1' })).toHaveValue('Leeds');
		await place.getByRole('button', { name: 'Ta bort York' }).click();
		await place.getByLabel('Lägg till en grupp').fill('Leeds');
		await place.getByRole('button', { name: 'Lägg till', exact: true }).click();
		await expect(place.getByLabel('Lägg till en grupp')).toHaveAccessibleDescription(
			'Namnet ”Leeds” är upptaget.'
		);
		await place.getByLabel('Lägg till en grupp').fill('Harrogate');
		await place.getByLabel('Lägg till en grupp').press('Enter');
		// In third place, after York, which shows until the draft is saved.
		await expect(groups.getByRole('listitem').nth(1)).toHaveText(
			/^York\s*Tas bort när det sparas\s*Ångra$/
		);
		await expect(groups.getByRole('textbox', { name: 'Grupp 3' })).toHaveAccessibleDescription(
			'Ny'
		);
		const toAdd = groupingsSection.getByLabel('Lägg till en gruppering');
		await toAdd.fill('Kanal');
		await toAdd.press('Enter');
		const channel = groupingsSection.getByRole('group', { name: 'Kanal', exact: true });
		await expect(channel).toHaveAccessibleDescription('Ny');
		await expect(channel.getByRole('list', { name: 'Grupper' })).toHaveAccessibleDescription(
			'Ange minst en grupp.'
		);
		await channel.getByRole('button', { name: 'Ta bort grupperingen' }).click();
		const startUp = (await showSection(page, 'Frågor'))
			.getByRole('group', { name: questions.startUp, exact: true })
			.getByLabel('Ort', { exact: true });
		await expect(startUp.locator('option')).toHaveText(['Ingen', 'Leeds', 'Harrogate']);
		await startUp.selectOption('Harrogate');
		await expect(page).toBeAccessible();

		await page
			.getByRole('region', { name: 'Ändringar som inte är sparade' })
			.getByRole('button', { name: 'Granska och spara' })
			.click();
		const review = page.getByRole('dialog', { name: 'Granska och spara' });
		await expect(
			review
				.getByRole('region', { name: 'Ändringsposterna det gör', exact: true })
				.getByRole('listitem')
		).toHaveText([
			'Gruppering omdöpt från Place till Ort.',
			'Grupp tillagd i Ort: Harrogate.',
			'Grupp borttagen ur Ort: York.',
			`Fråga lagd i Harrogate, inom Ort: ”${questions.startUp}”`
		]);
	});
});
