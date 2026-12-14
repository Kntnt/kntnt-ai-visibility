<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { useDraft } from '#lib/settings/draft.svelte.ts';
	import Section from './section.svelte';
	import TrackedBrand from './tracked-brand.svelte';

	/**
	 * The Tracked brands section of Settings: the own brand and the
	 * competitors, in the order of the settings, each with its name, its name
	 * variants and its domains.
	 */
	const draft = useDraft();

	/** The own brand's id, as saving the draft would leave it. */
	const own = $derived(draft.after.trackedBrands.find((b) => b.own)?.id);
</script>

<Section title={m.tracked_brands()} intro={m.tracked_brands_intro()}>
	<div class="flex flex-col gap-4">
		{#each draft.held.trackedBrands as brand (brand.id)}
			<TrackedBrand {brand} own={brand.id === own} />
		{/each}
	</div>
</Section>
