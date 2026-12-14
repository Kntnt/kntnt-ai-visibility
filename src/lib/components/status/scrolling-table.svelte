<script lang="ts">
	import type { Snippet } from 'svelte';
	import { cn } from '#lib/utils.js';

	/**
	 * A table of Status, which scrolls sideways inside its card where the
	 * screen is too narrow for it, at least as wide as `class` says. The
	 * keyboard therefore reaches it, as a region named by its caption, which
	 * only a screen reader reads. On paper it doesn't scroll, but takes the
	 * page's width, its cells wrapping.
	 */
	let {
		caption,
		class: className,
		children
	}: { caption: string; class?: string; children: Snippet } = $props();

	const id = $props.id();
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div
	class="overflow-x-auto rounded-md print:overflow-visible"
	tabindex="0"
	role="region"
	aria-labelledby="{id}-caption"
>
	<table
		class={cn(
			'w-full caption-bottom text-sm tabular-nums print:min-w-0 print:text-xs print:[&_:is(th,td)]:whitespace-normal',
			className
		)}
	>
		<caption id="{id}-caption" class="sr-only">{caption}</caption>
		{@render children()}
	</table>
</div>
