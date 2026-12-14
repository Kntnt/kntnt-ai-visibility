// Reads and writes an organisation's settings in the database.
import { and, asc, eq, inArray, isNotNull, ne, notInArray } from 'drizzle-orm';
import type { Executor } from '#lib/server/db/index.ts';
import {
	domain,
	group,
	grouping,
	organisation,
	providerSetting,
	question,
	questionGroup,
	schedule,
	trackedBrand
} from '#lib/server/db/schema.ts';
import { placeQuestions } from './days.ts';
import { normalised, type Settings } from './settings.ts';

/**
 * The settings of the organisation with the slug, as the database holds them,
 * in the order of the settings, archived questions included. Undefined if
 * there is no such organisation, or if no settings have been imported for it.
 */
export async function readSettings(db: Executor, slug: string): Promise<Settings | undefined> {
	const [org] = await db.select().from(organisation).where(eq(organisation.slug, slug));
	if (!org) return undefined;
	const [scheduled] = await db.select().from(schedule).where(eq(schedule.organisationId, org.id));
	if (!scheduled) return undefined;

	const providers = await db
		.select()
		.from(providerSetting)
		.where(eq(providerSetting.organisationId, org.id))
		.orderBy(asc(providerSetting.position));

	const groups = await db
		.select({ id: group.id, name: group.name, grouping: grouping.name })
		.from(grouping)
		.leftJoin(group, eq(group.groupingId, grouping.id))
		.where(eq(grouping.organisationId, org.id))
		.orderBy(asc(grouping.position), asc(group.position));
	const groupings = new Map<string, string[]>();
	const groupName = new Map<string, string>();
	for (const g of groups) {
		const names = groupings.get(g.grouping) ?? [];
		groupings.set(g.grouping, names);
		if (g.id !== null && g.name !== null) {
			names.push(g.name);
			groupName.set(g.id, g.name);
		}
	}

	const brands = await db
		.select()
		.from(trackedBrand)
		.where(eq(trackedBrand.organisationId, org.id))
		.orderBy(asc(trackedBrand.position));
	const domains =
		brands.length === 0
			? []
			: await db
					.select()
					.from(domain)
					.where(
						inArray(
							domain.trackedBrandId,
							brands.map((c) => c.id)
						)
					);

	const questions = await db
		.select()
		.from(question)
		.where(eq(question.organisationId, org.id))
		.orderBy(asc(question.position));
	const memberships =
		questions.length === 0
			? []
			: await db
					.select()
					.from(questionGroup)
					.where(
						inArray(
							questionGroup.questionId,
							questions.map((q) => q.id)
						)
					);

	return normalised({
		organisation: {
			slug: org.slug,
			name: org.name,
			timeZone: org.timeZone,
			endings: org.endings,
			measurementStart: org.measurementStart
		},
		schedule: { timesAWeek: scheduled.timesAWeek, timeOfDay: scheduled.timeOfDay.slice(0, 5) },
		providers: providers.map((p) => ({
			provider: p.provider,
			switchedOn: p.switchedOn,
			model: p.model,
			effort: p.effort,
			webSearch: p.webSearch,
			country: p.country,
			longestAnswer: p.longestAnswer
		})),
		groupings: [...groupings].map(([name, groups]) => ({ name, groups })),
		trackedBrands: brands.map((c) => ({
			name: c.name,
			own: c.own,
			nameVariants: c.nameVariants,
			domains: domains
				.filter((d) => d.trackedBrandId === c.id)
				.map((d) => ({ name: d.name, pattern: d.pattern }))
		})),
		questions: questions.map((q) => ({
			text: q.text,
			status: q.status,
			groups: memberships
				.filter((m) => m.questionId === q.id)
				.map((m) => groupName.get(m.groupId))
				.filter((name) => name !== undefined)
		}))
	});
}

/**
 * Makes the database hold the settings for the organisation, which must
 * exist, in their order. Every question the organisation has had must be
 * among them, the archived ones too, since questions are never removed.
 */
export async function writeSettings(
	tx: Executor,
	organisationId: string,
	settings: Settings
): Promise<void> {
	const { name, timeZone, endings, measurementStart } = settings.organisation;
	await tx
		.update(organisation)
		.set({ name, timeZone, endings, measurementStart })
		.where(eq(organisation.id, organisationId));

	await tx
		.insert(schedule)
		.values({ organisationId, ...settings.schedule })
		.onConflictDoUpdate({ target: schedule.organisationId, set: settings.schedule });

	for (const [position, p] of settings.providers.entries()) {
		await tx
			.insert(providerSetting)
			.values({ organisationId, ...p, position })
			.onConflictDoUpdate({
				target: [providerSetting.organisationId, providerSetting.provider],
				set: { ...p, position }
			});
	}

	const groupIds = await writeGroupings(tx, organisationId, settings);
	await writeTrackedBrands(tx, organisationId, settings);
	await writeQuestions(tx, organisationId, settings, groupIds);
	await writeDays(tx, organisationId, settings.schedule.timesAWeek);
}

