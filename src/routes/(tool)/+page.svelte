<script lang="ts">
	import { daysFrom } from '#lib/days.ts';
	import { formatDateRange } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	/** The Overview of the measurement, for the period and comparison its address chooses. */
	let { data }: PageProps = $props();

	const overview = $derived(data.overview);
	const period = $derived(overview.choice.period);
</script>

<svelte:head>
	<title>{m.page_title({ page: m.overview() })}</title>
</svelte:head>

<header class="mb-5">
	<h1 class="text-3xl font-bold tracking-tight">{m.overview()}</h1>
	{#if overview.ownBrand !== null}
		{@const summary = {
			brand: overview.ownBrand,
			period: formatDateRange(period.first, period.last),
			days: m.days({ count: daysFrom(period.first, period.last) })
		}}
		<p class="mt-1.5 max-w-[75ch] text-secondary-foreground">
			{#if overview.comparison.window === null}
				{m.overview_summary_alone(summary)}
			{:else}
				{m.overview_summary_compared({
					...summary,
					comparison: formatDateRange(
						overview.comparison.window.first,
						overview.comparison.window.last
					)
				})}
			{/if}
		</p>
	{/if}
</header>
