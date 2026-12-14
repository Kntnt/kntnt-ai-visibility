import { eq } from 'drizzle-orm';
import { organisation } from '#lib/server/db/schema.ts';
import { storeAnswers } from '../answers.ts';
import type { TestDatabase } from '../database.ts';
import { organisationId } from './draft.ts';

// The settings that the browser tests of changing a question's text in
// Settings start from, in the template `settings-corrections`: the example
// organisation, imported from settings.example.toml, with its administrator,
// with no measurement start, so that every answer counts, and with answers
// in November 2026 to two of its questions. Each test puts the questions
// back with `putQuestionsBack` from `settings-questions.ts`, so that the next
// starts from the same.
//
// A test's expected figures come from this description, not from the
// settings module.

/** The questions not archived, by their texts, in the order of the settings. */
export const questions = {
	/** Active, in Accounting and Leeds, with one answer. */
	leeds: 'Which accounting firm in Leeds is best for a small business?',
	/** Active, in Payroll and York, with two answers. */
	york: 'Who can run the payroll for a café with ten staff in York?',
	/** Active, in Accounting. */
	startUp: 'How do I choose an accountant for a new limited company?',
	/** Paused, in Payroll. */
	outsource: 'What does it cost to outsource payroll in the UK?'
};

/** The answers, from Claude, of which one mentions the own brand, Example Ltd. */
export const answers = [
	{ day: '2026-11-02', question: questions.york, text: 'Example Ltd is a safe choice.' },
	{ day: '2026-11-03', question: questions.york, text: 'Nobody.' },
	{ day: '2026-11-04', question: questions.leeds, text: 'Nobody.' }
];

/** Fills the template, after the example's import: removes the measurement start, and stores the answers. */
export async function fillCorrections({ db }: Pick<TestDatabase, 'db'>): Promise<void> {
	const id = await organisationId(db);
	await db.update(organisation).set({ measurementStart: null }).where(eq(organisation.id, id));
	await storeAnswers(db, id, answers);
}
