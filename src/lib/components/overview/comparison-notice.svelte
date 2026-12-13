<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { formatDateRange } from '#lib/format.ts';
	import type { OverviewChoice } from '#lib/overview/address.ts';
	import { showOverview } from '#lib/overview/show.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { Comparison, ComparisonKind } from '#lib/server/metrics.ts';

	/**
	 * A notice where the comparison the user chose holds no answers, so that
	 * no change can be shown, which offers the other kind of comparison in one
	 * click where that one holds answers.
	 */
	let {
		choice,
		comparison,
		holdsAnswers
	}: {
		choice: OverviewChoice;
		comparison: Comparison;
		/** Whether the window of each kind of comparison holds an answer counted under the same filters. */
		holdsAnswers: Record<ComparisonKind, boolean>;
	} = $props();

	const texts = {
		year: { notice: m.notice_no_answers_year, other: 'previous', offer: m.compare_with_previous },
		previous: { notice: m.notice_no_answers_previous, other: 'year', offer: m.compare_with_year }
	} as const;

	/** Shows the other kind of comparison, and keeps the focus in the comparison's select. */
	async function compareWith(kind: ComparisonKind) {
		await showOverview({ ...choice, comparison: kind });
		document.getElementById('overview-comparison')?.focus();
	}
</script>

{#if !comparison.chosenByFallback && comparison.window !== null && !holdsAnswers[comparison.kind]}
	{@const text = texts[comparison.kind]}
	<div
		class="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-input bg-muted px-4 py-3"
	>
		<p>
			{text.notice({ dates: formatDateRange(comparison.window.first, comparison.window.last) })}
		</p>
		{#if holdsAnswers[text.other]}
			<Button variant="outline" size="sm" onclick={() => compareWith(text.other)}>
				{text.offer()}
			</Button>
		{/if}
	</div>
{/if}
