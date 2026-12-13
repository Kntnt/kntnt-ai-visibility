<script lang="ts">
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import type { FilterOptions, GroupsChosen, OverviewChoice } from '#lib/overview/address.ts';
	import { showOverview } from '#lib/overview/show.ts';
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * The questions whose answers count, chosen by their groups in a menu
	 * with a set of checkboxes per grouping, each group with the number of its
	 * questions. Within a grouping, a question in any group ticked counts;
	 * across groupings, it must be in all of them. The button reads
	 * "Questions: All", or says how many groups are ticked.
	 */
	let { choice, options }: { choice: OverviewChoice; options: FilterOptions } = $props();

	// The groups ticked, which show those chosen, but change as soon as one
	// is ticked or unticked, before the page has followed.
	let ticked: GroupsChosen[] = $derived(choice.groups);

	const count = $derived(ticked.reduce((n, g) => n + g.groups.length, 0));

	const isTicked = (grouping: string, group: string) =>
		ticked.some((g) => g.grouping === grouping && g.groups.includes(group));

	/** Ticks or unticks the group, in place of the menu's own toggling, and shows the Overview of the groups then ticked. */
	function toggle(grouping: string, group: string, event: Event) {
		event.preventDefault();
		const flipped = (g: string, name: string) =>
			isTicked(g, name) !== (g === grouping && name === group);
		ticked = options.groupings.flatMap((g) => {
			const groups = g.groups.map(({ group }) => group).filter((name) => flipped(g.grouping, name));
			return groups.length === 0 ? [] : [{ grouping: g.grouping, groups }];
		});
		void showOverview({ ...choice, groups: ticked });
	}
</script>

<DropdownMenu.Root>
	<DropdownMenu.Trigger>
		{#snippet child({ props })}
			<Button {...props} variant="outline">
				{count === 0 ? m.questions_all() : m.questions_groups({ count })}
				<ChevronDownIcon aria-hidden="true" class="text-muted-foreground" />
			</Button>
		{/snippet}
	</DropdownMenu.Trigger>
	<DropdownMenu.Content class="w-max max-w-[calc(100vw-2rem)] min-w-56" aria-label={m.questions()}>
		{#each options.groupings as { grouping, groups } (grouping)}
			<DropdownMenu.Group>
				<DropdownMenu.GroupHeading>{grouping}</DropdownMenu.GroupHeading>
				{#each groups as { group, questions } (group)}
					<DropdownMenu.CheckboxItem
						checked={isTicked(grouping, group)}
						onSelect={(event: Event) => toggle(grouping, group, event)}
					>
						<span>{group}</span>
						<span class="text-xs text-muted-foreground">
							{m.group_questions({ count: questions })}
						</span>
					</DropdownMenu.CheckboxItem>
				{/each}
			</DropdownMenu.Group>
		{/each}
		<DropdownMenu.Separator />
		<p class="max-w-72 px-2 py-1.5 text-xs text-muted-foreground">{m.groups_hint()}</p>
	</DropdownMenu.Content>
</DropdownMenu.Root>
