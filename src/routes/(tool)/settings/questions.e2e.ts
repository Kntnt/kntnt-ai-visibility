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
