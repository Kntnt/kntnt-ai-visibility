import { asc, count, eq } from 'drizzle-orm';
import type { FilterOptions } from '#lib/overview/address.ts';
import { providerName } from '../../worker/providers.ts';
import type { Executor } from './db/index.ts';
import { group, grouping, providerSetting, question, questionGroup } from './db/schema.ts';

/**
 * What the Overview's filters can choose from: the organisation's providers,
 * each with its adapter's name for it and the model it is set to now; its groupings, each with its groups
 * and the number of questions in each, whatever their status; and its
 * questions, whatever their status, each with the groups it is in now; all in
 * the order of the settings. Providers switched off, and questions paused or
 * archived, are among them, since their answers still count.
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
	const questions = await db
		.select({ id: question.id, text: question.text, status: question.status })
		.from(question)
		.where(eq(question.organisationId, organisationId))
		.orderBy(asc(question.position));
	const memberships = await db
		.select({ questionId: questionGroup.questionId, grouping: grouping.name, group: group.name })
		.from(questionGroup)
		.innerJoin(group, eq(group.id, questionGroup.groupId))
		.innerJoin(grouping, eq(grouping.id, group.groupingId))
		.where(eq(grouping.organisationId, organisationId))
		.orderBy(asc(grouping.position));
	return {
		providers: providers.map((p) => ({ ...p, name: providerName(p.provider) })),
		groupings,
		questions: questions.map((q) => ({
			...q,
			groups: memberships
				.filter((m) => m.questionId === q.id)
				.map(({ grouping, group }) => ({ grouping, group }))
		}))
	};
}
