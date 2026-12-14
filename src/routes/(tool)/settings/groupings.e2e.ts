import type { Locator, Page } from '@playwright/test';
import {
	groupings,
	groupingsHeld,
	putGroupingsBack,
	questions,
	type HeldGroupings
} from '#test/browser/settings-groupings.ts';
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
