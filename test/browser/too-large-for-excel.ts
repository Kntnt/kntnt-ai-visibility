import { eq } from 'drizzle-orm';
import { organisation } from '#lib/server/db/schema.ts';
import { storeAnswersTooLargeForExcel } from '../answers.ts';
import type { TestDatabase } from '../database.ts';
import { organisationId } from './destinations.ts';

// The template `too-large-for-excel`: the example organisation, with no
// measurement start, so that every answer counts, and on one day so many
// long answers that a file of them in Excel would take more of the server's
// memory than the tool allows, for the test of the Download menu's refusal.

/** The day of the answers. */
export const day = '2026-03-02';

/** Fills the template: the answers, once the measurement start is gone. */
export async function fillTooLargeForExcel({ db }: Pick<TestDatabase, 'db'>): Promise<void> {
	const id = await organisationId(db);
	await db.update(organisation).set({ measurementStart: null }).where(eq(organisation.id, id));
	await storeAnswersTooLargeForExcel(db, id, day);
}
