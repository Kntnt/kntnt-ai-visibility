<script lang="ts">
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import { formatDate, formatDateRange } from '#lib/format.ts';
	import type { ComparisonChoice, OverviewChoice } from '#lib/overview/address.ts';
	import { showOverview } from '#lib/overview/show.ts';
	import { comparisonName } from '#lib/overview/names.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { Comparison, ComparisonKind } from '#lib/server/metrics.ts';

	/**
	 * What the values are compared with, chosen in a select that shows the
	 * fallback's choice until the user chooses, with the comparison's days
	 * beside it: whether a comparison chosen has no answers, or has answers
	 * only from the first day with answers on, and why the fallback chose
	 * what it did where it stepped down.
	 */
	let {
		choice,
		comparison,
		holdsAnswers,
		firstDayWithAnswers
	}: {
		choice: OverviewChoice;
		comparison: Comparison;
		/** Whether the window of each kind of comparison holds an answer counted under the same filters. */
		holdsAnswers: Record<ComparisonKind, boolean>;
		firstDayWithAnswers: string | null;
	} = $props();

	const kinds: ComparisonChoice[] = ['year', 'previous', 'none'];
	const nameOf = (kind: ComparisonChoice) =>
		kind === 'none' ? m.comparison_none() : comparisonName(kind);

	/** Shows the comparison chosen in the select. */
	function onchange(event: Event & { currentTarget: HTMLSelectElement }) {
		const chosen = kinds.find((kind) => kind === event.currentTarget.value);
		if (chosen) void showOverview({ ...choice, comparison: chosen });
	}

	const fallback = $derived(
		!comparison.chosenByFallback
			? null
			: comparison.kind === 'previous'
				? m.fallback_previous()
				: comparison.kind === 'none'
					? m.fallback_none()
					: null
	);
</script>

<div class="flex flex-wrap items-center gap-x-2 gap-y-1">
	<label for="overview-comparison" class="text-sm text-muted-foreground">{m.compare_with()}</label>
	<NativeSelect.Root id="overview-comparison" value={comparison.kind} {onchange}>
		{#each kinds as kind (kind)}
			<NativeSelect.Option value={kind}>{nameOf(kind)}</NativeSelect.Option>
		{/each}
	</NativeSelect.Root>
	{#if comparison.window !== null || fallback !== null}
		<p class="text-sm">
			{#if comparison.window !== null}
				<span class="text-secondary-foreground tabular-nums">
					{formatDateRange(comparison.window.first, comparison.window.last)}
				</span>
				{#if !holdsAnswers[comparison.kind]}
					· <span class="text-destructive">{m.comparison_no_answers()}</span>
				{:else if firstDayWithAnswers !== null && comparison.window.first < firstDayWithAnswers}
					·
					<span class="text-secondary-foreground">
						{m.comparison_answers_from({ day: formatDate(firstDayWithAnswers) })}
					</span>
				{/if}
			{/if}
			{#if fallback !== null}
				<span class="block text-xs text-muted-foreground">{fallback}</span>
			{/if}
		</p>
	{/if}
</div>
