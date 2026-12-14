<script lang="ts">
	import XIcon from '@lucide/svelte/icons/x';
	import { tick } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { filtersOn, noFilters, type Filters } from '#lib/overview/filters.ts';
	import { showOverview } from '#lib/overview/show.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { Overview } from '#lib/server/overview.ts';
	import ComparisonFilter from './comparison-filter.svelte';
	import PeriodFilter from './period-filter.svelte';
	import ProviderFilter from './provider-filter.svelte';
	import QuestionFilter from './question-filter.svelte';

	/**
	 * The filter bar at the top of the Overview, whose every choice goes into
	 * the page's address: the period, the comparison, the providers and the
	 * questions, by their groups or one of them. A second row holds a chip for
	 * each provider, group or question chosen, which removes it, and "Clear
	 * all". The bar stays at the top as the page scrolls, except at phone
	 * width.
	 */
	let { overview }: { overview: Overview } = $props();

	const today = $derived({
		today: overview.today,
		firstDayWithAnswers: overview.firstDayWithAnswers
	});
	const on = $derived(filtersOn(overview.choice, overview.options));

	let chips: HTMLElement | undefined = $state();

	/**
	 * The bar's height, which the page gives as `--filter-bar-height`, so that
	 * what is scrolled into view comes out below the bar rather than under it.
	 */
	let height = $state(0);
	$effect(() => {
		const root = document.documentElement;
		root.style.setProperty('--filter-bar-height', `${height}px`);
		return () => root.style.removeProperty('--filter-bar-height');
	});

	/**
	 * Shows the Overview with the filters given, then moves the focus to the
	 * chip that has taken the place of the one removed, or the one before it,
	 * and to the providers' button where no chip is left.
	 */
	async function showFilters(filters: Filters, place = 0) {
		await showOverview({ ...overview.choice, ...filters });
		await tick();
		const buttons = chips?.querySelectorAll('button') ?? [];
		const next = buttons[Math.min(place, buttons.length - 1)];
		(next ?? document.getElementById('overview-providers'))?.focus();
	}
</script>

<section
	bind:offsetHeight={height}
	aria-label={m.filters()}
	class="mb-6 rounded-xl border bg-card px-4 py-3 md:sticky md:top-0 md:z-30 md:shadow-sm print:hidden"
>
	<div class="flex flex-wrap items-start gap-x-8 gap-y-3">
		<PeriodFilter choice={overview.choice} {today} />
		<ComparisonFilter
			choice={overview.choice}
			comparison={overview.comparison}
			holdsAnswers={overview.comparisonsHoldAnswers}
			firstDayWithAnswers={overview.firstDayWithAnswers}
		/>
		<div class="flex flex-wrap items-center gap-2">
			{#if overview.options.providers.length > 0}
				<ProviderFilter choice={overview.choice} options={overview.options} />
			{/if}
			{#if overview.options.questions.length > 0}
				<QuestionFilter choice={overview.choice} options={overview.options} />
			{/if}
		</div>
	</div>
	{#if on.length > 0}
		<div class="mt-3 flex flex-wrap items-center gap-2 border-t pt-3">
			<ul bind:this={chips} aria-label={m.active_filters()} class="flex flex-wrap gap-2">
				{#each on as filter, i (filter.key)}
					<li
						class="inline-flex h-7 max-w-full items-center gap-0.5 rounded-full border border-input bg-background pr-0.5 pl-2.5 text-sm"
					>
						<span class="truncate">{filter.label}</span>
						<button
							type="button"
							aria-label={m.remove_filter({ filter: filter.label })}
							class="grid size-6 shrink-0 place-items-center rounded-full text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
							onclick={() => showFilters(filter.without, i)}
						>
							<XIcon aria-hidden="true" class="size-3.5" />
						</button>
					</li>
				{/each}
			</ul>
			<Button variant="link" size="sm" onclick={() => showFilters(noFilters)}>
				{m.clear_all()}
			</Button>
		</div>
	{/if}
</section>
