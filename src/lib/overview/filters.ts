import { m } from '#lib/paraglide/messages.js';
import { providerName } from '#lib/providers.ts';
import type { Group } from '#lib/server/metrics.ts';
import type { FilterOptions, GroupsChosen, OverviewChoice } from './address.ts';

/** What the filters choose: the providers, and the one question or the groups. */
export type Filters = Pick<OverviewChoice, 'providers' | 'question' | 'groups'>;

/** No filter: every provider and every question. */
export const noFilters: Filters = { providers: [], question: undefined, groups: [] };

/** A filter that is on, a provider, the question or a group chosen, as the chips of the filter bar and the side sheet's pills name it. */
export interface FilterOn {
	/** What sets it apart from the other filters on. */
	key: string;
	/** Its name, such as "Provider: Claude", "Question: Which firm is best?" or "Area: Payroll". */
	label: string;
	/** The filters that remain without it. */
	without: Filters;
}

/** How long the start of a question's text in a chip or a pill is, at most. */
export const questionInChip = 60;

/**
 * The filters that are on: each provider chosen, then the question or each
 * group, in the order of the settings. Without the last provider chosen,
 * every provider is.
 */
export function filtersOn(
	{ providers, question, groups }: OverviewChoice,
	{ questions }: Pick<FilterOptions, 'questions'>
): FilterOn[] {
	const text = questions.find((q) => q.id === question)?.text;
	return [
		...providers.map((provider) => ({
			key: `provider ${provider}`,
			label: m.chip_provider({ provider: providerName(provider) }),
			without: { providers: providers.filter((p) => p !== provider), question, groups }
		})),
		...(text === undefined
			? []
			: [
					{
						key: `question ${question}`,
						label: m.chip_question({ question: startOf(text, questionInChip) }),
						without: { providers, question: undefined, groups }
					}
				]),
		...groups.flatMap(({ grouping, groups: names }) =>
			names.map((group) => ({
				key: `group ${JSON.stringify([grouping, group])}`,
				label: m.chip_group({ grouping, group }),
				without: {
					providers,
					question,
					groups: groups.flatMap((g) => {
						if (g.grouping !== grouping) return [g];
						const rest = names.filter((name) => name !== group);
						return rest.length === 0 ? [] : [{ grouping, groups: rest }];
					})
				}
			}))
		)
	];
}

/** Whether the group is among those chosen. */
export function isChosen(chosen: GroupsChosen[], { grouping, group }: Group): boolean {
	return chosen.some((c) => c.grouping === grouping && c.groups.includes(group));
}

/**
 * The groups chosen with the group ticked, if it was not, or unticked, if it
 * was, grouping by grouping and each in the order of the settings, without
 * the groupings that are left with none.
 */
export function toggledGroups(
	chosen: GroupsChosen[],
	toggled: Group,
	{ groupings }: Pick<FilterOptions, 'groupings'>
): GroupsChosen[] {
	const ticked = (group: Group) =>
		isChosen(chosen, group) !==
		(group.grouping === toggled.grouping && group.group === toggled.group);
	return groupings.flatMap(({ grouping, groups }) => {
		const names = groups.map(({ group }) => group).filter((group) => ticked({ grouping, group }));
		return names.length === 0 ? [] : [{ grouping, groups: names }];
	});
}

/** The start of a text, at most so many characters long, ending in "…" where it is cut. */
export function startOf(text: string, length: number): string {
	const characters = [...text];
	return characters.length <= length
		? text
		: `${characters
				.slice(0, length - 1)
				.join('')
				.trimEnd()}…`;
}
