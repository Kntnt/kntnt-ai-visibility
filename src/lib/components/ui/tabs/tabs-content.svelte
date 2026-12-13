<script lang="ts">
	import { Tabs as TabsPrimitive } from 'bits-ui';
	import { cn } from '#lib/utils.js';

	let {
		ref = $bindable(null),
		class: className,
		children,
		...restProps
	}: TabsPrimitive.ContentProps = $props();
</script>

<TabsPrimitive.Content
	bind:ref
	data-slot="tabs-content"
	class={cn('flex-1 text-sm outline-none', className)}
	{...restProps}
>
	<!-- A panel not chosen is hidden by a class rather than the hidden attribute, so that a printout shows every panel. -->
	{#snippet child({ props: { hidden, class: classes, ...props } })}
		<div {...props} class={cn(classes as string, hidden ? 'hidden print:block' : undefined)}>
			{@render children?.()}
		</div>
	{/snippet}
</TabsPrimitive.Content>
