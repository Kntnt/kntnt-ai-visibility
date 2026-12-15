import type { Locator, Page } from '@playwright/test';
import { answers, questions } from '#test/browser/settings-corrections.ts';
import {
	putQuestionsBack,
	questionsHeld,
	type HeldQuestions
} from '#test/browser/settings-questions.ts';
import { breakdownCard, card } from '#test/browser/overview.ts';
import { showSection } from '#test/browser/settings.ts';
import { expect, test } from '#test/browser/signed-in.ts';

// Changing a question's text in Settings' Questions section, as a small
// correction of the same question or as a new question (ADR 0004), over the
// example organisation, with its administrator signed in, and answers to two
// of its questions, which `settings-corrections.ts` describes. Each test
// starts from the questions as the template has them.
test.use({ template: 'settings-corrections' });

let template: HeldQuestions;
test.beforeAll(async ({ app }) => {
	template = await questionsHeld(app.database.db);
});
test.beforeEach(async ({ app }) => putQuestionsBack(app.database.db, template));

/** The words of the choice, the warnings and the box. */
const words = {
	correction: 'Small correction (same question)',
	newQuestion: 'New question',
	orange:
		'More than capitals and punctuation changed. A correction joins the answers before and after it for good, so make sure it is still the same question.',
	red: 'More than a few letters changed, such as a word added or removed. A correction would join the answers to two different questions for good.',
	box: 'I know this is more than a correction',
	unticked:
		'This is more than a correction. Tick the box to save it as one anyway, or choose New question.'
};

/** The colours of the warnings, in the light theme: orange, and the red of an error. */
const colours = { orange: 'rgb(194, 65, 12)', red: 'rgb(180, 35, 24)' };

/** A section of Settings, by its heading. */
function section(page: Page, name: string): Locator {
	return page.getByRole('region', { name, exact: true });
}

/** The questions not archived, each a group named by its text. */
function listed(page: Page): Locator {
	return section(page, 'Questions').getByRole('list').first().getByRole('listitem');
}

/** The York question's row, second in the order, whatever its text is now, with its fields. */
function york(page: Page) {
	const row = listed(page).nth(1).getByRole('group').first();
	return {
		row,
		text: row.getByRole('textbox', { name: 'Text', exact: true }),
		correction: row.getByRole('radio', { name: words.correction }),
		newQuestion: row.getByRole('radio', { name: words.newQuestion }),
		box: row.getByRole('checkbox', { name: words.box }),
		orange: row.getByText(words.orange),
		red: row.getByText(words.red)
	};
}

/** The group chosen of a grouping for a question that is asked, as its field shows it. */
function chosenGroup(question: Locator, grouping: string): Locator {
	return question.getByLabel(grouping, { exact: true }).locator('option:checked');
}

/** The summary of the archived questions, which unfolds them. */
function archivedSummary(page: Page): Locator {
	return section(page, 'Questions').locator('details > summary');
}

