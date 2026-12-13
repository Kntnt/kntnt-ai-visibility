<script lang="ts">
	import {
		formatChange,
		formatDateRange,
		formatNumber,
		formatPercentage,
		formatPoints
	} from '#lib/format.ts';
	import { comparisonName } from '#lib/overview/names.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { Days } from '#lib/days.ts';
	import type { Change, ComparisonKind, Share } from '#lib/server/metrics.ts';
	import Explained from './explained.svelte';

	/**
	 * A change from the comparison's value, as `{arrow} {sign}{points} pp`. A
	 * clear change of the own brand is bold, blue when up and orange when
	 * down; a competitor's is never coloured. One that isn't clear is grey and
	 * in parentheses, whosever it is. Its tooltip gives the comparison's days,
	 * value and basis, and the change's interval.
	 */
	let {
		change,
		comparison,
		compared,
		own
	}: {
		change: Change;
		/** The comparison, with its kind and days. */
		comparison: { kind: ComparisonKind; window: Days };
		/** The comparison's value. */
		compared: Share;
		/** Whether it is the own brand's change. */
		own: boolean;
	} = $props();

	const text = $derived(formatChange(change.points));
	const marking = $derived(
		!change.clear
			? 'text-muted-foreground'
			: !own || Math.abs(change.points) < 0.05
				? 'font-medium'
				: change.points > 0
					? 'font-semibold text-up'
					: 'font-semibold text-down'
	);
	const lines = $derived([
		m.change_comparison({
			comparison: comparisonName(comparison.kind),
			dates: formatDateRange(comparison.window.first, comparison.window.last),
			share: compared.rate === null ? '–' : formatPercentage(compared.rate),
			basis: formatNumber(compared.basis)
		}),
		m.change_interval({
			change: formatPoints(change.points),
			low: formatPoints(change.marginOfError.low),
			high: formatPoints(change.marginOfError.high),
			unit: m.percentage_points()
		}),
		...(change.clear ? [] : [m.change_not_clear()])
	]);
</script>

<Explained {lines} class="whitespace-nowrap tabular-nums {marking}">
	{change.clear ? text : `(${text})`}
</Explained>
