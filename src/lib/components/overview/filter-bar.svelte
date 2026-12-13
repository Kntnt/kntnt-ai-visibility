<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import type { Overview } from '#lib/server/overview.ts';
	import ComparisonFilter from './comparison-filter.svelte';
	import PeriodFilter from './period-filter.svelte';

	/**
	 * The filter bar at the top of the Overview, whose every choice goes into
	 * the page's address: the period and the comparison.
	 */
	let { overview }: { overview: Overview } = $props();

	const today = $derived({
		today: overview.today,
		firstDayWithAnswers: overview.firstDayWithAnswers
	});
</script>

<section
	aria-label={m.filters()}
	class="mb-6 flex flex-wrap items-start gap-x-8 gap-y-3 rounded-xl border bg-card px-4 py-3"
>
	<PeriodFilter choice={overview.choice} {today} />
	<ComparisonFilter
		choice={overview.choice}
		comparison={overview.comparison}
		holdsAnswers={overview.comparisonsHoldAnswers}
		firstDayWithAnswers={overview.firstDayWithAnswers}
	/>
</section>
