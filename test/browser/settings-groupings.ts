import { and, eq, inArray, notInArray, sql } from 'drizzle-orm';
import type { Database } from '#lib/server/db/index.ts';
import {
	changeRecord,
	group,
	grouping,
	organisation,
	question,
	questionGroup
} from '#lib/server/db/schema.ts';
import { storeAnswers } from '../answers.ts';
import type { TestDatabase } from '../database.ts';
import { organisationId } from './draft.ts';

// The settings that the browser tests of Settings' groupings, and of the
// questions put in their groups, start from, in the template
// `settings-groupings`: the example organisation, imported from
// settings.example.toml, with its administrator, and with no measurement
// start, so that every answer counts, and a few answers in November 2026.
// Each test puts the groupings back with `putGroupingsBack`, so that the next
// starts from the same.
//
// A test's expected figures come from this description, not from the
// settings module.

/** The groupings and their groups, in the order of the settings. */
export const groupings = {
	Area: ['Accounting', 'Payroll'],
	Place: ['Leeds', 'York']
};

/** The questions, by their texts. */
export const questions = {
	/** Active, in Accounting and Leeds. */
	leeds: 'Which accounting firm in Leeds is best for a small business?',
	/** Active, in Payroll and York. */
	york: 'Who can run the payroll for a café with ten staff in York?',
	/** Active, in Accounting. */
	startUp: 'How do I choose an accountant for a new limited company?',
	/** Paused, in Payroll. */
	outsource: 'What does it cost to outsource payroll in the UK?'
};

/**
 * The answers, from Claude, in November 2026: two to the Leeds question, of
 * which one mentions the own brand, Example Ltd, and three to the York
 * question, of which one does.
 */
export const answers = [
	{ day: '2026-11-02', question: questions.leeds, text: 'Example Ltd is a safe choice.' },
	{ day: '2026-11-03', question: questions.leeds, text: 'Nobody.' },
	{ day: '2026-11-04', question: questions.york, text: 'Example Ltd runs payroll.' },
	{ day: '2026-11-05', question: questions.york, text: 'Nobody.' },
	{ day: '2026-11-06', question: questions.york, text: 'Nobody.' }
];

/** Fills the template, after the example's import: removes the measurement start, and stores the answers. */
export async function fillGroupings({ db }: Pick<TestDatabase, 'db'>): Promise<void> {
	const id = await organisationId(db);
	await db.update(organisation).set({ measurementStart: null }).where(eq(organisation.id, id));
	await storeAnswers(db, id, answers);
}

/** The organisation's groupings as they are held, with their groups, and the questions and the groups they are in, to put back. */
export interface HeldGroupings {
	questions: (typeof question.$inferSelect)[];
	groupings: (typeof grouping.$inferSelect)[];
	groups: (typeof group.$inferSelect)[];
	questionGroups: (typeof questionGroup.$inferSelect)[];
}

/** The organisation's groupings as they are held now, such as before a test changes them. */
export async function groupingsHeld(db: Database): Promise<HeldGroupings> {
	const id = await organisationId(db);
	const groupings = await db.select().from(grouping).where(eq(grouping.organisationId, id));
	const ids = groupings.map((g) => g.id);
	return {
		questions: await db.select().from(question).where(eq(question.organisationId, id)),
		groupings,
		groups: await db.select().from(group).where(inArray(group.groupingId, ids)),
		questionGroups: await db
			.select()
			.from(questionGroup)
			.where(inArray(questionGroup.groupingId, ids))
	};
}

/**
 * Puts the groupings, their groups, the questions and the groups they are in
 * back as they were held, removing those added since, of which no call has
 * asked a question, and the change records that a user made, for the test
 * after one that saved.
 */
export async function putGroupingsBack(db: Database, held: HeldGroupings): Promise<void> {
	const id = await organisationId(db);
	await db.transaction(async (tx) => {
		const ofOrganisation = eq(question.organisationId, id);
		const questions = tx.select({ id: question.id }).from(question).where(ofOrganisation);
		await tx.delete(questionGroup).where(inArray(questionGroup.questionId, questions));
		const ids = held.questions.map((q) => q.id);
		await tx.delete(question).where(and(ofOrganisation, notInArray(question.id, ids)));
		for (const { id, text, status, days, position } of held.questions) {
			await tx.update(question).set({ text, status, days, position }).where(eq(question.id, id));
		}
		await tx.delete(grouping).where(eq(grouping.organisationId, id));
		await tx.insert(grouping).values(held.groupings);
		await tx.insert(group).values(held.groups);
		await tx.insert(questionGroup).values(held.questionGroups);
		await tx.delete(changeRecord).where(sql`${changeRecord.madeBy}->>'by' = 'user'`);
	});
}

/** The ids of the questions, by their texts. */
export async function questionIds(db: Database): Promise<Record<string, string>> {
	const rows = await db
		.select({ id: question.id, text: question.text })
		.from(question)
		.where(eq(question.organisationId, await organisationId(db)));
	return Object.fromEntries(rows.map(({ id, text }) => [text, id]));
}
