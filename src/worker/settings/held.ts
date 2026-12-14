// An organisation's settings in the database, each item by its id: read as
// the settings module knows them, and written as a save changes them.
import { and, asc, eq, inArray, isNotNull, ne } from 'drizzle-orm';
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
import { changedFields } from './lists.ts';
import type { HeldQuestion, HeldSettings, OrganisationValues } from '#lib/settings/edits.ts';

/**
 * The settings of the organisation, which must exist, as the database holds
 * them, each item with its id, in the order of the settings, the archived
 * questions included. What has not been set yet is empty, or null.
 */
export async function readHeldSettings(
	db: Executor,
	organisationId: string
): Promise<HeldSettings> {
	const [org] = await db.select().from(organisation).where(eq(organisation.id, organisationId));
	if (!org) throw new Error(`There is no organisation ${organisationId}.`);
	const [scheduled] = await db
		.select()
		.from(schedule)
		.where(eq(schedule.organisationId, organisationId));
	const providers = await db
		.select()
		.from(providerSetting)
		.where(eq(providerSetting.organisationId, organisationId))
		.orderBy(asc(providerSetting.position), asc(providerSetting.provider));
	const groupings = await db
		.select({ id: grouping.id, name: grouping.name })
		.from(grouping)
		.where(eq(grouping.organisationId, organisationId))
		.orderBy(asc(grouping.position), asc(grouping.name));
	const groups =
		groupings.length === 0
			? []
			: await db
					.select({ id: group.id, groupingId: group.groupingId, name: group.name })
					.from(group)
					.where(
						inArray(
							group.groupingId,
							groupings.map((g) => g.id)
						)
					)
					.orderBy(asc(group.position), asc(group.name));
	const brands = await db
		.select()
		.from(trackedBrand)
		.where(eq(trackedBrand.organisationId, organisationId))
		.orderBy(asc(trackedBrand.position), asc(trackedBrand.name));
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
					.orderBy(asc(domain.position), asc(domain.name));
	const questions = await db
		.select()
		.from(question)
		.where(eq(question.organisationId, organisationId))
		.orderBy(asc(question.position), asc(question.text));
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

	return {
		organisation: {
			id: org.id,
			slug: org.slug,
			name: org.name,
			timeZone: org.timeZone,
			endings: [...org.endings].sort(),
			measurementStart: org.measurementStart
		},
		schedule: scheduled
			? { timesAWeek: scheduled.timesAWeek, timeOfDay: scheduled.timeOfDay.slice(0, 5) }
			: null,
		providers: providers.map((p) => ({
			provider: p.provider,
			switchedOn: p.switchedOn,
			model: p.model,
			effort: p.effort,
			webSearch: p.webSearch,
			country: p.country,
			longestAnswer: p.longestAnswer
		})),
		groupings: groupings.map((g) => ({
			id: g.id,
			name: g.name,
			groups: groups.filter((x) => x.groupingId === g.id).map(({ id, name }) => ({ id, name }))
		})),
		trackedBrands: brands.map((brand) => ({
			id: brand.id,
			name: brand.name,
			own: brand.own,
			nameVariants: [...brand.nameVariants].sort(),
			domains: domains
				.filter((d) => d.trackedBrandId === brand.id)
				.map(({ id, name, pattern }) => ({ id, name, pattern }))
		})),
		questions: questions.map((q) => ({
			id: q.id,
			text: q.text,
			status: q.status,
			groups: Object.fromEntries(
				memberships.filter((m) => m.questionId === q.id).map((m) => [m.groupingId, m.groupId])
			),
			days: q.days
		}))
	};
}

/**
 * Writes what changed from the settings before to those after, as
 * `applyEdits` gives them: only the fields that differ, so that what else is
 * stored stays as it is. Each item's place in its list is its place in the
 * settings after. Call it in a transaction that holds the settings' locks.
 */