/** Writes the groupings and their groups, and returns each group's ids by its name. */
async function writeGroupings(tx: Executor, organisationId: string, settings: Settings) {
	const names = settings.groupings.map((g) => g.name);
	await tx
		.delete(grouping)
		.where(
			and(
				eq(grouping.organisationId, organisationId),
				names.length > 0 ? notInArray(grouping.name, names) : undefined
			)
		);

	const groupIds = new Map<string, { groupId: string; groupingId: string }>();
	for (const [position, g] of settings.groupings.entries()) {
		const [{ id: groupingId }] = await tx
			.insert(grouping)
			.values({ organisationId, name: g.name, position })
			.onConflictDoUpdate({
				target: [grouping.organisationId, grouping.name],
				set: { position }
			})
			.returning({ id: grouping.id });
		await tx
			.delete(group)
			.where(and(eq(group.groupingId, groupingId), notInArray(group.name, g.groups)));
		for (const [position, name] of g.groups.entries()) {
			const [{ id: groupId }] = await tx
				.insert(group)
				.values({ groupingId, name, position })
				.onConflictDoUpdate({ target: [group.groupingId, group.name], set: { position } })
				.returning({ id: group.id });
			groupIds.set(name, { groupId, groupingId });
		}
	}
	return groupIds;
}

async function writeTrackedBrands(tx: Executor, organisationId: string, settings: Settings) {
	const names = settings.trackedBrands.map((c) => c.name);
	await tx
		.delete(trackedBrand)
		.where(
			and(
				eq(trackedBrand.organisationId, organisationId),
				names.length > 0 ? notInArray(trackedBrand.name, names) : undefined
			)
		);
	// No brand is the own brand for a moment, so that another can become it.
	await tx
		.update(trackedBrand)
		.set({ own: false })
		.where(eq(trackedBrand.organisationId, organisationId));

	for (const [position, c] of settings.trackedBrands.entries()) {
		const values = { name: c.name, own: c.own, nameVariants: c.nameVariants, position };
		const [{ id: trackedBrandId }] = await tx
			.insert(trackedBrand)
			.values({ organisationId, ...values })
			.onConflictDoUpdate({
				target: [trackedBrand.organisationId, trackedBrand.name],
				set: values
			})
			.returning({ id: trackedBrand.id });
		const domains = c.domains.map((d) => d.name);
		await tx
			.delete(domain)
			.where(
				and(
					eq(domain.trackedBrandId, trackedBrandId),
					domains.length > 0 ? notInArray(domain.name, domains) : undefined
				)
			);
		for (const d of c.domains) {
			await tx
				.insert(domain)
				.values({ trackedBrandId, ...d })
				.onConflictDoUpdate({
					target: [domain.trackedBrandId, domain.name],
					set: { pattern: d.pattern }
				});
		}
	}
}

async function writeQuestions(
	tx: Executor,
	organisationId: string,
	settings: Settings,
	groupIds: Map<string, { groupId: string; groupingId: string }>
) {
	for (const [position, q] of settings.questions.entries()) {
		const [{ id: questionId }] = await tx
			.insert(question)
			.values({ organisationId, text: q.text, status: q.status, position })
			.onConflictDoUpdate({
				target: [question.organisationId, question.text],
				set: { status: q.status, position }
			})
			.returning({ id: question.id });
		await tx.delete(questionGroup).where(eq(questionGroup.questionId, questionId));
		const memberships = q.groups.map((name) => ({ questionId, ...groupIds.get(name)! }));
		if (memberships.length > 0) await tx.insert(questionGroup).values(memberships);
	}
}

/**
 * Gives each question its days of the week. The questions that have days keep
 * them, and the new ones are placed beside them; an archived question loses its
 * days. When the times a week change, every question's days are worked out
 * again, as for new questions.
 */
async function writeDays(tx: Executor, organisationId: string, timesAWeek: number) {
	await tx
		.update(question)
		.set({ days: null })
		.where(
			and(
				eq(question.organisationId, organisationId),
				eq(question.status, 'archived'),
				isNotNull(question.days)
			)
		);

	// The active and paused questions, which keep their days.
	const questions = await tx
		.select({ id: question.id, days: question.days })
		.from(question)
		.where(and(eq(question.organisationId, organisationId), ne(question.status, 'archived')))
		.orderBy(asc(question.text));
	// Days for another number of times a week are all worked out again.
	const timesChanged = questions.some((q) => q.days !== null && q.days.length !== timesAWeek);
	const placed = timesChanged ? [] : questions.flatMap((q) => (q.days ? [q.days] : []));
	const unplaced = timesChanged ? questions : questions.filter((q) => q.days === null);

	const days = placeQuestions(timesAWeek, placed, unplaced.length);
	for (const [i, q] of unplaced.entries()) {
		await tx.update(question).set({ days: days[i] }).where(eq(question.id, q.id));
	}
}
