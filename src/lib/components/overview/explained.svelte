<script lang="ts">
	import type { Snippet } from 'svelte';
	import * as Tooltip from '#lib/components/ui/tooltip/index.js';
	import { cn } from '#lib/utils.js';

	/**
	 * A figure with its explanation in a tooltip, one line to each text given,
	 * which shows on keyboard focus as on hover, so the figure is a button
	 * that does nothing but take focus.
	 */
	let {
		lines,
		class: className,
		children
	}: { lines: string[]; class?: string; children: Snippet } = $props();
</script>

<Tooltip.Root>
	<Tooltip.Trigger class={cn('cursor-help rounded-sm text-left', className)}>
		{@render children()}
	</Tooltip.Trigger>
	<Tooltip.Content class="flex-col items-start gap-0.5">
		{#each lines as line, i (i)}
			<span>{line}</span>
		{/each}
	</Tooltip.Content>
</Tooltip.Root>
