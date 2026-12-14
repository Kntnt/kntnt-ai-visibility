<script lang="ts">
	import type { Snippet } from 'svelte';
	import * as Card from '#lib/components/ui/card/index.js';

	/**
	 * A part of Status: a card, which is a region named by its heading, with
	 * a line that says what it shows, where it needs one, above its content.
	 */
	let { title, intro, children }: { title: string; intro?: string; children: Snippet } = $props();

	const id = $props.id();
</script>

<Card.Root>
	<section aria-labelledby={id} class="flex flex-col gap-4 px-6">
		<div class="flex flex-col gap-1">
			<h2 {id} class="text-base font-medium">{title}</h2>
			{#if intro}
				<p class="text-secondary-foreground">{intro}</p>
			{/if}
		</div>
		{@render children()}
	</section>
</Card.Root>
