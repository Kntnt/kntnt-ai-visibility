<script lang="ts">
	import { tick } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { Problem } from '#lib/settings-errors.ts';
	import { useDraft } from '#lib/settings/draft.svelte.ts';
	import {
		addGroup,
		groupingNameField,
		isGroupAdded,
		isGroupingAdded,
		isGroupingRemoved,
		isGroupRemoved,
		keepGroup,
		keepGrouping,
		removeGroup,
		removeGrouping
	} from '#lib/settings/groupings.ts';
	import type { HeldGrouping } from '../../../worker/settings/edits.ts';
	import AddField from './add-field.svelte';
	import DraftField from './draft-field.svelte';
	import GroupItem from './group-item.svelte';

	/**
	 * A grouping of the Groupings section, as the draft holds it: its name,
	 * which the draft changes, its groups, each of which the draft can rename
	 * and remove, a field that adds a group, last, and Remove grouping. One
	 * held and removed in the draft shows its name alone, until the draft is
	 * saved, with Undo. It is a group named by its name as held, or as added,
	 * so that its fields are the grouping's while its name is typed.
	 */
	let {
		grouping,
		onleave
	}: {
		/** As the settings in the draft hold it, with its groups removed in the draft. */
		grouping: HeldGrouping;
		/** Called once a grouping added in the draft is removed, and leaves the list with it. */
		onleave: () => void;
	} = $props();

	const draft = useDraft();
	const id = $props.id();
	const added = $derived(isGroupingAdded(draft, grouping.id));
	const removed = $derived(isGroupingRemoved(draft, grouping.id));
	const mark = $derived(removed ? m.grouping_removed() : added ? m.grouping_new() : undefined);
	const name = $derived(groupingNameField(draft, grouping.id));
	const label = $derived(
		draft.held.groupings.find((g) => g.id === grouping.id)?.name ??
			(grouping.name.trim() || m.grouping_no_name())
	);
	/** The rules it breaks that no field of it shows, such as having no group. */
	const errors = $derived([
		...draft.errorsAt({ item: 'grouping', id: grouping.id }),
		...draft.errorsAt({ item: 'grouping', id: grouping.id }, 'groups')
	]);
	let input = $state<HTMLInputElement | null>(null);
	let removeButton = $state<HTMLElement | null>(null);
	let undoButton = $state<HTMLElement | null>(null);

	/** Removes it: one added leaves the draft, and one held shows until the draft is saved, with Undo, which then has the focus. */
	async function remove() {
		const leaves = added;
		removeGrouping(draft, grouping.id);
		if (leaves) {
			onleave();
			return;
		}
		await tick();
		undoButton?.focus();
	}

	/** Keeps it, and moves the focus, which Undo had, to Remove grouping. */
	async function undo() {
		keepGrouping(draft, grouping.id);
		await tick();
		removeButton?.focus();
	}

	/** The rule that a group of this name breaks, if any: an empty name, or one another group of any grouping has. */
	function problemOf(name: string): Problem | undefined {
		if (name === '') return { problem: 'empty' };
		const groups = draft.after.groupings.flatMap((g) => g.groups);
		if (groups.some((g) => g.name === name)) return { problem: 'name-taken', name };
		return undefined;
	}

	/** Adds a group of the name, last. */
	function add(name: string) {
		addGroup(draft, grouping.id, name);
	}

	/**
	 * Removes the group: one added leaves the draft, and the focus goes to the
	 * field that adds one; one held shows until the draft is saved, with Undo,
	 * which then has the focus.
	 */
	async function removeOne(group: string) {
		const leaves = isGroupAdded(draft, grouping.id, group);
		removeGroup(draft, grouping.id, group);
		await tick();
		if (leaves) input?.focus();
		else document.getElementById(`undo-${group}`)?.focus();
	}

	/** Keeps the group, and moves the focus, which Undo had, to its Remove. */
	async function keepOne(group: string) {
		keepGroup(draft, grouping.id, group);
		await tick();
		document.getElementById(`remove-${group}`)?.focus();
	}

	const markClass = 'rounded-full bg-own-row px-2 text-xs font-medium whitespace-nowrap text-up';
	const removeClass = 'text-destructive hover:text-destructive print:hidden';
</script>

<li class="py-4 first:pt-0 last:pb-0">
	<div
		role="group"
		aria-label={label}
		aria-describedby={mark ? `${id}-mark` : undefined}
		class={removed
			? 'flex flex-wrap items-center gap-2'
			: 'grid gap-x-6 gap-y-4 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]'}
	>
		{#if removed}
			<p class="font-medium">{label}</p>
			<span id="{id}-mark" class={markClass}>{mark}</span>
			<Button
				bind:ref={undoButton}
				variant="outline"
				size="sm"
				class="print:hidden"
				aria-label={m.undo_remove_named({ name: label })}
				onclick={undo}
			>
				{m.undo_remove()}
			</Button>
		{:else}
			<div class="flex flex-col gap-3">
				<DraftField
					label={m.name()}
					changed={name.changed}
					errors={name.errors}
					printed={name.value}
				>
					{#snippet control({ id, describedBy, invalid })}
						<Input
							{id}
							autocomplete="off"
							bind:value={() => name.value, (value: string) => (name.value = value)}
							aria-describedby={describedBy}
							aria-invalid={invalid}
						/>
					{/snippet}
				</DraftField>
				<div class="flex flex-wrap items-center gap-2">
					<Button
						bind:ref={removeButton}
						variant="outline"
						size="sm"
						class={removeClass}
						onclick={remove}
					>
						{m.grouping_remove()}
					</Button>
					{#if mark}
						<span id="{id}-mark" class={markClass}>{mark}</span>
					{/if}
				</div>
			</div>

			<div class="flex flex-col gap-2">
				<span id="{id}-groups" class="text-sm leading-snug font-medium">
					{m.grouping_groups()}
				</span>
				{#if errors.length > 0}
					<div id="{id}-error" class="text-sm text-destructive">
						{#each errors as error (error)}
							<p>{error}</p>
						{/each}
					</div>
				{/if}
				<ol
					aria-labelledby="{id}-groups"
					aria-describedby={errors.length > 0 ? `${id}-error` : undefined}
					class="flex flex-col gap-2"
				>
					{#each grouping.groups as group, i (group.id)}
						<GroupItem
							grouping={grouping.id}
							{group}
							position={i + 1}
							added={isGroupAdded(draft, grouping.id, group.id)}
							removed={isGroupRemoved(draft, grouping.id, group.id)}
							onremove={() => removeOne(group.id)}
							onkeep={() => keepOne(group.id)}
						/>
					{/each}
				</ol>
				<AddField
					id="group-to-add-{grouping.id}"
					label={m.group_add_label()}
					check={problemOf}
					onadd={add}
					bind:input
				/>
			</div>
		{/if}
	</div>
</li>
