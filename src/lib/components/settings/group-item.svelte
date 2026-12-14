<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { useDraft } from '#lib/settings/draft.svelte.ts';
	import { groupNameField } from '#lib/settings/groupings.ts';
	import type { HeldGroup } from '../../../worker/settings/edits.ts';

	/**
	 * A group of a grouping, as the draft holds it: its name, which the draft
	 * changes, marked Changed, or Added for a group that the draft adds, the
	 * rules it breaks, and Remove. Its field is named by its place among the
	 * grouping's groups, so that its name stays while the group's is typed.
	 * On paper, its name.
	 */
	let {
		grouping,
		group,
		position,
		added,
		onremove
	}: {
		/** The id of its grouping. */
		grouping: string;
		/** As the settings in the draft hold it. */
		group: HeldGroup;
		/** Its place among the grouping's groups, from 1. */
		position: number;
		/** Whether the draft adds it. */
		added: boolean;
		/** Removes it. */
		onremove: () => void;
	} = $props();

	const draft = useDraft();
	const id = $props.id();
	const name = $derived(groupNameField(draft, grouping, group.id));
	const mark = $derived(added ? m.draft_added() : name.changed ? m.draft_changed() : undefined);
	const invalid = $derived(name.errors.length > 0 ? true : undefined);
	const describedBy = $derived(
		[mark && `${id}-mark`, invalid && `${id}-error`].filter(Boolean).join(' ') || undefined
	);
	const label = $derived(m.grouping_group({ position }));
</script>

<li class="flex flex-col gap-1">
	<div class="flex flex-wrap items-center gap-2 print:hidden">
		<Input
			{id}
			class="min-w-0 flex-1 basis-40"
			autocomplete="off"
			aria-label={label}
			bind:value={() => name.value, (value: string) => (name.value = value)}
			aria-describedby={describedBy}
			aria-invalid={invalid}
		/>
		{#if mark}
			<span
				id="{id}-mark"
				class="rounded-full bg-own-row px-2 text-xs font-medium whitespace-nowrap text-up"
			>
				{mark}
			</span>
		{/if}
		<Button
			variant="outline"
			size="sm"
			aria-label={m.remove_named({ name: name.value.trim() || label })}
			onclick={onremove}
		>
			{m.remove()}
		</Button>
	</div>
	{#if invalid}
		<div id="{id}-error" class="text-sm text-destructive">
			{#each name.errors as error (error)}
				<p>{error}</p>
			{/each}
		</div>
	{/if}
	<p class="hidden print:block">
		{name.value}
		{#if mark}({mark}){/if}
	</p>
</li>
