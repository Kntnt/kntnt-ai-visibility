// Reads an organisation's settings from the database, by name, as a settings
// file gives them. The settings module (`review-and-save.ts`) writes them.
import { asc, eq, inArray } from 'drizzle-orm';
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
							brands.map((brand) => brand.id)
						)
					)
					.orderBy(asc(domain.position));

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
		trackedBrands: brands.map((brand) => ({
			name: brand.name,
			own: brand.own,
			nameVariants: brand.nameVariants,
			domains: domains
				.filter((d) => d.trackedBrandId === brand.id)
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
