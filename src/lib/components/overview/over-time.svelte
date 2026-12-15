<script lang="ts">
	import PlusIcon from '@lucide/svelte/icons/plus';
	import { ChartGroup } from 'layerchart';
	import { toast } from 'svelte-sonner';
	import { resolve } from '$app/paths';
	import { Toggle } from '#lib/components/ui/toggle/index.js';
	import { formatDateRange } from '#lib/format.ts';
	import { comparisonName, metricName } from '#lib/overview/names.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { ChangeKind } from '#lib/server/db/schema.ts';
	import type { Comparison, Metric } from '#lib/server/metrics.ts';
	import type { OverviewDaily } from '#lib/server/overview.ts';
	import {
		mostCompetitorsShown,
		overviewQuery,
		type OverviewChoice
	} from '#lib/overview/address.ts';
	import { brandColour, colourSlots, type ChartSeries } from '#lib/overview/charts.ts';
	import { showOverview } from '#lib/overview/show.ts';
	import DailyChart from './daily-chart.svelte';

	/**
	 * The card of the charts of the daily values, one for each metric in the
	 * order of the cards, with their legend, in which a click on a competitor
	 * shows or hides its curve in all three, and a key to their other marks.
	 * Hovering a day in one chart shows it in all three.
	 */
	let {
		choice,
		daily,
		comparison,
		records
	}: {
		/** What the Overview shows, as its address chooses it. */
		choice: OverviewChoice;
		daily: OverviewDaily;
		comparison: Comparison;
		/** The period's change records. */
		records: { day: string; kind: ChangeKind; description: string }[];
	} = $props();

	const id = $props.id();
	const own = $derived(daily.brands.find((b) => b.own));

	// The competitors shown, as the address gives them until a toggle changes
	// them, so that a toggle answers at once while the page loads their curves.
	let shown = $derived(choice.show);
	// Each competitor keeps its colour until it is hidden, so the slots of
	// those shown are remembered from one choice to the next.
	const remembered: { slots: Record<string, number> } = { slots: {} };
	const slots = $derived((remembered.slots = colourSlots(remembered.slots, shown)));

	/** Shows a competitor's curve, or hides it, in all three charts. */
	function toggle(competitor: string) {
		const next = shown.includes(competitor)
			? shown.filter((c) => c !== competitor)
			: [...shown, competitor];
		if (next.length > mostCompetitorsShown) {
			toast(m.chart_at_most_seven());
			return;
		}
		// The address lists them in the order of their colours, which gives
		// each its colour again when the address is opened afresh.
		const nextSlots = colourSlots(slots, next);
		shown = next.toSorted((a, b) => nextSlots[a] - nextSlots[b]);
		void showOverview({ ...choice, show: shown });
	}

	let toggles: HTMLElement | undefined = $state();

	/** Hides every competitor's curve, and moves the focus from the link, which goes, to the first toggle. */
	function hideAll(event: MouseEvent) {
		event.preventDefault();
		shown = [];
		toggles?.querySelector('button')?.focus();
		void showOverview({ ...choice, show: [] });
	}

	// The comparison's curve, where there is one, and the own brand's band are
	// hidden while any competitor is shown.
	const hasComparison = $derived(comparison.window !== null && daily.comparison !== null);
	const comparisonHidden = $derived(hasComparison && shown.length > 0);
	const bandHidden = $derived(own !== undefined && shown.length > 0);

	/** The curves of a metric: the own brand's, and those of the competitors shown, each in its colour. */
	const seriesOf = (metric: Metric): ChartSeries[] =>
		daily.brands
			.filter((b) => b.own || slots[b.trackedBrandId] !== undefined)
			.map((b) => ({
				key: b.trackedBrandId,
				name: b.name,
				own: b.own,
				colour: brandColour(b.own ? 0 : slots[b.trackedBrandId]),
				shares: b.shares[metric]
			}));
	const comparisonOf = (metric: Metric) =>
		comparison.window === null || daily.comparison === null
			? null
			: {
					kind: comparison.kind,
					window: comparison.window,
					shares: daily.comparison[metric],
					hidden: comparisonHidden
				};
