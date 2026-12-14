import { eq, inArray } from 'drizzle-orm';
import type { Database } from '#lib/server/db/index.ts';
import {
	changeRecord,
	grouping,
	organisation,
	providerSetting,
	question,
	questionGroup,
	schedule,
	trackedBrand
} from '#lib/server/db/schema.ts';

// The settings that the browser tests of the Overview's note start from, in
// the template `no-settings`: Example Ltd, made by the set-up page, with no
// other settings, as `link` leaves an installation. Each test puts back what
// it saved with `putBack`, so that the next starts from no settings again.

/** Takes away every setting that Settings saved, and its change records, so that only the organisation is left. */
export async function putBack(db: Database): Promise<void> {
	const [{ id }] = await db.select({ id: organisation.id }).from(organisation);
	await db.transaction(async (tx) => {
		const questions = tx
			.select({ id: question.id })
			.from(question)
			.where(eq(question.organisationId, id));
		await tx.delete(questionGroup).where(inArray(questionGroup.questionId, questions));
		await tx.delete(question).where(eq(question.organisationId, id));
		await tx.delete(grouping).where(eq(grouping.organisationId, id));
		await tx.delete(trackedBrand).where(eq(trackedBrand.organisationId, id));
		await tx.delete(providerSetting).where(eq(providerSetting.organisationId, id));
		await tx.delete(schedule).where(eq(schedule.organisationId, id));
		await tx.delete(changeRecord).where(eq(changeRecord.organisationId, id));
	});
}
