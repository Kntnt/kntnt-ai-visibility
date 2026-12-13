<script lang="ts">
	import InfoIcon from '@lucide/svelte/icons/info';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Tooltip from '#lib/components/ui/tooltip/index.js';
	import { formatMargin, formatNumber, formatPercentage } from '#lib/format.ts';
	import type { OpenedFigure } from '#lib/overview/answers.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { Comparison, Metric, Value } from '#lib/server/metrics.ts';
	import ChangeText from './change.svelte';
	import Explained from './explained.svelte';

	/**
	 * A card of one of the own brand's metrics in the period: its name, with
	 * a button for its definition; its value, with half the width of its
	 * interval; the basis and the answers with a hit, each of which opens the
	 * answers behind it; and the change from the comparison's value.
	 */
	let {
		metric,
		value,
		comparison,
		brand,
		brandId,
		onopen
	}: {
		metric: Metric;
		value: Value;
		comparison: Comparison;
		brand: string;
		brandId: string;
		/** Opens the answers behind one of the card's counts. */
		onopen: (figure: Pick<OpenedFigure, 'figure' | 'metric' | 'count' | 'opener'>) => void;
	} = $props();

	const texts = {
		exposure: {
			name: m.exposure_rate,
			means: m.exposure_rate_means,
			definition: m.exposure_rate_definition,
			hits: m.card_hits_exposure
		},
		mention: {
			name: m.mention_rate,
			means: m.mention_rate_means,
			definition: m.mention_rate_definition,
			hits: m.card_hits_mention
		},
		citation: {
			name: m.citation_rate,
			means: m.citation_rate_means,
			definition: m.citation_rate_definition,
			hits: m.card_hits_citation
		}
	} satisfies Record<Metric, Record<string, unknown>>;

	const id = $props.id();
	const text = $derived(texts[metric]);
	const interval = $derived(
		value.marginOfError === null
			? [m.no_answers()]
			: [
					m.value_interval({
						low: formatPercentage(value.marginOfError.low),
						high: formatPercentage(value.marginOfError.high)
					}),
					m.value_margin({ margin: formatMargin(value.marginOfError) })
				]
	);
</script>

<!-- A count that opens the answers behind it, where there are any. -->
{#snippet count(answers: number, label: string, figure: OpenedFigure['figure'])}
	{#if answers === 0}
		<span class="tabular-nums">{label}</span>
	{:else}
		<button
			type="button"
			aria-haspopup="dialog"
			class="cursor-pointer rounded-sm text-foreground tabular-nums underline decoration-muted-foreground underline-offset-4 hover:decoration-foreground print:no-underline"
			onclick={(event) => onopen({ figure, metric, count: answers, opener: event.currentTarget })}
		>
			{label}
		</button>
	{/if}
{/snippet}

<section aria-labelledby={id} class="flex flex-col gap-0.5 rounded-xl border bg-card px-5 py-4">
	<div class="flex items-center gap-2">
		<h2 {id} class="text-lg font-semibold">{text.name()}</h2>
		<Tooltip.Root>
			<Tooltip.Trigger>
				{#snippet child({ props })}
					<Button
						{...props}
						variant="ghost"
						size="icon-sm"
						class="rounded-full text-secondary-foreground"
						aria-label={text.means()}
					>
						<InfoIcon aria-hidden="true" />
					</Button>
				{/snippet}
			</Tooltip.Trigger>
			<Tooltip.Content>{text.definition({ brand })}</Tooltip.Content>
		</Tooltip.Root>
	</div>
	<Explained lines={interval} class="mt-2 mb-1 flex w-max max-w-full items-baseline gap-2.5">
		<span class="text-4xl leading-none font-bold tracking-tight tabular-nums">
			{value.rate === null ? '–' : formatPercentage(value.rate)}
		</span>
		{#if value.marginOfError !== null}
			<span class="text-lg whitespace-nowrap text-secondary-foreground tabular-nums">
				± {formatMargin(value.marginOfError)}
			</span>
		{/if}
	</Explained>
	<p class="text-secondary-foreground">
		{m.card_basis_label()}
		{@render count(value.basis, m.answers({ count: value.basis }), 'basis')} ·
		{@render count(value.answersWithHit, `${formatNumber(value.answersWithHit)} ${text.hits()}`, {
			metric,
			trackedBrandId: brandId
		})}
	</p>
	<p class="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1">
		{#if comparison.window === null}
			<span class="text-sm text-muted-foreground">{m.card_no_comparison()}</span>
		{:else if value.change === null || value.comparison === null}
			<span class="text-sm text-muted-foreground">{m.card_nothing_to_compare()}</span>
		{:else}
			<ChangeText
				change={value.change}
				comparison={{ kind: comparison.kind, window: comparison.window }}
				compared={value.comparison}
				own
			/>
			<span class="text-sm text-muted-foreground">
				{comparison.kind === 'year'
					? m.card_versus_year({ share: formatPercentage(value.comparison.rate ?? 0) })
					: m.card_versus_previous({ share: formatPercentage(value.comparison.rate ?? 0) })}
			</span>
		{/if}
	</p>
</section>