</script>

<section aria-labelledby={id} class="mt-4 rounded-xl border bg-card px-5 py-4">
	<h2 {id} class="text-lg font-semibold">{m.over_time()}</h2>
	<p class="mt-1 max-w-[80ch] text-sm text-secondary-foreground">{m.over_time_text()}</p>

	<div class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
		{#if own !== undefined}
			<!-- The own brand's curve, with its band while the band is drawn. -->
			<p class="flex items-center gap-2 text-secondary-foreground">
				{#if bandHidden}
					<span aria-hidden="true" class="inline-block h-0.5 w-[18px] bg-chart-1"></span>
					{own.name}
				{:else}
					<span
						aria-hidden="true"
						class="inline-block h-2.5 w-[18px] border-y border-chart-band-edge bg-chart-band bg-[linear-gradient(var(--chart-1),var(--chart-1))] bg-[length:100%_2px] bg-center bg-no-repeat"
					></span>
					{m.chart_key_own({ brand: own.name })}
				{/if}
			</p>
		{/if}
		{#if daily.competitors.length > 0}
			<div
				bind:this={toggles}
				role="group"
				aria-label={m.chart_competitors()}
				class="flex flex-wrap gap-1.5"
			>
				{#each daily.competitors as competitor (competitor.trackedBrandId)}
					{@const slot = slots[competitor.trackedBrandId]}
					<Toggle
						bind:pressed={() => slot !== undefined, () => toggle(competitor.trackedBrandId)}
						class={[
							'h-7 min-w-0 gap-1.5 rounded-full border px-2.5 aria-pressed:bg-transparent aria-pressed:hover:bg-muted',
							slot === undefined
								? 'border-input text-secondary-foreground print:hidden'
								: 'border-foreground/50 font-medium text-foreground print:border-transparent print:px-0'
						]}
					>
						{#if slot === undefined}
							<PlusIcon aria-hidden="true" class="size-3.5" />
						{:else}
							<span
								aria-hidden="true"
								class="inline-block h-[3px] w-3.5 rounded-full"
								style:background-color={brandColour(slot)}
							></span>
						{/if}
						{competitor.name}
					</Toggle>
				{/each}
			</div>
		{/if}
	</div>

	<ul class="mt-2 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-secondary-foreground">
		{#if comparison.window !== null && hasComparison && !comparisonHidden}
			<li class="flex items-center gap-2">
				<span
					aria-hidden="true"
					class="inline-block w-[18px] border-t-2 border-dashed border-chart-comparison"
				></span>
				{m.chart_key_comparison({
					comparison: comparisonName(comparison.kind),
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

	<!-- The comparison is the own brand's, so where its curve is hidden, so is the band. -->
	{#if bandHidden}
		<p class="mt-2 text-sm text-secondary-foreground">
			{comparisonHidden ? m.chart_comparison_and_band_hidden() : m.chart_band_hidden()}
			<a
				class="text-foreground underline underline-offset-2 print:hidden"
				href={resolve(`/(tool)${overviewQuery({ ...choice, show: [] })}`)}
				onclick={hideAll}
			>
				{m.chart_hide_competitors()}
			</a>
		</p>
	{/if}

	<!-- Hovering a day in one chart, or reaching it with the keyboard, shows it in
	     all three: their crosshairs, and the tooltip of the one it is in. -->
	<div class="mt-3 grid gap-2">
		<ChartGroup
			pointer={{ match: 'index', tooltip: false }}
			brush={false}
			domain={false}
			series={false}
		>
			{#each ['exposure', 'mention', 'citation'] as const as metric (metric)}
				<DailyChart
					name={metricName(metric)}
					days={daily.days}
					series={seriesOf(metric)}
					comparison={comparisonOf(metric)}
					{bandHidden}
					{records}
				/>
			{/each}
		</ChartGroup>
	</div>
</section>