export async function writeHeldSettings(
	tx: Executor,
	before: HeldSettings,
	after: HeldSettings
): Promise<void> {
	const organisationId = after.organisation.id;
	const byId = <T extends { id: string }>(items: T[]) => new Map(items.map((i) => [i.id, i]));
	const gone = (from: Map<string, unknown>, to: Map<string, unknown>) =>
		[...from.keys()].filter((id) => !to.has(id));

	const org = changedFields(
		organisationValues(before.organisation),
		organisationValues(after.organisation)
	);
	if (org) await tx.update(organisation).set(org).where(eq(organisation.id, organisationId));

	if (after.schedule && !before.schedule) {
		await tx.insert(schedule).values({ organisationId, ...after.schedule });
	} else if (after.schedule && before.schedule) {
		const set = changedFields(before.schedule, after.schedule);
		if (set) await tx.update(schedule).set(set).where(eq(schedule.organisationId, organisationId));
	}

	const ofOrganisation = eq(providerSetting.organisationId, organisationId);
	for (const [position, p] of after.providers.entries()) {
		const b = before.providers.find((x) => x.provider === p.provider);
		if (!b) await tx.insert(providerSetting).values({ organisationId, ...p, position });
		else {
			const set = changedFields(b, p);
			if (set) {
				await tx
					.update(providerSetting)
					.set(set)
					.where(and(ofOrganisation, eq(providerSetting.provider, p.provider)));
			}
		}
	}
	await place(
		after.providers.map((p) => p.provider),
		(provider, position) =>
			tx
				.update(providerSetting)
				.set({ position })
				.where(
					and(
						ofOrganisation,
						eq(providerSetting.provider, provider),
						ne(providerSetting.position, position)
					)
				)
	);

	// The groupings and their groups. Those removed go first, and the renamed
	// pass through names of their own, so that no name is held twice meanwhile.
	const groupingsBefore = byId(before.groupings);
	const groupingsAfter = byId(after.groupings);
	const groupsBefore = byId(before.groupings.flatMap((g) => g.groups));
	const groupsAfter = byId(after.groupings.flatMap((g) => g.groups));
	const removedGroupings = gone(groupingsBefore, groupingsAfter);
	if (removedGroupings.length > 0) {
		await tx.delete(grouping).where(inArray(grouping.id, removedGroupings));
	}
	const removedGroups = gone(groupsBefore, groupsAfter);
	if (removedGroups.length > 0) await tx.delete(group).where(inArray(group.id, removedGroups));
	await rename(before.groupings, after.groupings, (id, name) =>
		tx.update(grouping).set({ name }).where(eq(grouping.id, id))
	);
	await rename([...groupsBefore.values()], [...groupsAfter.values()], (id, name) =>
		tx.update(group).set({ name }).where(eq(group.id, id))
	);
	for (const [position, g] of after.groupings.entries()) {
		if (!groupingsBefore.has(g.id)) {
			await tx.insert(grouping).values({ id: g.id, organisationId, name: g.name, position });
		}
		const added = g.groups.flatMap((x, position) =>
			groupsBefore.has(x.id) ? [] : [{ id: x.id, groupingId: g.id, name: x.name, position }]
		);
		if (added.length > 0) await tx.insert(group).values(added);
		await place(
			g.groups.map((x) => x.id),
			(id, position) =>
				tx
					.update(group)
					.set({ position })
					.where(and(eq(group.id, id), ne(group.position, position)))
		);
	}
	await place(
		after.groupings.map((g) => g.id),
		(id, position) =>
			tx
				.update(grouping)
				.set({ position })
				.where(and(eq(grouping.id, id), ne(grouping.position, position)))
	);

	// The tracked brands, with their domains. The own brand that becomes a
	// competitor does so first, since an organisation has one own brand.
	const brandsBefore = byId(before.trackedBrands);
	const brandsAfter = byId(after.trackedBrands);
	const removedBrands = gone(brandsBefore, brandsAfter);
	if (removedBrands.length > 0) {
		await tx.delete(trackedBrand).where(inArray(trackedBrand.id, removedBrands));
	}
	await rename(before.trackedBrands, after.trackedBrands, (id, name) =>
		tx.update(trackedBrand).set({ name }).where(eq(trackedBrand.id, id))
	);
	const ownBefore = before.trackedBrands.find((brand) => brand.own);
	if (ownBefore && brandsAfter.get(ownBefore.id)?.own === false) {
		await tx.update(trackedBrand).set({ own: false }).where(eq(trackedBrand.id, ownBefore.id));
	}
	for (const [position, brand] of after.trackedBrands.entries()) {
		const b = brandsBefore.get(brand.id);
		const { own, nameVariants } = brand;
		if (!b) {
			await tx
				.insert(trackedBrand)
				.values({ id: brand.id, organisationId, name: brand.name, own, nameVariants, position });
		} else {
			const set = changedFields(
				{ own: b.own, nameVariants: b.nameVariants },
				{ own, nameVariants }
			);
			if (set) await tx.update(trackedBrand).set(set).where(eq(trackedBrand.id, brand.id));
		}
		const domainsBefore = byId(b?.domains ?? []);
		const removedDomains = gone(domainsBefore, byId(brand.domains));
		if (removedDomains.length > 0)
			await tx.delete(domain).where(inArray(domain.id, removedDomains));
		for (const [position, d] of brand.domains.entries()) {
			const was = domainsBefore.get(d.id);
			if (!was) await tx.insert(domain).values({ ...d, trackedBrandId: brand.id, position });
			else if (was.pattern !== d.pattern) {
				await tx.update(domain).set({ pattern: d.pattern }).where(eq(domain.id, d.id));
			}
		}
		await place(
			brand.domains.map((d) => d.id),
			(id, position) =>
				tx
					.update(domain)
					.set({ position })
					.where(and(eq(domain.id, id), ne(domain.position, position)))
		);
	}
	await place(
		after.trackedBrands.map((brand) => brand.id),
		(id, position) =>
			tx
				.update(trackedBrand)
				.set({ position })
				.where(and(eq(trackedBrand.id, id), ne(trackedBrand.position, position)))
	);

	// The questions, and the groups they are in. A membership of a group or a
	// grouping removed went with it.
	const questionsBefore = byId(before.questions);
	const asNames = (questions: HeldQuestion[]) =>
		questions.map(({ id, text }) => ({ id, name: text }));
	await rename(asNames(before.questions), asNames(after.questions), (id, text) =>
		tx.update(question).set({ text }).where(eq(question.id, id))
	);
	for (const [position, q] of after.questions.entries()) {
		const b = questionsBefore.get(q.id);
		if (!b) {
			await tx
				.insert(question)
				.values({ id: q.id, organisationId, text: q.text, status: q.status, position });
		} else if (b.status !== q.status) {
			await tx.update(question).set({ status: q.status }).where(eq(question.id, q.id));
		}
		const groupings = new Set([...Object.keys(b?.groups ?? {}), ...Object.keys(q.groups)]);
		for (const groupingId of groupings) {
			const was = b?.groups[groupingId];
			const is = q.groups[groupingId];
			if (was === is) continue;
			if (was !== undefined && groupsAfter.has(was)) {
				await tx
					.delete(questionGroup)
					.where(and(eq(questionGroup.questionId, q.id), eq(questionGroup.groupingId, groupingId)));
			}
			if (is !== undefined) {
				await tx.insert(questionGroup).values({ questionId: q.id, groupingId, groupId: is });
			}
		}
	}
	await place(
		after.questions.map((q) => q.id),
		(id, position) =>
			tx
				.update(question)
				.set({ position })
				.where(and(eq(question.id, id), ne(question.position, position)))
	);

	if (after.schedule) await writeDays(tx, organisationId, after.schedule.timesAWeek);
}

function organisationValues({ name, timeZone, endings, measurementStart }: OrganisationValues) {
	return { name, timeZone, endings, measurementStart };
}

/**
 * Renames the items whose names differ, each by way of a name of its own
 * first, since the names are unique, and two may swap names in one save.
 */
async function rename(
	before: { id: string; name: string }[],
	after: { id: string; name: string }[],
	write: (id: string, name: string) => Promise<unknown>
): Promise<void> {
	const was = new Map(before.map((i) => [i.id, i.name]));
	const renamed = after.filter((i) => was.has(i.id) && was.get(i.id) !== i.name);
	for (const { id } of renamed) await write(id, `${id} (being renamed)`);
	for (const { id, name } of renamed) await write(id, name);
}

/** Gives each item of a list, by its key, its place in it, where that has changed. */
async function place(
	keys: string[],
	write: (key: string, position: number) => Promise<unknown>
): Promise<void> {
	for (const [position, key] of keys.entries()) await write(key, position);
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
