// The delivery format, which a receiver reads and the README documents. Each
// delivery is one JSON document, which begins with the format's version, why
// it is sent and the organisation it is of.
import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, gt, inArray, sql, type SQL } from 'drizzle-orm';
import type { SourceReference } from '#lib/analysis/index.ts';
import { changeForCommands, type MadeBy, type RecordedChange } from '#lib/change-records.ts';
import { recordedChange, recordedChangeColumns } from '#lib/server/change-records.ts';
import type { Database, Executor } from '#lib/server/db/index.ts';
import type { FinishReason } from '#lib/server/db/collection.schema.ts';
import {
	answer,
	call,
	changeRecord,
	domain,
	hit,
	organisation,
	run,
	trackedBrand,
	type QuestionStatus
} from '#lib/server/db/schema.ts';
import { allDailyCounts, type DailyCount } from '#lib/server/metrics.ts';
import { readHeldSettings } from '../settings/held.ts';
import type { Delivery } from './send.ts';

/** The version of the delivery format, which changes when a receiver would read a delivery otherwise. */
export const formatVersion = 1;

/**
 * Why a delivery is sent: `day` for a day sent for the first time,
 * `revision` for a day sent again since its hits or counts changed, `again`
 * for a day sent again on request, or `test` for a test delivery, which holds
 * no data.
 */
export type DeliveryKind = 'day' | 'revision' | 'again' | 'test';

/** The organisation, as a delivery gives it. */
export interface DeliveredOrganisation {
	slug: string;
	name: string;
	timeZone: string;
	/** The first day whose answers count, as `YYYY-MM-DD`, or null where there is none. */
	measurementStart: string | null;
}

/** What every delivery begins with. */
export interface Envelope {
	version: typeof formatVersion;
	kind: DeliveryKind;
	organisation: DeliveredOrganisation;
}

/** The organisation, as a delivery gives it, as it is now. */
export async function deliveredOrganisation(
	db: Executor,
	organisationId: string
): Promise<DeliveredOrganisation> {
	const [found] = await db
		.select({
			slug: organisation.slug,
			name: organisation.name,
			timeZone: organisation.timeZone,
			measurementStart: organisation.measurementStart
		})
		.from(organisation)
		.where(eq(organisation.id, organisationId));
	if (!found) throw new Error(`No organisation has the id ${organisationId}.`);
	return { ...found, measurementStart: found.measurementStart ?? null };
}

/**
 * A test delivery, of the kind `test`, which holds no data: only what every
 * delivery begins with. Each has an id of its own.
 */
export function testDelivery(organisation: DeliveredOrganisation): Delivery {
	const body: Envelope = { version: formatVersion, kind: 'test', organisation };
	return { id: randomUUID(), body: JSON.stringify(body) };
}

/**
 * The settings, as a delivery gives them, each item with its id, as they
 * are when it is sent, so that a receiver can name and group what it counts,
 * and a renamed item keeps its id. Each list is in the order of the settings,
 * the tracked brands with the own brand first.
 */
export interface DeliveredSettings {
	trackedBrands: {
		id: string;
		name: string;
		own: boolean;
		nameVariants: string[];
		/** Each with the pattern, a regular expression, that decides which addresses at it are citations. */
		domains: { id: string; name: string; pattern: string }[];
	}[];
	groupings: { id: string; name: string; groups: { id: string; name: string }[] }[];
	/** The questions, whatever their status, each with the ids of the groups it is in, one at most of each grouping. */
	questions: { id: string; text: string; status: QuestionStatus; groups: string[] }[];
}

/** A day's delivery, which gives the day's data. */
export interface DayDelivery extends Envelope {
	kind: Exclude<DeliveryKind, 'test'>;
	/** As `YYYY-MM-DD`, in the organisation's time zone. */
	day: string;
	/** What caused it, in a revision only. */
	causes?: RevisionCauses;
	settings: DeliveredSettings;
	/**
	 * The day's daily counts, as the daily counts file gives them, from the
	 * same function: for each provider and question with answers counted, a
	 * row of each tracked brand, by their ids.
	 */
	dailyCounts: Omit<DailyCount, 'day'>[];
	/** The change records made on the day, in its time zone, in the order they were made. */
	changeRecords: DeliveredChangeRecord[];
	/**
	 * Every answer of the day, counted or not, oldest first, unless the
	 * destination leaves them out, when the delivery has none.
	 */
	answers?: DeliveredAnswer[];
}

/**
 * What caused a revision: the change records made since the day was last
 * sent, of the kinds that can change its hits or daily counts, and whether
 * the version of the rules for a hit has changed since. A receiver can tell
 * from them why its data changed.
 */
export interface RevisionCauses {
	/** In the order they were made. */
	changeRecords: DeliveredChangeRecord[];
	rulesChanged: boolean;
}