/** A question among the archived questions, by its text. */
function archived(page: Page, text: string): Locator {
	return section(page, 'Questions')
		.locator('details')
		.getByRole('group', { name: text, exact: true });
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

/** Saves the draft through its review, which must make the change records given. */
async function saveDraft(page: Page, records: string[]): Promise<void> {
	await bar(page).getByRole('button', { name: 'Review and save' }).click();
	const review = reviewDialog(page);
	await expect(inReview(review, 'The change records it makes')).toHaveText(records);
	await review.getByRole('button', { name: 'Save' }).click();
	await expect(inReview(review, 'The change records made')).toHaveText(records);
	await review.getByRole('button', { name: 'Close' }).first().click();
	await expect(bar(page)).toBeHidden();
}

/** The Overview of November 2026, which holds the answers. */
const november = '/?from=2026-11-01&to=2026-11-30';

/** The cells of a question's row in the Overview's table by question: its name, then its figures. */
function overviewRow(page: Page, text: string): Locator {
	return breakdownCard(page)
		.getByRole('tabpanel')
		.getByRole('table')
		.locator('tbody tr')
		.filter({ hasText: text })
		.getByRole('cell');
}

/** The York question's figures in November: of its 2 answers, 1 mentions the own brand, and none cites it. */
const yorkFigures = [/.*/, '1', '2', '50.0%', /.*/, '–', '–'];

test('a changed text asks whether it is a small correction or a new question, preselected by the correction rule', async ({
	page
}) => {
	await openSettings(page);
	const { row, text, correction, newQuestion, box, orange, red } = york(page);
	await expect(row).toHaveAccessibleName(questions.york);
	await expect(text).toHaveValue(questions.york);
	await expect(correction).toHaveCount(0);

	// Only capitals and punctuation: a correction, with no warning.
	await text.fill('who can run the payroll for a café with ten staff in York');
	await expect(row).toHaveAccessibleName(
		'who can run the payroll for a café with ten staff in York'
	);
	await expect(text).toHaveAccessibleDescription('Changed');
	await expect(correction).toBeChecked();
	await expect(newQuestion).not.toBeChecked();
	await expect(orange).toHaveCount(0);
	await expect(red).toHaveCount(0);
	await expect(bar(page)).toContainText('1 change is not saved');
	await expect(page).toBeAccessible();

	// One letter more: within the rule, so a new question.
	await text.fill('Who can run the payroll for a cafés with ten staff in York?');
	await expect(newQuestion).toBeChecked();
	await expect(orange).toHaveCount(0);
	// A word more: outside it.
	await text.fill('Who can run the payroll for a café with ten staff in York, UK?');
	await expect(newQuestion).toBeChecked();
	await expect(red).toHaveCount(0);
	// Back to capitals alone.
	await text.fill('WHO can run the payroll for a café with ten staff in York?');
	await expect(correction).toBeChecked();

	// Set back as it is held, the text is no longer a change, and the choice goes.
	await text.fill(questions.york);
	await expect(text).not.toHaveAccessibleDescription(/Changed/);
	await expect(correction).toHaveCount(0);
	await expect(bar(page)).toBeHidden();
	await expect(box).toHaveCount(0);
});

test('a correction within the rule shows an orange warning, and one outside it a red warning and a box to tick', async ({
	page
}) => {
	await openSettings(page);
	const { text, correction, newQuestion, box, orange, red } = york(page);

	await text.fill('Who can run the payroll for a cafe with ten staff in York?');
	await expect(newQuestion).toBeChecked();
	await correction.check();
	await expect(orange).toBeVisible();
	await expect(orange).toHaveCSS('color', colours.orange);
	await expect(correction).toHaveAccessibleDescription(new RegExp(words.orange.slice(0, 40)));
	await expect(red).toHaveCount(0);
	await expect(box).toHaveCount(0);
	await expect(page).toBeAccessible();

	// Chosen, the correction stays chosen as the text changes, and warns as the rule says.
	await text.fill('Who can run the payroll for a café with twelve staff in York?');
	await expect(correction).toBeChecked();
	await expect(orange).toHaveCount(0);
	await expect(red).toBeVisible();
	await expect(red).toHaveCSS('color', colours.red);
	await expect(box).not.toBeChecked();
	await expect(box).toHaveAccessibleDescription(words.unticked);
	await expect(page).toBeAccessible();

	await newQuestion.check();
	await expect(red).toHaveCount(0);
	await expect(box).toHaveCount(0);
});

test('a correction outside the rule can’t be saved until the box is ticked, and its change record gives both texts', async ({
	page
}) => {
	const corrected = 'Who can run the payroll for a café with twelve staff in York?';
	await openSettings(page);
	const { text, correction, box } = york(page);
	await text.fill(corrected);
	await correction.check();

	await bar(page).getByRole('button', { name: 'Review and save' }).click();
	const review = reviewDialog(page);
	await expect(review).toContainText(
		'A field breaks a rule, as it shows. Put it right, then save.'
	);
	await expect(review.getByRole('button', { name: 'Save' })).toBeDisabled();
	await review.getByRole('button', { name: 'Cancel' }).click();

	await box.check();
	await expect(box).not.toHaveAccessibleDescription(/Tick the box/);
	await saveDraft(page, [`Question corrected from "${questions.york}" to "${corrected}"`]);

	await page.reload();
	await expect(york(page).text).toHaveValue(corrected);
	await expect(york(page).correction).toHaveCount(0);
	await expect(archivedSummary(page)).toHaveCount(0);
	await page.goto('/status');
	const rows = page
		.getByRole('region', { name: 'Change records', exact: true })
		.locator('tbody')
		.getByRole('row');
	await expect(rows.first()).toContainText(
		`Question corrected from "${questions.york}" to "${corrected}"`
	);
	await expect(rows.first()).toContainText('Ada Lovelace');
});

test('a correction keeps the question’s answers on the Overview, and its answers from before say how it was asked', async ({
	page
}) => {
	const corrected = 'Who can run the payroll for a cafe with ten staff in York?';
	await page.goto(november);
	await expect(overviewRow(page, questions.york)).toHaveText(yorkFigures);

	await openSettings(page);
	await york(page).text.fill(corrected);
	await york(page).correction.check();
	await saveDraft(page, [`Question corrected from "${questions.york}" to "${corrected}"`]);

	await page.goto(november, { waitUntil: 'networkidle' });
	await expect(overviewRow(page, corrected)).toHaveText(yorkFigures);
	await expect(overviewRow(page, corrected).first()).not.toContainText('archived');
	await expect(overviewRow(page, questions.york)).toHaveCount(0);

	await card(page, 'Mention rate').getByRole('button', { name: '3 answers' }).click();
	const items = page
		.getByRole('dialog')
		.getByRole('list', { name: 'Answers', exact: true })
		.locator('> li');
	// Newest first: Leeds's answer, then York's two.
	await expect(items).toHaveCount(answers.length);
	await expect(items.nth(0)).toContainText(questions.leeds);
	await expect(items.nth(0)).not.toContainText('Asked as');
	for (const i of [1, 2]) {
		await expect(items.nth(i)).toContainText(corrected);
		await expect(items.nth(i)).toContainText(`Asked as: ${questions.york}`);
	}
});

test('a new question archives the old one with its answers, and takes its place, with its groups and status', async ({
	page
}) => {
	const reworded = 'Who can run the payroll for a restaurant with ten staff in York?';
	await openSettings(page);
	const { row, text, correction, newQuestion } = york(page);

	// Typed a letter at a time, the field keeps the focus, whatever the draft holds.
	await text.fill('Who can run the payroll for a restaurant with ten staff in York');
	await text.pressSequentially('?');
	await expect(text).toBeFocused();
	await expect(text).toHaveValue(reworded);
	await expect(newQuestion).toBeChecked();
	await correction.focus();
	await page.keyboard.press('Space');
	await expect(correction).toBeChecked();
	await newQuestion.check();
	await expect(newQuestion).toBeFocused();

	// In the draft, the new question is in the old one's place, and the old one archived.
	await expect(row).toHaveAccessibleName(reworded);
	await expect(chosenGroup(row, 'Area')).toHaveText('Payroll');
	await expect(chosenGroup(row, 'Place')).toHaveText('York');
	await expect(row.getByLabel('Status')).toHaveValue('active');
	await expect(archivedSummary(page)).toHaveText(/^1 archived question\b/);
	await archivedSummary(page).click();
	await expect(archived(page, questions.york)).toHaveAccessibleDescription('Archived');
	await expect(page).toBeAccessible();

	await saveDraft(page, [
		`Question archived: "${questions.york}"`,
		`Question added, in Payroll and York: "${reworded}"`
	]);

	await page.reload();
	await expect(york(page).row).toHaveAccessibleName(reworded);
	await expect(york(page).row).not.toHaveAccessibleDescription(/Added|Changed/);
	await archivedSummary(page).click();
	await expect(archived(page, questions.york)).toBeVisible();
	await expect(archived(page, questions.york)).not.toHaveAccessibleDescription(/Archived/);

	await page.goto(november);
	await expect(overviewRow(page, questions.york)).toHaveText(yorkFigures);
	await expect(overviewRow(page, questions.york).first()).toContainText('archived');
});

test('a new question brought back in the draft, or archived there, leaves the question as it is held', async ({
	page
}) => {
	const reworded = 'Who can run the payroll for a restaurant with ten staff in York?';
	await openSettings(page);
	await york(page).text.fill(reworded);
	await archivedSummary(page).click();
	await archived(page, questions.york).getByRole('button', { name: 'Bring back' }).click();

	await expect(bar(page)).toBeHidden();
	await expect(york(page).row).toBeFocused();
	await expect(york(page).text).toHaveValue(questions.york);
	await expect(archivedSummary(page)).toHaveCount(0);

	await york(page).text.fill(reworded);
	await york(page).row.getByRole('button', { name: 'Archive' }).click();
	await expect(bar(page)).toContainText('1 change is not saved');
	await archivedSummary(page).click();
	await expect(archived(page, questions.york)).toHaveAccessibleDescription('Archived');
	await expect(listed(page)).toHaveCount(3);
	await expect(section(page, 'Questions')).not.toContainText(reworded);
});

test('a question added in the draft has its text changed with no choice to make', async ({
	page
}) => {
	const added = 'Which payroll service suits a charity with volunteers?';
	await openSettings(page);
	await section(page, 'Questions').getByLabel('Add a question').fill(added);
	await section(page, 'Questions').getByRole('button', { name: 'Add', exact: true }).click();
	const text = listed(page).last().getByRole('textbox', { name: 'Text', exact: true });
	await text.fill('Which payroll service suits a charity with ten volunteers?');

	await expect(listed(page).last().getByRole('radio')).toHaveCount(0);
	await expect(bar(page)).toContainText('1 change is not saved');
	await bar(page).getByRole('button', { name: 'Review and save' }).click();
	await expect(inReview(reviewDialog(page), 'The change records it makes')).toHaveText([
		'Question added: "Which payroll service suits a charity with ten volunteers?"'
	]);
});

test.describe('in Swedish, at phone width', () => {
	test.use({ locale: 'sv-SE', viewport: { width: 390, height: 844 } });

	test('the choice, the warnings, the box and the change record of a correction are in Swedish, and fit the screen', async ({
		page
	}) => {
		const corrected = 'Who can run the payroll for a café with twelve staff in York?';
		await openSettings(page, 'Frågor');
		const row = section(page, 'Frågor').getByRole('list').first().getByRole('listitem').nth(1);
		const text = row.getByRole('textbox', { name: 'Text', exact: true });

		await text.fill('Who can run the payroll for a cafe with ten staff in York?');
		await expect(row.getByRole('radio', { name: 'Ny fråga' })).toBeChecked();
		await row.getByRole('radio', { name: 'Liten rättelse (samma fråga)' }).check();
		await expect(row).toContainText(
			'Mer än versaler och skiljetecken har ändrats. En rättelse förenar svaren före och efter den för gott, så försäkra dig om att det fortfarande är samma fråga.'
		);
		await text.fill(corrected);
		await expect(row).toContainText(
			'Mer än några få bokstäver har ändrats, som ett ord som lagts till eller tagits bort. En rättelse skulle för gott förena svaren på två olika frågor.'
		);
		const box = row.getByRole('checkbox', { name: 'Jag vet att det här är mer än en rättelse' });
		await expect(box).toHaveAccessibleDescription(
			'Det här är mer än en rättelse. Kryssa i rutan för att ändå spara det som en rättelse, eller välj Ny fråga.'
		);
		await box.check();
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
			390
		);
		await expect(page).toBeAccessible();

		await page
			.getByRole('region', { name: 'Ändringar som inte är sparade' })
			.getByRole('button', { name: 'Granska och spara' })
			.click();
		await expect(
			inReview(page.getByRole('dialog', { name: 'Granska och spara' }), 'Ändringsposterna det gör')
		).toHaveText([`Fråga rättad från ”${questions.york}” till ”${corrected}”`]);
	});
});
