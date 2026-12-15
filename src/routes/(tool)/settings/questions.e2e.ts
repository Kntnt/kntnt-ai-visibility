import type { Locator, Page } from '@playwright/test';
import {
	inOrder,
	putQuestionsBack,
	questions,
	questionsHeld,
	type HeldQuestions
} from '#test/browser/settings-questions.ts';
import { breakdownCard } from '#test/browser/overview.ts';
import { showSection } from '#test/browser/settings.ts';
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

/** A section of Settings, by its heading, while it is shown. */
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

/** The group chosen of a grouping for a question that is asked, as its field shows it. */
function chosenGroup(question: Locator, grouping: string): Locator {
	return question.getByLabel(grouping, { exact: true }).locator('option:checked');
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

/**
 * Opens Settings at its Questions section, by its heading in the page's
 * language, once it has hydrated, so that its fields change the draft.
 */
async function openSettings(page: Page, questions = 'Questions'): Promise<void> {
	await page.goto('/settings', { waitUntil: 'networkidle' });
	await showSection(page, questions);
}

/** Expects the Schedule section to show the calls a month, and goes back to the Questions section. */
async function expectCallsAMonth(page: Page, calls: string): Promise<void> {
	await expect(await showSection(page, 'Schedule')).toContainText(calls);
	await showSection(page, 'Questions');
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
	await expect(chosenGroup(leeds, 'Area')).toHaveText('Accounting');
	await expect(chosenGroup(leeds, 'Place')).toHaveText('Leeds');
	const outsource = questionNamed(page, questions.outsource);
	await expect(outsource.getByLabel('Status')).toHaveValue('paused');
	await expect(chosenGroup(outsource, 'Area')).toHaveText('Payroll');
	await expect(chosenGroup(outsource, 'Place')).toHaveText('None');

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
	await expect(chosenGroup(row, 'Area')).toHaveText('None');
	await expect(bar(page)).toContainText('1 change is not saved');
	// 4 active questions × 2 providers switched on × 2 times a week × 52 ÷ 12.
	await expectCallsAMonth(page, 'About 69 calls a month: 4 questions, 2 providers, 2 times a week');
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

	await leeds.selectOption('Paused');
	await expect(leeds).toHaveAccessibleDescription('Changed');
	await expect(bar(page)).toContainText('1 change is not saved');
	// 2 active questions × 2 providers switched on × 2 times a week × 52 ÷ 12.
	await expectCallsAMonth(page, 'About 35 calls a month: 2 questions, 2 providers, 2 times a week');
	await outsource.selectOption('Active');
	await expect(outsource).toHaveAccessibleDescription('Changed');
	await expect(bar(page)).toContainText('2 changes are not saved');
	await expectCallsAMonth(page, 'About 52 calls a month: 3 questions');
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

test('an administrator archives a question, which moves to the archived questions, and taken back in the draft it returns to its place', async ({
	page
}) => {
	await openSettings(page);
	const york = questionNamed(page, questions.york);
	await york.getByLabel('Status').selectOption('Paused');
	await york.getByRole('button', { name: 'Archive' }).click();

	// Archived, its other changes go, and the focus goes where it went.
	await expect(listed(page)).toHaveCount(inOrder.length - 1);
	await expect(archivedSummary(page)).toHaveText(/^2 archived questions\b/);
	await expect(archivedSummary(page)).toBeFocused();
	await expect(bar(page)).toContainText('1 change is not saved');
	// 2 active questions × 2 providers switched on × 2 times a week × 52 ÷ 12.
	await expectCallsAMonth(page, 'About 35 calls a month: 2 questions');
	await archivedSummary(page).click();
	await expect(york).toHaveAccessibleDescription('Archived');
	await expect(page).toBeAccessible();

	await york.getByRole('button', { name: 'Bring back' }).click();
	await expect(bar(page)).toBeHidden();
	await expect(listed(page).nth(1).getByRole('group').first()).toHaveAccessibleName(questions.york);
	await expect(york).toBeFocused();
	await expect(york).not.toHaveAccessibleDescription(/Archived|Brought back/);
	await expect(york.getByLabel('Status')).toHaveValue('active');
	await expect(archivedSummary(page)).toHaveText(/^1 archived question\b/);

	await york.getByRole('button', { name: 'Archive' }).click();
	await bar(page).getByRole('button', { name: 'Review and save' }).click();
	const review = reviewDialog(page);
	const record = `Question archived: "${questions.york}"`;
	await expect(inReview(review, 'The change records it makes')).toHaveText([record]);
	await expect(review).toContainText('About 35 calls a month, instead of 52');
	await review.getByRole('button', { name: 'Save' }).click();
	await expect(inReview(review, 'The change records made')).toHaveText([record]);
	await review.getByRole('button', { name: 'Close' }).first().click();

	await page.reload();
	await expect(listed(page)).toHaveCount(inOrder.length - 1);
	await expect(archivedSummary(page)).toHaveText(/^2 archived questions\b/);
	await archivedSummary(page).click();
	await expect(york.getByRole('button', { name: 'Bring back' })).toBeVisible();
	await expect(york).not.toHaveAccessibleDescription(/Archived/);
});

/** The Overview of November 2026, which holds the answers to the archived question. */
const november = '/?from=2026-11-01&to=2026-11-30';

/** The name cell of a question's row in the Overview's table by question, and the cells of its figures. */
function overviewRow(page: Page, text: string) {
	const row = breakdownCard(page)
		.getByRole('tabpanel')
		.getByRole('table')
		.locator('tbody tr')
		.filter({ hasText: text });
	return { name: row.getByRole('cell').first(), figures: row.getByRole('cell') };
}

test('an administrator brings an archived question back, as the same question with its answers, in its place, and the Overview shows them under it', async ({
	page
}) => {
	// Of its 2 answers, 1 mentions the own brand, and none cites it.
	const figures = [/.*/, '1', '2', '50.0%', /.*/, '–', '–'];
	await page.goto(november);
	const before = overviewRow(page, questions.soleTrader);
	await expect(before.name).toContainText('archived');
	await expect(before.figures).toHaveText(figures);

	await openSettings(page);
	await archivedSummary(page).click();
	await questionNamed(page, questions.soleTrader)
		.getByRole('button', { name: 'Bring back' })
		.click();

	// It comes back last, its place in the order, and the archived questions go, there being none.
	const soleTrader = questionNamed(page, questions.soleTrader);
	await expect(listed(page)).toHaveCount(inOrder.length + 1);
	await expect(listed(page).last().getByRole('group').first()).toHaveAccessibleName(
		questions.soleTrader
	);
	await expect(soleTrader).toBeFocused();
	await expect(soleTrader).toHaveAccessibleDescription('Brought back');
	await expect(soleTrader.getByLabel('Status')).toHaveValue('active');
	await expect(chosenGroup(soleTrader, 'Area')).toHaveText('Accounting');
	await expect(archivedSummary(page)).toHaveCount(0);
	// 4 active questions × 2 providers switched on × 2 times a week × 52 ÷ 12.
	await expectCallsAMonth(page, 'About 69 calls a month: 4 questions');
	await expect(page).toBeAccessible();

	// Archived again in the draft, it is held as it was.
	await soleTrader.getByRole('button', { name: 'Archive' }).click();
	await expect(bar(page)).toBeHidden();
	await expect(archivedSummary(page)).toBeFocused();
	await archivedSummary(page).click();
	await soleTrader.getByRole('button', { name: 'Bring back' }).click();

	await bar(page).getByRole('button', { name: 'Review and save' }).click();
	const review = reviewDialog(page);
	const record = `Question brought back, in Accounting: "${questions.soleTrader}"`;
	await expect(inReview(review, 'The change records it makes')).toHaveText([record]);
	await expect(review).toContainText('About 69 calls a month, instead of 52');
	await review.getByRole('button', { name: 'Save' }).click();
	await expect(inReview(review, 'The change records made')).toHaveText([record]);
	await review.getByRole('button', { name: 'Close' }).first().click();

	await page.goto(november);
	const after = overviewRow(page, questions.soleTrader);
	await expect(after.name).not.toContainText('archived');
	await expect(after.figures).toHaveText(figures);
});

test('a question to add must have a text no other question has, and one added can be paused or removed before it is saved', async ({
	page
}) => {
	await openSettings(page);
	const questionsSection = section(page, 'Questions');
	const toAdd = questionsSection.getByLabel('Add a question');
	const addButton = questionsSection.getByRole('button', { name: 'Add', exact: true });

	await addButton.click();
	await expect(toAdd).toHaveAccessibleDescription(/Must not be empty\.$/);
	await expect(page).toBeAccessible();
	await toAdd.fill(questions.york);
	await expect(toAdd).not.toHaveAccessibleDescription(/Must not be empty/);
	await toAdd.press('Enter');
	await expect(toAdd).toHaveAccessibleDescription(/Another question has this text\.$/);
	await toAdd.fill(` ${questions.soleTrader}`);
	await addButton.click();
	await expect(toAdd).toHaveAccessibleDescription(
		/An archived question has this text\. Bring it back instead\.$/
	);
	await expect(listed(page)).toHaveCount(inOrder.length);
	await expect(bar(page)).toBeHidden();

	await toAdd.fill(added);
	await toAdd.press('Enter');
	const row = questionNamed(page, added);
	await row.getByLabel('Status').selectOption('Paused');
	await expect(bar(page)).toContainText('1 change is not saved');
	await bar(page).getByRole('button', { name: 'Review and save' }).click();
	const review = reviewDialog(page);
	await expect(inReview(review, 'The change records it makes')).toHaveText([
		`Question added, paused: "${added}"`
	]);
	await review.getByRole('button', { name: 'Cancel' }).click();

	await row.getByRole('button', { name: 'Remove' }).click();
	await expect(row).toHaveCount(0);
	await expect(bar(page)).toBeHidden();
	await expect(toAdd).toBeFocused();
});

test('at phone width, the questions and the archived questions fit the screen', async ({
	page
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await openSettings(page);
	await archivedSummary(page).click();
	await questionNamed(page, questions.leeds).getByRole('button', { name: 'Archive' }).click();
	await section(page, 'Questions').getByLabel('Add a question').fill(added);
	await section(page, 'Questions').getByRole('button', { name: 'Add', exact: true }).click();
	await expect(questionNamed(page, added)).toBeVisible();
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
	await expect(page).toBeAccessible();
});

test.describe('in Swedish', () => {
	test.use({ locale: 'sv-SE' });

	test('the section, its questions, the archived questions and their change records are in Swedish', async ({
		page
	}) => {
		await openSettings(page, 'Frågor');
		const questionsSection = section(page, 'Frågor');
		const york = questionsSection.getByRole('group', { name: questions.york, exact: true });
		await expect(york.getByLabel('Status')).toHaveValue('active');
		await expect(york.getByLabel('Status').locator('option')).toHaveText(['Aktiv', 'Pausad']);
		await expect(
			chosenGroup(questionsSection.getByRole('group', { name: questions.outsource }), 'Place')
		).toHaveText('Ingen');
		await expect(questionsSection.locator('details > summary')).toHaveText(/^1 arkiverad fråga\b/);

		await york.getByRole('button', { name: 'Arkivera' }).click();
		await expect(questionsSection.locator('details > summary')).toHaveText(
			/^2 arkiverade frågor\b/
		);
		await questionsSection.locator('details > summary').click();
		await expect(york).toHaveAccessibleDescription('Arkiverad');
		const soleTrader = questionsSection.getByRole('group', { name: questions.soleTrader });
		await soleTrader.getByRole('button', { name: 'Återinför' }).click();
		await expect(soleTrader).toHaveAccessibleDescription('Återinförd');
		await questionsSection.getByLabel('Lägg till en fråga').fill(added);
		await questionsSection.getByRole('button', { name: 'Lägg till', exact: true }).click();
		await expect(
			questionsSection.getByRole('group', { name: added, exact: true })
		).toHaveAccessibleDescription('Tillagd');
		await expect(page).toBeAccessible();

		await page
			.getByRole('region', { name: 'Ändringar som inte är sparade' })
			.getByRole('button', { name: 'Granska och spara' })
			.click();
		const review = page.getByRole('dialog', { name: 'Granska och spara' });
		// By the questions' texts.
		await expect(inReview(review, 'Ändringsposterna det gör')).toHaveText([
			`Fråga återinförd, i Accounting: ”${questions.soleTrader}”`,
			`Fråga tillagd: ”${added}”`,
			`Fråga arkiverad: ”${questions.york}”`
		]);
		// 4 active questions × 2 providers switched on × 2 times a week × 52 ÷ 12.
		await expect(review).toContainText('Ungefär 69 anrop i månaden, i stället för 52');
	});
});

test('a question added that another session has added meanwhile shows the rule it breaks at its row, and the review refuses to save', async ({
	page
}) => {
	await openSettings(page);
	const add = async (on: Page) => {
		await section(on, 'Questions').getByLabel('Add a question').fill(added);
		await section(on, 'Questions').getByRole('button', { name: 'Add', exact: true }).click();
	};
	const other = await page.context().newPage();
	await openSettings(other);
	await add(other);
	await bar(other).getByRole('button', { name: 'Review and save' }).click();
	await reviewDialog(other).getByRole('button', { name: 'Save' }).click();
	await expect(reviewDialog(other)).toContainText('The changes are saved.');
	await other.close();

	await add(page);
	await expect(questionNamed(page, added)).toHaveAccessibleDescription('Added');
	await expect(
		questionNamed(page, added).getByRole('textbox', { name: 'Text', exact: true })
	).toHaveAccessibleDescription('Another question has this text.');
	await expect(page).toBeAccessible();
	await bar(page).getByRole('button', { name: 'Review and save' }).click();
	await expect(reviewDialog(page)).toContainText(
		'A field breaks a rule, as it shows. Put it right, then save.'
	);
	await expect(reviewDialog(page).getByRole('button', { name: 'Save' })).toBeDisabled();
});
