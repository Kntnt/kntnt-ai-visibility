<script lang="ts">
	import { formatDateRange } from '#lib/format.ts';
	import { comparisonName } from '#lib/overview/names.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { providerName } from '#lib/overview/filters.ts';
	import type { Overview } from '#lib/server/overview.ts';

	/**
	 * What the Overview was printed with, which only a printout shows, since
	 * it has no filter bar: the period, the comparison, the providers, the
	 * questions and the competitors in the charts.
	 */
	let { overview }: { overview: Overview } = $props();

	const { choice, comparison, options, daily } = $derived(overview);

	const filters = $derived([
		{ name: m.period(), value: formatDateRange(choice.period.first, choice.period.last) },
		{
			name: m.compare_with(),
			value:
				comparison.window === null
					? m.comparison_none()
					: m.report_compared_with({
							comparison: comparisonName(comparison.kind),
							dates: formatDateRange(comparison.window.first, comparison.window.last)
						})
		},
		{
			name: m.providers(),
			value:
				choice.providers.length === 0
					? m.report_all()
					: choice.providers.map((provider) => providerName(provider, options)).join(', ')
		},
		{
			name: m.questions(),
			value:
				options.questions.find((q) => q.id === choice.question)?.text ??
				(choice.groups.length === 0
					? m.report_all()
					: choice.groups
							.flatMap(({ grouping, groups }) =>
								groups.map((group) => m.chip_group({ grouping, group }))
							)
							.join(', '))
		},
		{
			name: m.report_competitors(),
			value:
				daily.competitors
					.filter((c) => choice.show.includes(c.trackedBrandId))
					.map((c) => c.name)
					.join(', ') || m.report_no_competitors()
		}
	]);
</script>

<dl class="mt-3 hidden grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-0.5 text-sm print:grid">
	{#each filters as { name, value } (name)}
		<dt class="text-secondary-foreground">{name}</dt>
		<dd>{value}</dd>
	{/each}
</dl>
