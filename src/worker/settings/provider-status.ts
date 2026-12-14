// What a provider's card in Settings says of the provider beside its
// settings: the model it last reported, and its latest test call. Neither is a
// setting, so neither is in the settings module's settings, nor in the
// settings file.
import { and, eq } from 'drizzle-orm';
import type { Executor } from '#lib/server/db/index.ts';
import { providerSetting } from '#lib/server/db/schema.ts';

export interface ProviderStatus {
	/** The model the provider last reported answering with in a run, or null before its first answer. */
	reportedModel: string | null;
	/** When a test call last tested it, as Settings saved its settings, and the model that answered; null if none has. */
	tested: { at: Date; modelThatAnswered: string } | null;
}

/** A provider that a test call has tested, with the model that answered. */
export interface Tested {
	provider: string;
	modelThatAnswered: string;
}

/** The status of each provider the organisation has added, by the settings' name for it. */
export async function readProviderStatus(
	db: Executor,
	organisationId: string
): Promise<Record<string, ProviderStatus>> {
	const rows = await db
		.select({
			provider: providerSetting.provider,
			reportedModel: providerSetting.reportedModel,
			testedAt: providerSetting.testedAt,
			modelThatAnsweredTest: providerSetting.modelThatAnsweredTest
		})
		.from(providerSetting)
		.where(eq(providerSetting.organisationId, organisationId));
	return Object.fromEntries(
		rows.map(({ provider, reportedModel, testedAt, modelThatAnsweredTest }) => [
			provider,
			{
				reportedModel,
				tested:
					testedAt && modelThatAnsweredTest
						? { at: testedAt, modelThatAnswered: modelThatAnsweredTest }
						: null
			}
		])
	);
}

/** Stores that the providers were tested at the time, each with the model that answered. */
export async function storeTested(
	tx: Executor,
	organisationId: string,
	at: Date,
	tested: Tested[]
): Promise<void> {
	for (const { provider, modelThatAnswered } of tested) {
		await tx
			.update(providerSetting)
			.set({ testedAt: at, modelThatAnsweredTest: modelThatAnswered })
			.where(
				and(
					eq(providerSetting.organisationId, organisationId),
					eq(providerSetting.provider, provider)
				)
			);
	}
}
