// What an organisation's settings still lack before the tool measures
// anything, which the Overview's note lists: the schedule, a provider
// switched on with a key that a call can be made with, the own brand and an
// active question. An installation that `link` set up lacks them all.
import { and, eq } from 'drizzle-orm';
import type { Executor } from '#lib/server/db/index.ts';
import { providerSetting, question, schedule, trackedBrand } from '#lib/server/db/schema.ts';
import { hasUsableKey, readKeyStatus, type KeySource } from '../keys.ts';

/** Something the settings lack, which the Overview's note lists. */
export type Missing = 'schedule' | 'provider' | 'own-brand' | 'question';

/**
 * What the organisation's settings lack, in the order of Settings' sections,
 * with the keys from `.env` or the database, as a call would be made with
 * them. None where the tool has what it needs.
 */
export async function readMissing(
	db: Executor,
	organisationId: string,
	keys: KeySource
): Promise<Missing[]> {
	const scheduled = await db
		.select({ id: schedule.organisationId })
		.from(schedule)
		.where(eq(schedule.organisationId, organisationId));
	const switchedOn = await db
		.select({ provider: providerSetting.provider })
		.from(providerSetting)
		.where(
			and(eq(providerSetting.organisationId, organisationId), eq(providerSetting.switchedOn, true))
		);
	const keyStatus = await readKeyStatus(
		db,
		organisationId,
		keys,
		switchedOn.map(({ provider }) => provider)
	);
	const own = await db
		.select({ id: trackedBrand.id })
		.from(trackedBrand)
		.where(and(eq(trackedBrand.organisationId, organisationId), eq(trackedBrand.own, true)));
	const active = await db
		.select({ id: question.id })
		.from(question)
		.where(and(eq(question.organisationId, organisationId), eq(question.status, 'active')))
		.limit(1);
	const has: Record<Missing, boolean> = {
		schedule: scheduled.length > 0,
		provider: Object.values(keyStatus).some(hasUsableKey),
		'own-brand': own.length > 0,
		question: active.length > 0
	};
	return (Object.keys(has) as Missing[]).filter((missing) => !has[missing]);
}
