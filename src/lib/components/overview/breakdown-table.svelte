<script lang="ts">
	import type { Snippet } from 'svelte';
	import ArrowDownIcon from '@lucide/svelte/icons/arrow-down';
	import ArrowUpIcon from '@lucide/svelte/icons/arrow-up';
	import ArrowUpDownIcon from '@lucide/svelte/icons/arrow-up-down';
	import * as Table from '#lib/components/ui/table/index.js';
	import * as Tooltip from '#lib/components/ui/tooltip/index.js';
	import { formatDateRange, formatNumber, formatPercentage } from '#lib/format.ts';
	import type { OpenedFigure } from '#lib/overview/answers.ts';
	import type { BreakdownRow, Column, Sort } from '#lib/overview/breakdown.ts';
	import { comparisonName } from '#lib/overview/names.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { Comparison, Metric } from '#lib/server/metrics.ts';
	import { cn } from '#lib/utils.js';
	import ChangeText from './change.svelte';

	/**
	 * A table of the Breakdown card: a row for each thing the values break
	 * down by, with the answers with a hit and the basis, each of which opens
	 * the answers behind it, the share, its interval, the comparison's share
	 * and the change. Each column sorts by a button in its header, which
	 * explains the column in a tooltip.
	 */
	let {
		rows,
		metric,
		comparison,
		sort,
		onsort,
		onopen,
		nameHeader,
		nameMeans,
		hitsMeans,
		name
	}: {
		/** In the order to show. */
		rows: BreakdownRow[];
		metric: Metric;
		comparison: Comparison;
		sort: Sort | undefined;
		/** Sorts by a column, whose button was clicked. */
		onsort: (column: Column) => void;
		/** Opens the answers behind one of a row's counts. */
		onopen: (
			figure: Pick<OpenedFigure, 'figure' | 'row' | 'metric' | 'count' | 'opener' | 'brand'> & {
				pill?: string;
			}
		) => void;
		/** The name column's header, and what it says of the column. */
		nameHeader: string;
		nameMeans: string;
		/** What the header of the answers with a hit says of the column. */
		hitsMeans: string;
		/** A row's name, as its first cell shows it. */
		name: Snippet<[BreakdownRow]>;
	} = $props();

	const headers = $derived<{ column: Column; label: string; means: string }[]>([
		{ column: 'name', label: nameHeader, means: nameMeans },
		{ column: 'hits', label: m.column_hits(), means: hitsMeans },
		{ column: 'basis', label: m.column_basis(), means: m.column_basis_means() },
		{ column: 'share', label: m.column_share(), means: m.column_share_means() },
		{ column: 'interval', label: m.column_interval(), means: m.column_interval_means() },
		{
			column: 'comparison',
			label: m.column_comparison(),
			means:
				comparison.window === null
					? m.column_no_comparison_means()
					: m.column_comparison_means({
							comparison: comparisonName(comparison.kind),
							dates: formatDateRange(comparison.window.first, comparison.window.last)
						})
		},
		{ column: 'change', label: m.column_change(), means: m.column_change_means() }
	]);
</script>