/**
 * Why a day is delivered: `day` for the first time, `again` on request, or
 * `revision`, with its causes, since its hits or daily counts changed.
 */
export type DayKind = { kind: 'day' | 'again' } | { kind: 'revision'; causes: RevisionCauses };

/**
 * An answer, as a delivery gives it, with what it was asked with and the
 * hits stored for it, but never the provider's raw responses.
 */
export interface DeliveredAnswer {
	id: string;
	callId: string;
	questionId: string;
	/** How its run was started. */
	trigger: 'schedule' | 'hand';
	/** When it was asked, as an ISO 8601 timestamp in UTC. */
	askedAt: string;
	/** The provider's name in the settings, such as `claude`. */
	provider: string;
	modelAskedFor: string;
	modelThatAnswered: string;
	settings: {
		effort: string;
		webSearch: boolean;
		/** The country its web search acted from, if one was set. */
		country: string | null;
		/** The longest answer allowed, in tokens. */
		longestAnswer: number;
	};
	/** The question's text as its call asked it, which a later correction doesn't change. */
	askedAs: string;
	text: string;
	/** In the order the provider gave them, each with the address a redirect led to, where one was followed. */
	sourceReferences: SourceReference[];
	/** Why it ended. */
	finishReason: FinishReason;
	/** Whether it counts, that is, whether its day is on or after the measurement start. */
	counts: boolean;
	/**
	 * Its hits, by the ids of the tracked brands and domains: brand by brand,
	 * in the order of the settings with the own brand first, each brand's
	 * mentions by name variant, and then its citations, by domain and address.
	 */
	hits: DeliveredHit[];
}

/** A hit, as a delivery gives it: a mention, by tracked brand and name variant, or a citation, by tracked brand, domain and address. */
export type DeliveredHit =
	| { kind: 'mention'; trackedBrandId: string; nameVariant: string }
	| { kind: 'citation'; trackedBrandId: string; domainId: string; address: string };

/**
 * A change record, as a delivery gives it: when it was made and who made it,
 * its data, or from before release 0.4.0 its description, and its words in
 * English, as the commands print them.
 */
export type DeliveredChangeRecord = RecordedChange & {
	/** As an ISO 8601 timestamp in UTC. */
	recordedAt: string;
	/** Who made it, or null for a record from before release 0.4.0, which says nothing of it. */
	madeBy: MadeBy | null;
	words: string;
};

/**
 * The delivery of a day of the organisation, of the kind given, as it is to
 * be sent now, with the day's answers, or without them, all read in one
 * snapshot, so that its counts, answers and settings agree.
 */
export async function dayDelivery(
	db: Database,
	{
		organisationId,
		day,
		answers,
		...why
	}: { organisationId: string; day: string; answers: boolean } & DayKind
): Promise<DayDelivery> {
	const read = await db.transaction(
		async (tx) => {
			const organisation = await deliveredOrganisation(tx, organisationId);
			const { measurementStart } = organisation;
			return {
				organisation,
				settings: await deliveredSettings(tx, organisationId),
				dailyCounts: await dailyCountsOf(tx, organisationId, day),
				changeRecords: await changeRecordsOf(tx, organisationId, day),
				answers: answers
					? await answersOf(
							tx,
							organisationId,
							day,
							measurementStart === null || day >= measurementStart
						)
					: undefined
			};
		},
		{ isolationLevel: 'repeatable read', accessMode: 'read only' }
	);
	return {
		version: formatVersion,
		kind: why.kind,
		organisation: read.organisation,
		day,
		...(why.kind === 'revision' && { causes: why.causes }),
		settings: read.settings,
		dailyCounts: read.dailyCounts,
		changeRecords: read.changeRecords,
		...(read.answers && { answers: read.answers })
	};
}

/** Every answer of the organisation's day, oldest first, with its hits; all count, or none does. */
async function answersOf(
	tx: Executor,
	organisationId: string,
	day: string,
	counts: boolean
): Promise<DeliveredAnswer[]> {
	const rows = await tx
		.select({
			id: answer.id,
			callId: call.id,
			questionId: call.questionId,
			trigger: run.trigger,
			askedAt: answer.askedAt,
			provider: call.provider,
			modelAskedFor: answer.modelAskedFor,
			modelThatAnswered: answer.modelThatAnswered,
			effort: answer.effort,
			webSearch: answer.webSearch,
			country: answer.country,
			longestAnswer: answer.longestAnswer,
			askedAs: call.questionText,
			text: answer.text,
			sourceReferences: answer.sourceReferences,
			finishReason: answer.finishReason
		})
		.from(answer)
		.innerJoin(call, eq(call.id, answer.callId))
		.innerJoin(run, eq(run.id, call.runId))
		.where(and(eq(run.organisationId, organisationId), eq(run.day, day)))
		.orderBy(asc(answer.askedAt), asc(answer.id));
	const hits = await hitsOf(
		tx,
		rows.map(({ id }) => id)
	);
	return rows.map(
		({ askedAt, effort, webSearch, country, longestAnswer, ...row }): DeliveredAnswer => ({
			...row,
			askedAt: askedAt.toISOString(),
			settings: { effort, webSearch, country, longestAnswer },
			counts,
			hits: hits.get(row.id) ?? []
		})
	);
}

