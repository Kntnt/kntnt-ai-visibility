<script lang="ts">
	import { formatDateRange } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { ChangeKind } from '#lib/server/db/schema.ts';
	import type { Comparison, Metric } from '#lib/server/metrics.ts';
	import type { OverviewDaily } from '#lib/server/overview.ts';
	import type { ActiveDay, ChartSeries } from '#lib/overview/charts.ts';
	import DailyChart from './daily-chart.svelte';

	/**
	 * The card of the charts of the daily values, one for each metric in the
	 * order of the cards, with a key to their marks. Hovering a day in one
	 * chart shows it in all three.
	 */
	let {
		daily,
		comparison,
		records
	}: {
		daily: OverviewDaily;
		comparison: Comparison;
		/** The period's change records. */
		records: { day: string; kind: ChangeKind; description: string }[];
	} = $props();

	const names: Record<Metric, () => string> = {
		exposure: m.exposure_rate,
		mention: m.mention_rate,
		citation: m.citation_rate
	};

	const id = $props.id();
	let active: ActiveDay | null = $state(null);
	const own = $derived(daily.brands.find((b) => b.own));

	/** The brands' curves of a metric, the own brand's in its colour. */
	const seriesOf = (metric: Metric): ChartSeries[] =>
		daily.brands.map((b) => ({
			key: b.trackedBrandId,
			name: b.name,
			own: b.own,
			colour: 'var(--chart-1)',
			shares: b.shares[metric]
		}));
	const comparisonOf = (metric: Metric) =>
		comparison.window === null || daily.comparison === null
			? null
			: { kind: comparison.kind, window: comparison.window, shares: daily.comparison[metric] };
</script>

<section aria-labelledby={id} class="mt-4 rounded-xl border bg-card px-5 py-4">
	<h2 {id} class="text-lg font-semibold">{m.over_time()}</h2>
	<p class="mt-1 max-w-[80ch] text-sm text-secondary-foreground">{m.over_time_text()}</p>

	<ul class="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-secondary-foreground">
		{#if own !== undefined}
			<li class="flex items-center gap-2">
				<span
					aria-hidden="true"
					class="inline-block h-2.5 w-[18px] border-y border-chart-band-edge bg-chart-band bg-[linear-gradient(var(--chart-1),var(--chart-1))] bg-[length:100%_2px] bg-center bg-no-repeat"
				></span>
				{m.chart_key_own({ brand: own.name })}
			</li>
		{/if}
		{#if comparison.window !== null && daily.comparison !== null}
			<li class="flex items-center gap-2">
				<span
					aria-hidden="true"
					class="inline-block w-[18px] border-t-2 border-dashed border-chart-comparison"
				></span>
				{m.chart_key_comparison({
					comparison: comparison.kind === 'year' ? m.comparison_year() : m.comparison_previous(),
					dates: formatDateRange(comparison.window.first, comparison.window.last)
				})}
			</li>
		{/if}
		<li class="flex items-center gap-2">
			<svg viewBox="0 0 10 9" class="h-2.5 w-3" aria-hidden="true">
				<path d="M0 9 L10 9 L5 0 Z" class="fill-muted-foreground" />
			</svg>
			{m.chart_key_change_record()}
		</li>
	</ul>

	<div class="mt-3 grid gap-2">
		{#each ['exposure', 'mention', 'citation'] as const as metric (metric)}
			<DailyChart
				{metric}
				name={names[metric]()}
				days={daily.days}
				series={seriesOf(metric)}
				comparison={comparisonOf(metric)}
				{records}
				bind:active
			/>
		{/each}
	</div>
</section>
