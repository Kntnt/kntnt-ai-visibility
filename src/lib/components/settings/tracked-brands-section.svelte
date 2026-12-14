<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { useDraft } from '#lib/settings/draft.svelte.ts';
	import type { Edit } from '../../../worker/settings/edits.ts';
	import Section from './section.svelte';
	import TrackedBrand, { brandKey } from './tracked-brand.svelte';

	/**
	 * The Tracked brands section of Settings: the own brand and the
	 * competitors, in the order of the settings, each with its name, its name
	 * variants and its domains, and those added in the draft after them. A new
	 * one is added by its name, which is its first name variant; the first
	 * added, where there is none, is the own brand.
	 */
	const draft = useDraft();

	/** The tracked brands added in the draft, in the order added. */
	const added = $derived(
		draft.edits.flatMap((edit) =>
			edit.edit === 'add-tracked-brand'
				? [
						{
							id: edit.id,
							name: edit.name,
							nameVariants: edit.nameVariants,
							own: false,
							domains: []
						}
					]
				: []
		)
	);

	/** The own brand's id, as saving the draft would leave it. */
	const own = $derived(draft.after.trackedBrands.find((b) => b.own)?.id);

	/** Whether there is no tracked brand, so that the one added is the own brand. */
	const none = $derived(draft.after.trackedBrands.length === 0);

	const id = $props.id();
	let named = $state('');
	let problem = $state<string>();
	let naming = $state<HTMLInputElement | null>(null);

	/** Adds a tracked brand, last, by the name typed, which is its first name variant. */
	function add(event: SubmitEvent) {
		event.preventDefault();
		const name = named.trim();
		if (name === '') {
			problem = m.problem_empty();
			return;
		}
		const brand = crypto.randomUUID();
		const edit: Edit = { edit: 'add-tracked-brand', id: brand, name, nameVariants: [name] };
		draft.set(brandKey(brand), edit);
		named = '';
		problem = undefined;
	}

	const describedBy = $derived([`${id}-help`, problem && `${id}-error`].filter(Boolean).join(' '));
</script>

<Section title={m.tracked_brands()} intro={m.tracked_brands_intro()}>
	{#if none}
		<p class="text-secondary-foreground">{m.tracked_brands_none()}</p>
	{/if}
	<div class="flex flex-col gap-4">
		{#each draft.held.trackedBrands as brand (brand.id)}
			<TrackedBrand {brand} own={brand.id === own} />
		{/each}
		{#each added as brand (brand.id)}
			<TrackedBrand {brand} own={brand.id === own} added onremove={() => naming?.focus()} />
		{/each}
	</div>

	<!-- A form, which does nothing on paper. -->
	<form class="print:hidden" novalidate onsubmit={add}>
		<Field.Field data-invalid={problem ? true : undefined}>
			<Field.Label for={id}>{none ? m.new_own_brand() : m.new_competitor()}</Field.Label>
			<div class="flex flex-wrap gap-2">
				<Input
					{id}
					class="max-w-sm"
					autocomplete="off"
					bind:ref={naming}
					bind:value={
						() => named,
						(value: string) => {
							named = value;
							problem = undefined;
						}
					}
					aria-invalid={problem ? true : undefined}
					aria-describedby={describedBy}
				/>
				<Button type="submit" variant="outline">
					{none ? m.add_own_brand() : m.add_competitor()}
				</Button>
			</div>
			<Field.Description id="{id}-help">{m.new_tracked_brand_help()}</Field.Description>
			{#if problem}
				<Field.Error id="{id}-error">{problem}</Field.Error>
			{/if}
		</Field.Field>
	</form>
</Section>