/** The hits stored for the answers, by answer, in the order a delivery gives them. */
async function hitsOf(tx: Executor, answerIds: string[]): Promise<Map<string, DeliveredHit[]>> {
	const byAnswer = new Map<string, DeliveredHit[]>();
	if (answerIds.length === 0) return byAnswer;
	const rows = await tx
		.select({
			answerId: hit.answerId,
			kind: hit.kind,
			trackedBrandId: hit.trackedBrandId,
			nameVariant: hit.nameVariant,
			domainId: hit.domainId,
			address: hit.address
		})
		.from(hit)
		.innerJoin(trackedBrand, eq(trackedBrand.id, hit.trackedBrandId))
		.leftJoin(domain, eq(domain.id, hit.domainId))
		.where(inArray(hit.answerId, answerIds))
		.orderBy(
			desc(trackedBrand.own),
			asc(trackedBrand.position),
			// Mentions first, as the kinds are declared.
			asc(hit.kind),
			asc(hit.nameVariant),
			asc(domain.position),
			asc(hit.address)
		);
	for (const { answerId, kind, trackedBrandId, nameVariant, domainId, address } of rows) {
		const of = byAnswer.get(answerId) ?? [];
		byAnswer.set(answerId, of);
		of.push(
			kind === 'mention'
				? { kind, trackedBrandId, nameVariant: nameVariant! }
				: { kind, trackedBrandId, domainId: domainId!, address: address! }
		);
	}
	return byAnswer;
}

/** The change records the organisation made on the day, in its time zone, in the order they were made. */
function changeRecordsOf(
	db: Executor,
	organisationId: string,
	day: string
): Promise<DeliveredChangeRecord[]> {
	return deliveredChangeRecords(
		db,
		organisationId,
		sql`(${changeRecord.recordedAt} at time zone ${organisation.timeZone})::date = ${day}`
	);
}

/**
 * The change records the organisation made after the one of the number, or
 * all where none is given, in the order they were made.
 */
export function changeRecordsAfter(
	db: Executor,
	organisationId: string,
	number: number | null
): Promise<DeliveredChangeRecord[]> {
	return deliveredChangeRecords(
		db,
		organisationId,
		number === null ? undefined : gt(changeRecord.number, number)
	);
}

/** The organisation's change records that meet the condition, as a delivery gives them, in the order they were made. */
async function deliveredChangeRecords(
	db: Executor,
	organisationId: string,
	condition: SQL | undefined
): Promise<DeliveredChangeRecord[]> {
	const records = await db
		.select({
			recordedAt: changeRecord.recordedAt,
			madeBy: changeRecord.madeBy,
			...recordedChangeColumns
		})
		.from(changeRecord)
		.innerJoin(organisation, eq(organisation.id, changeRecord.organisationId))
		.where(and(eq(changeRecord.organisationId, organisationId), condition))
		.orderBy(asc(changeRecord.recordedAt), asc(changeRecord.number));
	return records.map(({ recordedAt, madeBy, ...stored }) => {
		const record = recordedChange(stored);
		return {
			recordedAt: recordedAt.toISOString(),
			madeBy,
			...record,
			words: changeForCommands(record)
		};
	});
}

/** The daily counts of the organisation's day, with no filters, read in the transaction given. */
async function dailyCountsOf(
	tx: Executor,
	organisationId: string,
	day: string
): Promise<Omit<DailyCount, 'day'>[]> {
	const rows = await allDailyCounts(tx, { organisationId, period: { first: day, last: day } });
	// Every row is of the day, which the delivery gives once.
	return rows.map(
		({ provider, questionId, trackedBrandId, answers, mentions, citations, exposures }) => ({
			provider,
			questionId,
			trackedBrandId,
			answers,
			mentions,
			citations,
			exposures
		})
	);
}

/** The organisation's settings, as a delivery gives them, as they are now. */
async function deliveredSettings(db: Executor, organisationId: string): Promise<DeliveredSettings> {
	const { trackedBrands, groupings, questions } = await readHeldSettings(db, organisationId);
	return {
		trackedBrands: [...trackedBrands]
			.sort((a, b) => Number(b.own) - Number(a.own))
			.map(({ id, name, own, nameVariants, domains }) => ({
				id,
				name,
				own,
				nameVariants,
				domains
			})),
		groupings,
		questions: questions.map(({ id, text, status, groups }) => ({
			id,
			text,
			status,
			groups: groupings.flatMap(({ id }) => groups[id] ?? [])
		}))
	};
}
