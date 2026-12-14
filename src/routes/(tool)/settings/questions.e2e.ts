import type { Locator, Page } from '@playwright/test';
import {
	inOrder,
	putQuestionsBack,
	questions,
	questionsHeld,
	type HeldQuestions
} from '#test/browser/settings-questions.ts';
import { expect, test } from '#test/browser/signed-in.ts';

// The Questions section of Settings, over the example organisation, with its
// administrator signed in, and a fifth question, archived, with answers, which
// `settings-questions.ts` describes. Each test starts from the questions as
// the template has them.
test.use({ template: 'settings-questions' });

let template: HeldQuestions;
test.beforeAll(async ({ app }) => {
	template = await questionsHeld(app.database.db);
});
test.beforeEach(async ({ app }) => putQuestionsBack(app.database.db, template));

/** A section of Settings, by its heading. */
function section(page: Page, name: string): Locator {
	return page.getByRole('region', { name, exact: true });
}

/** The questions not archived, each a group named by its text. */
function listed(page: Page): Locator {
	return section(page, 'Questions').getByRole('list').first().getByRole('listitem');
}

/** A question in the section, by its text. */
function questionNamed(page: Page, text: string): Locator {
	return section(page, 'Questions').getByRole('group', { name: text, exact: true });
}

/** The summary of the archived questions, which unfolds them. */
function archivedSummary(page: Page): Locator {
	return section(page, 'Questions').locator('details > summary');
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

/** Opens Settings, once it has hydrated, so that its fields change the draft. */
async function openSettings(page: Page): Promise<void> {
	await page.goto('/settings', { waitUntil: 'networkidle' });
}

test('Questions lists the questions in the order of the settings, with their groups and status, and the archived questions apart, folded away', async ({
	page
}) => {
	await openSettings(page);

	await expect(listed(page)).toHaveCount(inOrder.length);
	for (const [i, text] of inOrder.entries()) {
		await expect(listed(page).nth(i).getByRole('group').first()).toHaveAccessibleName(text);
	}
	const leeds = questionNamed(page, questions.leeds);
	await expect(leeds.getByLabel('Status')).toHaveValue('active');
	await expect(leeds).toContainText(/Area\s*Accounting/);
	await expect(leeds).toContainText(/Place\s*Leeds/);
	const outsource = questionNamed(page, questions.outsource);
	await expect(outsource.getByLabel('Status')).toHaveValue('paused');
	await expect(outsource).toContainText(/Area\s*Payroll/);
	await expect(outsource).toContainText(/Place\s*None/);

	await expect(archivedSummary(page)).toHaveText(/^1 archived question\b/);
	await expect(page.getByText(questions.soleTrader)).toBeHidden();
	await archivedSummary(page).click();
	const soleTrader = questionNamed(page, questions.soleTrader);
	await expect(soleTrader).toBeVisible();
	await expect(soleTrader).toContainText(/Area\s*Accounting/);
	await expect(soleTrader.getByRole('button', { name: 'Bring back' })).toBeVisible();
	await expect(page).toBeAccessible();
});

/** A question added in the tests, in no group. */
const added = 'Which payroll service suits a charity with volunteers?';

test('an administrator adds a question, which goes last, and the calls a month, the review and the change records follow', async ({
	page
}) => {
	await openSettings(page);
	const questionsSection = section(page, 'Questions');
	await questionsSection.getByLabel('Add a question').fill(`  ${added} `);
	await questionsSection.getByRole('button', { name: 'Add', exact: true }).click();

	await expect(questionsSection.getByLabel('Add a question')).toHaveValue('');
	await expect(listed(page)).toHaveCount(inOrder.length + 1);
	const row = questionNamed(page, added);
	await expect(listed(page).last()).toContainText(added);
	await expect(row).toHaveAccessibleDescription('Added');
	await expect(row.getByLabel('Status')).toHaveValue('active');
	await expect(row).toContainText(/Area\s*None/);
	await expect(bar(page)).toContainText('1 change is not saved');
	// 4 active questions × 2 providers switched on × 2 times a week × 52 ÷ 12.
	await expect(section(page, 'Schedule')).toContainText(
		'About 69 calls a month: 4 questions, 2 providers, 2 times a week'
	);
	await expect(page).toBeAccessible();

	await bar(page).getByRole('button', { name: 'Review and save' }).click();
	const review = reviewDialog(page);
	const record = `Question added: "${added}"`;
	await expect(inReview(review, 'The change records it makes')).toHaveText([record]);
	await expect(review).toContainText('About 69 calls a month, instead of 52');
	await review.getByRole('button', { name: 'Save' }).click();
	await expect(review).toContainText('The changes are saved.');
	await review.getByRole('button', { name: 'Close' }).first().click();
	await expect(bar(page)).toBeHidden();

	// Saved last, as the page shows once it has loaded the settings again.
	await page.reload();
	await expect(listed(page)).toHaveCount(inOrder.length + 1);
	await expect(listed(page).last()).toContainText(added);
	await expect(questionNamed(page, added)).not.toHaveAccessibleDescription(/Added/);

	await page.goto('/status');
	const rows = page
		.getByRole('region', { name: 'Change records', exact: true })
		.locator('tbody')
		.getByRole('row');
	await expect(rows.first()).toContainText(record);
	await expect(rows.first()).toContainText('Ada Lovelace');
});

test('an administrator pauses and resumes questions, each marked changed, and the calls a month, the review and the change records follow', async ({
	page
}) => {
	await openSettings(page);
	const leeds = questionNamed(page, questions.leeds).getByLabel('Status');
	const outsource = questionNamed(page, questions.outsource).getByLabel('Status');
	const schedule = section(page, 'Schedule');

	await leeds.selectOption('Paused');
	await expect(leeds).toHaveAccessibleDescription('Changed');
	await expect(bar(page)).toContainText('1 change is not saved');
	// 2 active questions × 2 providers switched on × 2 times a week × 52 ÷ 12.
	await expect(schedule).toContainText(
		'About 35 calls a month: 2 questions, 2 providers, 2 times a week'
	);
	await outsource.selectOption('Active');
	await expect(outsource).toHaveAccessibleDescription('Changed');
	await expect(bar(page)).toContainText('2 changes are not saved');
	await expect(schedule).toContainText('About 52 calls a month: 3 questions');
	await expect(page).toBeAccessible();

	// Set back as it is held, a status is no longer a change.
	await outsource.selectOption('Paused');
	await expect(outsource).not.toHaveAccessibleDescription(/Changed/);
	await expect(bar(page)).toContainText('1 change is not saved');
	await outsource.selectOption('Active');

	await bar(page).getByRole('button', { name: 'Review and save' }).click();
	const review = reviewDialog(page);
	// By the questions' texts.
	const records = [
		`Question resumed: "${questions.outsource}"`,
		`Question paused: "${questions.leeds}"`
	];
	await expect(inReview(review, 'The change records it makes')).toHaveText(records);
	await review.getByRole('button', { name: 'Save' }).click();
	await expect(inReview(review, 'The change records made')).toHaveText(records);
	await review.getByRole('button', { name: 'Close' }).first().click();

	await page.reload();
	await expect(leeds).toHaveValue('paused');
	await expect(outsource).toHaveValue('active');
	await expect(leeds).not.toHaveAccessibleDescription(/Changed/);
});
