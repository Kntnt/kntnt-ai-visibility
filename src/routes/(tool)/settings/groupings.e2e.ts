import type { Locator, Page } from '@playwright/test';
import {
	groupings,
	groupingsHeld,
	putGroupingsBack,
	questions,
	type HeldGroupings
} from '#test/browser/settings-groupings.ts';
import { breakdownCard } from '#test/browser/overview.ts';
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

/** A section of Settings, by its heading. */
function section(page: Page, name: string): Locator {
	return page.getByRole('region', { name, exact: true });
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

/** Opens Settings, once it has hydrated, so that its fields change the draft. */
async function openSettings(page: Page): Promise<void> {
	await page.goto('/settings', { waitUntil: 'networkidle' });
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
	const town = groupingNamed(page, 'Town');
	await expect(town.getByLabel('Name', { exact: true })).toHaveValue('Town');
	await expect(town.getByLabel('Name', { exact: true })).not.toHaveAccessibleDescription(/Changed/);
	await expect(groupFields(town).first()).toHaveValue('Leeds City');
	await expect(chosenGroup(questionNamed(page, questions.leeds), 'Town')).toHaveText('Leeds City');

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