<!-- A count of a row's answers, which opens them where there are any. -->
{#snippet count(row: BreakdownRow, answers: number, figure: OpenedFigure['figure'])}
	{#if row.value.basis === 0}
		–
	{:else if answers === 0}
		{formatNumber(answers)}
	{:else}
		<button
			type="button"
			aria-haspopup="dialog"
			class="cursor-pointer rounded-sm text-foreground underline decoration-muted-foreground decoration-dotted underline-offset-4 hover:decoration-foreground hover:decoration-solid print:no-underline"
			onclick={(event) =>
				onopen({
					figure,
					row: row.row,
					metric,
					count: answers,
					opener: event.currentTarget,
					brand: row.brand.name,
					pill: row.pill
				})}
		>
			{formatNumber(answers)}
		</button>
	{/if}
{/snippet}

<Table.Root class="min-w-[54rem] tabular-nums print:min-w-0 print:text-xs">
	<Table.Header>
		<Table.Row class="hover:bg-transparent">
			{#each headers as { column, label, means } (column)}
				{@const sorted = sort?.column === column ? sort : undefined}
				<Table.Head
					scope="col"
					aria-sort={sorted === undefined
						? undefined
						: sorted.descending
							? 'descending'
							: 'ascending'}
					class={cn(
						'h-auto px-3.5 py-2 align-bottom font-medium text-muted-foreground print:px-1.5 print:whitespace-normal',
						column !== 'name' && 'text-right'
					)}
				>
					<Tooltip.Root>
						<Tooltip.Trigger
							class={cn(
								'-mx-1.5 -my-1 inline-flex cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-1 whitespace-nowrap hover:text-foreground print:whitespace-normal',
								column !== 'name' && 'flex-row-reverse',
								sorted && 'text-foreground'
							)}
							onclick={() => onsort(column)}
						>
							{label}
							{#if sorted === undefined}
								<ArrowUpDownIcon aria-hidden="true" class="size-3.5 print:hidden" />
							{:else if sorted.descending}
								<ArrowDownIcon aria-hidden="true" class="size-3.5 text-ring print:hidden" />
								<span class="sr-only">, {m.sort_descending()}</span>
							{:else}
								<ArrowUpIcon aria-hidden="true" class="size-3.5 text-ring print:hidden" />
								<span class="sr-only">, {m.sort_ascending()}</span>
							{/if}
						</Tooltip.Trigger>
						<Tooltip.Content class="max-w-xs text-left whitespace-normal">{means}</Tooltip.Content>
					</Tooltip.Root>
				</Table.Head>
			{/each}
		</Table.Row>
	</Table.Header>
	<Table.Body>
		{#each rows as row (row.key)}
			{@const { value } = row}
			<Table.Row class={cn(row.marked && 'bg-own-row hover:bg-own-row')}>
				<Table.Cell
					class={cn(
						'min-w-64 px-3.5 py-2.5 align-top whitespace-normal print:min-w-0 print:px-1.5',
						row.marked && 'shadow-[inset_3px_0_0_var(--chart-1)]',
						row.muted && 'text-muted-foreground'
					)}
				>
					{@render name(row)}
				</Table.Cell>
				<Table.Cell class="px-3.5 py-2.5 text-right align-top print:px-1.5">
					{@render count(row, value.answersWithHit, {
						metric,
						trackedBrandId: row.brand.trackedBrandId
					})}
				</Table.Cell>
				<Table.Cell class="px-3.5 py-2.5 text-right align-top print:px-1.5">
					{@render count(row, value.basis, 'basis')}
				</Table.Cell>
				<Table.Cell class="px-3.5 py-2.5 text-right align-top font-bold print:px-1.5">
					{value.rate === null ? '–' : formatPercentage(value.rate)}
				</Table.Cell>
				<Table.Cell class="px-3.5 py-2.5 text-right align-top print:px-1.5">
					{value.marginOfError === null
						? '–'
						: `${formatPercentage(value.marginOfError.low)} – ${formatPercentage(value.marginOfError.high)}`}
				</Table.Cell>
				<Table.Cell class="px-3.5 py-2.5 text-right align-top print:px-1.5">
					{value.comparison?.rate == null ? '–' : formatPercentage(value.comparison.rate)}
				</Table.Cell>
				<Table.Cell class="px-3.5 py-2.5 text-right align-top print:px-1.5">
					{#if comparison.window === null || value.change === null || value.comparison === null}
						–
					{:else}
						<ChangeText
							change={value.change}
							comparison={{ kind: comparison.kind, window: comparison.window }}
							compared={value.comparison}
							own={row.brand.own}
						/>
					{/if}
				</Table.Cell>
			</Table.Row>
		{/each}
	</Table.Body>
</Table.Root>
