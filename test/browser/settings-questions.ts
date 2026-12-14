import { and, eq, inArray, notInArray, sql } from 'drizzle-orm';
import type { Database } from '#lib/server/db/index.ts';
import { changeRecord, question, questionGroup } from '#lib/server/db/schema.ts';
import { providers } from '../../src/worker/providers.ts';
import type { Edit } from '../../src/worker/settings/edits.ts';
import { readHeldSettings } from '../../src/worker/settings/held.ts';
import { review, save } from '../../src/worker/settings/review-and-save.ts';
import { storeAnswers } from '../answers.ts';
import type { TestDatabase } from '../database.ts';
import { organisationId } from './draft.ts';

// The settings that the browser tests of Settings' Questions section start
// from, in the template `settings-questions`: the example organisation,
// imported from settings.example.toml, with its administrator, and with no
// measurement start, so that every answer counts. Besides the example's four
// questions, it holds a fifth, archived since, which has answers in November
// 2026. Each test puts the questions back with `putQuestionsBack`, so that
// the next starts from the same.
//
// A test's expected figures come from this description, not from the
// settings module.

/** The questions, by their texts. */
export const questions = {
	/** Active, in Accounting and Leeds. */
	leeds: 'Which accounting firm in Leeds is best for a small business?',
	/** Active, in Payroll and York. */
	york: 'Who can run the payroll for a café with ten staff in York?',
	/** Active, in Accounting. */
	startUp: 'How do I choose an accountant for a new limited company?',
	/** Paused, in Payroll. */
	outsource: 'What does it cost to outsource payroll in the UK?',
	/** Archived, in Accounting, with `archivedAnswers`. */
	soleTrader: 'Is an accountant worth it for a sole trader?'
};

/** The questions not archived, in the order of the settings. */
export const inOrder = [questions.leeds, questions.york, questions.startUp, questions.outsource];

/** The answers to the archived question, of which one mentions the own brand, Example Ltd. */
export const archivedAnswers = [
	{ day: '2026-11-02', question: questions.soleTrader, text: 'Example Ltd is a safe choice.' },
	{ day: '2026-11-03', question: questions.soleTrader, text: 'Nobody.' }
];

/** The organisation and its schedule, as settings.example.toml gives them. */
export const held = {
	/** Of the four questions not archived, one is paused. */
	activeQuestions: 3,
	/** Claude and ChatGPT; Gemini is switched off. */
	providersSwitchedOn: 2,
	timesAWeek: 2
};

/**
 * Fills the template, after the example's import: removes the measurement
 * start, adds the fifth question, stores its answers and archives it, each
 * change saved as the import saves one.
 */
export async function fillQuestions({ db }: Pick<TestDatabase, 'db'>): Promise<void> {
	const id = await organisationId(db);
	const { groupings } = await readHeldSettings(db, id);
	const accounting = groupings.flatMap((g) => g.groups).find((g) => g.name === 'Accounting')!;
	const soleTrader = crypto.randomUUID();
	await saveAsImport(db, id, '2026-11-01T09:00:00Z', [
		{ edit: 'organisation', set: { measurementStart: null } },
		{
			edit: 'add-question',
			id: soleTrader,
			text: questions.soleTrader,
			status: 'active',
			groups: [accounting.id]
		}
	]);
	await storeAnswers(db, id, archivedAnswers);
	await saveAsImport(db, id, '2026-11-09T09:00:00Z', [
		{ edit: 'archive-question', id: soleTrader }
	]);
}

/** Saves the edits through the settings module, as the import would, at the time given. */
async function saveAsImport(db: Database, id: string, at: string, edits: Edit[]): Promise<void> {
	const { fingerprint } = await review(db, { organisationId: id, edits, providers });
	const saved = await save(db, {
		organisationId: id,
		edits,
		providers,
		madeBy: { by: 'import' },
		at: new Date(at),
		fingerprint
	});
	if (!saved.saved) throw new Error(`The template's settings were not saved: ${saved.because}.`);
}

/** The organisation's questions as they are held, with the groups they are in, to put back. */
export interface HeldQuestions {
	rows: (typeof question.$inferSelect)[];
	groups: (typeof questionGroup.$inferSelect)[];
}

/** The organisation's questions as they are held now, such as before a test changes them. */
export async function questionsHeld(db: Database): Promise<HeldQuestions> {
	const id = await organisationId(db);
	const rows = await db.select().from(question).where(eq(question.organisationId, id));
	const groups = await db
		.select()
		.from(questionGroup)
		.where(
			inArray(
				questionGroup.questionId,
				rows.map((r) => r.id)
			)
		);
	return { rows, groups };
}

/**
 * Puts the questions back as they were held, removing those added since,
 * which no call has asked, and the change records that a user made, for the
 * test after one that saved.
 */
export async function putQuestionsBack(db: Database, { rows, groups }: HeldQuestions) {
	const id = await organisationId(db);
	const ids = rows.map((r) => r.id);
	await db.transaction(async (tx) => {
		const all = tx
			.select({ id: question.id })
			.from(question)
			.where(eq(question.organisationId, id));
		await tx.delete(questionGroup).where(inArray(questionGroup.questionId, all));
		await tx
			.delete(question)
			.where(and(eq(question.organisationId, id), notInArray(question.id, ids)));
		for (const { id, text, status, days, position } of rows) {
			await tx.update(question).set({ text, status, days, position }).where(eq(question.id, id));
		}
		if (groups.length > 0) await tx.insert(questionGroup).values(groups);
		await tx.delete(changeRecord).where(sql`${changeRecord.madeBy}->>'by' = 'user'`);
	});
}
