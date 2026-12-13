import { m } from '#lib/paraglide/messages.js';
import { providerName } from '#lib/providers.ts';
import type { OverviewChoice } from './address.ts';

/** A filter that is on, a provider or a group chosen, as the chips of the filter bar and the side sheet's pills name it. */
export interface FilterOn {
	/** What sets it apart from the other filters on. */
	key: string;
	/** Its name, such as "Provider: Claude" or "Area: Payroll". */
	label: string;
	/** The providers and groups that remain chosen without it. */
	without: Pick<OverviewChoice, 'providers' | 'groups'>;
}

/**
 * The filters that are on: each provider chosen, and then each group, in the
 * order of the settings. Without the last provider chosen, every provider is.
 */
export function filtersOn({ providers, groups }: OverviewChoice): FilterOn[] {
	return [
		...providers.map((provider) => ({
			key: `provider ${provider}`,
			label: m.chip_provider({ provider: providerName(provider) }),
			without: { providers: providers.filter((p) => p !== provider), groups }
		})),
		...groups.flatMap(({ grouping, groups: names }) =>
			names.map((group) => ({
				key: `group ${JSON.stringify([grouping, group])}`,
				label: m.chip_group({ grouping, group }),
				without: {
					providers,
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
