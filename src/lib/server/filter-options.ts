import { asc, count, eq } from 'drizzle-orm';
import type { FilterOptions } from '#lib/overview/address.ts';
import type { Executor } from './db/index.ts';
import { group, grouping, providerSetting, questionGroup } from './db/schema.ts';

/**
 * What the Overview's filters can choose from: the organisation's providers,
 * each with the model it is set to now, and its groupings, each with its
 * groups and the number of questions in each, whatever their status, all in
 * the order of the settings. Providers switched off are among them, since
 * their answers still count.
 */
export async function filterOptionsOf(
	db: Executor,
	organisationId: string
): Promise<FilterOptions> {
	const providers = await db
		.select({ provider: providerSetting.provider, model: providerSetting.model })
		.from(providerSetting)
		.where(eq(providerSetting.organisationId, organisationId))
		.orderBy(asc(providerSetting.position));
	const groups = await db
		.select({
			grouping: grouping.name,
			group: group.name,
			questions: count(questionGroup.questionId)
		})
		.from(grouping)
		.innerJoin(group, eq(group.groupingId, grouping.id))
		.leftJoin(questionGroup, eq(questionGroup.groupId, group.id))
		.where(eq(grouping.organisationId, organisationId))
		.groupBy(grouping.id, group.id)
		.orderBy(asc(grouping.position), asc(group.position));
	const groupings: FilterOptions['groupings'] = [];
	for (const { grouping, group, questions } of groups) {
		if (groupings.at(-1)?.grouping !== grouping) groupings.push({ grouping, groups: [] });
		groupings.at(-1)!.groups.push({ group, questions });
	}
	return { providers, groupings };
}
