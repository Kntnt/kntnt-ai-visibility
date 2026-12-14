<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { useDraft } from '#lib/settings/draft.svelte.ts';
	import { groupNameField } from '#lib/settings/groupings.ts';
	import type { HeldGroup } from '../../../worker/settings/edits.ts';

	/**
	 * A group of a grouping, as the draft holds it: its name, which the draft
	 * changes, marked Changed, or New for a group that the draft adds, the
	 * rules it breaks, and Remove. One held and removed in the draft shows its
	 * name alone, until the draft is saved, with Undo. Its field is named by
	 * its place among the grouping's groups, so that its name stays while the
	 * group's is typed. On paper, its name.
	 */
	let {
		grouping,
		group,
		position,
		added,
		removed,
		onremove,
		onkeep
	}: {
		/** The id of its grouping. */
		grouping: string;
		/** As the settings in the draft hold it, or as held, if the draft removes it. */
		group: HeldGroup;
		/** Its place among the grouping's groups, from 1. */
		position: number;
		/** Whether the draft adds it. */
		added: boolean;
		/** Whether the draft removes it. */
		removed: boolean;
		/** Removes it. */
		onremove: () => void;
		/** Takes its removal out of the draft. */
		onkeep: () => void;
	} = $props();

	const draft = useDraft();
	const id = $props.id();
	const name = $derived(groupNameField(draft, grouping, group.id));
	const mark = $derived(
		removed
			? m.grouping_removed()
			: added
				? m.grouping_new()
				: name.changed
					? m.draft_changed()
					: undefined
	);
	const invalid = $derived(!removed && name.errors.length > 0 ? true : undefined);
	const describedBy = $derived(
		[mark && `${id}-mark`, invalid && `${id}-error`].filter(Boolean).join(' ') || undefined
	);
	const label = $derived(m.grouping_group({ position }));
	const markClass = 'rounded-full bg-own-row px-2 text-xs font-medium whitespace-nowrap text-up';
</script>

<li class="flex flex-col gap-1">
	{#if removed}
		<div class="flex min-h-9 flex-wrap items-center gap-2">
			<span class="text-secondary-foreground">{group.name}</span>
			<span id="{id}-mark" class={markClass}>{mark}</span>
			<Button
				id="undo-{group.id}"
				variant="outline"
				size="sm"
				class="print:hidden"
				aria-label={m.undo_remove_named({ name: group.name })}
				onclick={onkeep}
			>
				{m.undo_remove()}
			</Button>
		</div>
	{:else}
		<div class="flex items-center gap-2 print:hidden">
			<Input
				{id}
				class="min-w-0 flex-1"
				autocomplete="off"
				aria-label={label}
				bind:value={() => name.value, (value: string) => (name.value = value)}
				aria-describedby={describedBy}
				aria-invalid={invalid}
			/>
			{#if mark}
				<span id="{id}-mark" class={markClass}>{mark}</span>
			{/if}
			<Button
				id="remove-{group.id}"
				variant="outline"
				size="sm"
				class="text-destructive hover:text-destructive"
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
	{/if}
</li>
