<script lang="ts">
	import { tick } from 'svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { Problem } from '#lib/settings-errors.ts';
	import { useDraft } from '#lib/settings/draft.svelte.ts';
	import { addGrouping, shownGroupings } from '#lib/settings/groupings.ts';
	import AddField from './add-field.svelte';
	import GroupingItem from './grouping-item.svelte';
	import Section from './section.svelte';

	/**
	 * The Groupings section of Settings: the groupings, in the order of the
	 * settings, each with its groups, which the draft can rename, remove and
	 * add to, and a field that adds a grouping, last. It shows them as the
	 * settings in the draft hold them, but for one held and removed in the
	 * draft, which shows until the draft is saved.
	 */
	const draft = useDraft();
	const groupings = $derived(shownGroupings(draft));
	let input = $state<HTMLInputElement | null>(null);

	/** The rule that a grouping of this name breaks, if any: an empty name, or one another grouping has. */
	function problemOf(name: string): Problem | undefined {
		if (name === '') return { problem: 'empty' };
		if (draft.after.groupings.some((g) => g.name === name)) {
			return { problem: 'name-taken', name };
		}
		return undefined;
	}

	/** Adds the grouping, and moves the focus to the field that adds its first group. */
	async function add(name: string) {
		const id = addGrouping(draft, name);
		await tick();
		document.getElementById(`group-to-add-${id}`)?.focus();
	}

	/** Moves the focus to the field that adds a grouping, as one added leaves the list. */
	async function left() {
		await tick();
		input?.focus();
	}
</script>

<Section title={m.groupings()} intro={m.groupings_intro()}>
	{#if groupings.length > 0}
		<ol class="flex flex-col divide-y">
			{#each groupings as grouping (grouping.id)}
				<GroupingItem {grouping} onleave={left} />
			{/each}
		</ol>
	{:else}
		<p class="text-secondary-foreground">{m.groupings_none()}</p>
	{/if}

	<AddField
		id="grouping-to-add"
		class="border-t pt-4"
		label={m.grouping_add_label()}
		help={m.grouping_add_help()}
		check={problemOf}
		onadd={add}
		bind:input
	/>
</Section>
