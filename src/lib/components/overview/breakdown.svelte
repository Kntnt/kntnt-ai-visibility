<script lang="ts">
	import type { Snippet } from 'svelte';
	import * as Tabs from '#lib/components/ui/tabs/index.js';
	import * as Tooltip from '#lib/components/ui/tooltip/index.js';
	import { languages } from '#lib/language.ts';
	import { formatDayOfMonth } from '#lib/format.ts';
	import type { OpenedFigure } from '#lib/overview/answers.ts';
	import {
		breakdownTabs,
		type BreakdownRow,
		rowsInOrder,
		sortOnClick,
		type BreakdownTab,
		type Column,
		type Sort
	} from '#lib/overview/breakdown.ts';
	import { questionInChip, startOf, toggledGroups } from '#lib/overview/filters.ts';
	import { showOverview } from '#lib/overview/show.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { providerName } from '#lib/providers.ts';
	import type { Metric } from '#lib/server/metrics.ts';
	import type { Overview } from '#lib/server/overview.ts';
	import { cn } from '#lib/utils.js';
	import BreakdownTable from './breakdown-table.svelte';
	import QuestionStatus from './question-status.svelte';

	/**
	 * The Breakdown card: the values of the period in tables, one to a tab,
	 * by question, by brand, by provider and by group, in the metric its
	 * switch chooses. Under each question are its groups, each a pill that
	 * toggles a filter on it, and a mark if it is paused or deleted. The
	 * metric, the tab and the group table's grouping go into the page's
	 * address; each table keeps its own sort while the page is open.
	 */
	let {
		overview,
		onopen
	}: {
		overview: Overview;
		/** Opens the answers behind one of a row's counts. */
		onopen: (
			figure: Pick<OpenedFigure, 'figure' | 'row' | 'metric' | 'count' | 'opener' | 'brand'> & {
				pill?: string;
			}
		) => void;
	} = $props();

	const id = $props.id();
	const { choice, breakdown, comparison } = $derived(overview);
	const ownBrand = $derived(overview.ownBrand!);

	// What the address chooses, changed here at once, ahead of the address, which then confirms it.
	let metric = $derived(choice.metric);
	let tab = $derived(choice.tab);
	let grouping = $derived(
		breakdown.groupings.find((g) => g.grouping === choice.grouping) ?? breakdown.groupings[0]
	);

	/** Shows another metric, tab or grouping, and keeps it in the address. */
	function show(changed: Partial<Pick<typeof choice, 'metric' | 'tab' | 'grouping'>>) {
		void showOverview({ ...choice, metric, tab, grouping: groupingChosen(), ...changed });
	}

	/** The grouping chosen, as the address keeps it: none for the first. */
	const groupingChosen = () =>
		grouping === undefined || grouping === breakdown.groupings[0] ? undefined : grouping.grouping;

	const metrics: { metric: Metric; label: () => string; name: () => string }[] = [
		{ metric: 'exposure', label: m.breakdown_exposure, name: m.exposure_rate },
		{ metric: 'mention', label: m.breakdown_mention, name: m.mention_rate },
		{ metric: 'citation', label: m.breakdown_citation, name: m.citation_rate }
	];

	const tabLabels: Record<BreakdownTab, () => string> = {
		question: m.tab_question,
		brand: m.tab_brand,
		provider: m.tab_provider,
		group: m.tab_group
	};

	const hitsMeans: Record<Metric, (inputs: { brand: string }) => string> = {
		exposure: m.column_hits_exposure_means,
		mention: m.column_hits_mention_means,
		citation: m.column_hits_citation_means
	};

	/** The own brand, whose values the provider and group tables give. */
	const own = $derived({ trackedBrandId: overview.ownBrandId!, name: ownBrand, own: true });

	/** Each table's rows, before any sort: in the order of the settings. */
	const rows = $derived<Record<BreakdownTab, BreakdownRow[]>>({
		question: breakdown.questions.map((q) => ({
			key: `question ${q.questionId}`,
			name: q.text,
			value: q[metric],
			brand: own,
			row: { question: q.questionId },
			pill: m.chip_question({ question: startOf(q.text, questionInChip) })
		})),
		brand: breakdown.brands.map((b) => ({
			key: `brand ${b.trackedBrandId}`,
			name: b.name,
			value: b[metric],
			brand: { trackedBrandId: b.trackedBrandId, name: b.name, own: b.own },
			pill: b.own ? undefined : m.pill_brand({ brand: b.name }),
			marked: b.own
		})),
		provider: breakdown.providers.map((p) => ({
			key: `provider ${p.provider}`,
			name: providerName(p.provider),
			value: p[metric],
			brand: own,
			row: { provider: p.provider },
			pill: m.chip_provider({ provider: providerName(p.provider) })
		})),
		group: groupRows(grouping)
	});

	/** The group table's rows, of the grouping chosen; none where there is none. */
	function groupRows(chosen: typeof grouping): BreakdownRow[] {
		if (chosen === undefined) return [];
		const { grouping: name, groups } = chosen;
		return groups.map((g) => ({
			key: `group ${JSON.stringify([name, g.group])}`,
			name: g.group,
			value: g[metric],
			brand: own,
			row: { grouping: name, group: g.group },
			pill:
				g.group === null
					? m.pill_no_group({ grouping: name })
					: m.chip_group({ grouping: name, group: g.group }),
			muted: g.group === null
		}));
	}

	/** Each question's status and groups, by the key of its row. */
	const questions = $derived(
		new Map(breakdown.questions.map((q) => [`question ${q.questionId}`, q]))
	);

	/** Whether the group is among those the filters choose. */
	const isChosen = (grouping: string, group: string) =>
		choice.groups.some((g) => g.grouping === grouping && g.groups.includes(group));

	/** Toggles the filter on the group, which leaves out the one question, if one is chosen. */
	function toggleGroup(grouping: string, group: string) {
		void showOverview({
			...choice,
			metric,
			tab,
			grouping: groupingChosen(),
			question: undefined,
			groups: toggledGroups(choice.groups, grouping, group, overview.options)
		});
	}

	/** The models that answered for each provider in the period, by the key of its row. */
	const models = $derived(
		new Map(breakdown.providers.map((p) => [`provider ${p.provider}`, p.models]))
	);

	/** Each table's sort, kept while the page is open. */
	let sorts: Partial<Record<BreakdownTab, Sort>> = $state({});
	/**
	 * The order each table was last shown in, by its rows' keys, which its next
	 * sort starts from. Showing a table changes nothing it shows, so this is
	 * no state.
	 */
	const lastShown: Partial<Record<BreakdownTab, string[]>> = {};
	const compareNames = $derived(new Intl.Collator(languages[getLocale()].tag).compare);

	/** The rows of a table in the order to show, which it is then last shown in. */
	function ordered(table: BreakdownTab, unsorted: BreakdownRow[], sort: Sort | undefined) {
		const shown = rowsInOrder(unsorted, lastShown[table] ?? [], sort, compareNames);
		lastShown[table] = shown.map((r) => r.key);
		return shown;
	}

	const shown = $derived<Record<BreakdownTab, BreakdownRow[]>>({
		question: ordered('question', rows.question, sorts.question),
		brand: ordered('brand', rows.brand, sorts.brand),
		provider: ordered('provider', rows.provider, sorts.provider),
		group: ordered('group', rows.group, sorts.group)
	});

	const sortBy = (table: BreakdownTab) => (column: Column) => {
		sorts[table] = sortOnClick(sorts[table], column);
	};

	const metricName = $derived(metrics.find((x) => x.metric === metric)!.name());
</script>

{#snippet questionName(row: BreakdownRow)}
	{@const question = questions.get(row.key)!}
	<span class="block leading-snug">{question.text}</span>
	{#if question.groups.length > 0 || question.status !== 'active'}
		<span class="mt-1 flex flex-wrap gap-1">
			{#each question.groups as { grouping, group } (grouping)}
				{@const on = isChosen(grouping, group)}
				<Tooltip.Root>
					<Tooltip.Trigger>
						{#snippet child({ props })}
							<button
								{...props}
								type="button"
								aria-pressed={on}
								class={cn(
									'cursor-pointer rounded-full border px-2 text-xs leading-5 whitespace-nowrap',
									on
										? 'border-ring bg-own-row text-foreground'
										: 'border-input text-secondary-foreground hover:border-muted-foreground hover:text-foreground'
								)}
								onclick={() => toggleGroup(grouping, group)}
							>
								{group}
							</button>
						{/snippet}
					</Tooltip.Trigger>
					<Tooltip.Content>
						{on
							? m.remove_filter({ filter: m.chip_group({ grouping, group }) })
							: m.pill_group_on({ grouping, group })}
					</Tooltip.Content>
				</Tooltip.Root>
			{/each}
			<QuestionStatus status={question.status} />
		</span>
	{/if}
{/snippet}

{#snippet brandName(row: BreakdownRow)}
	<span class="flex flex-wrap items-center gap-x-2 gap-y-1">
		{row.brand.name}
		{#if row.brand.own}
			<span
				class="inline-block rounded-full border border-input px-2 text-xs whitespace-nowrap text-secondary-foreground"
			>
				{m.own_brand()}
			</span>
		{/if}
	</span>
{/snippet}

{#snippet providerRowName(row: BreakdownRow)}
	{@const answered = models.get(row.key) ?? []}
	<span class="font-medium">{row.name}</span>
	{#if answered.length > 0}
		<ul class="mt-0.5 text-xs text-secondary-foreground">
			{#each answered as { model, first, last }, i (i)}
				<li>
					<code class="font-mono">{model}</code>
					{#if answered.length > 1}
						<span class="text-nowrap">
							{i === 0
								? m.model_until({ date: formatDayOfMonth(last) })
								: m.model_from({ date: formatDayOfMonth(first) })}
						</span>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
{/snippet}

{#snippet groupName(row: BreakdownRow)}
	{row.name ?? m.no_group()}
{/snippet}

<section aria-labelledby={id} class="mt-4 rounded-xl border bg-card px-5 py-4">
	<div class="flex flex-wrap items-start justify-between gap-x-5 gap-y-3 print:break-after-avoid">
		<div>
			<h2 {id} class="text-lg font-semibold">{m.breakdown()}</h2>
			<p class="mt-1 max-w-[80ch] text-sm text-secondary-foreground">
				{m.breakdown_text({ metric: metricName, brand: ownBrand })}
			</p>
		</div>
		<div class="flex items-center gap-2 print:hidden">
			<span id="{id}-metric" class="text-sm text-muted-foreground">{m.breakdown_metric()}</span>
			<div
				role="group"
				aria-labelledby="{id}-metric"
				class="inline-flex overflow-hidden rounded-lg border border-input"
			>
				{#each metrics as option (option.metric)}
					<button
						type="button"
						aria-pressed={metric === option.metric}
						class={cn(
							'h-8 cursor-pointer px-3 text-sm whitespace-nowrap not-first:border-l not-first:border-input',
							metric === option.metric
								? 'bg-primary text-primary-foreground'
								: 'text-secondary-foreground hover:text-foreground'
						)}
						onclick={() => {
							metric = option.metric;
							show({ metric: option.metric });
						}}
					>
						{option.label()}
					</button>
				{/each}
			</div>
		</div>
	</div>

	<Tabs.Root
		value={tab}
		onValueChange={(value) => {
			tab = value as BreakdownTab;
			show({ tab });
		}}
		class="mt-3 gap-0"
	>
		<div class="overflow-x-auto border-b">
			<Tabs.List
				variant="line"
				aria-label={m.breakdown_tables()}
				class="h-auto gap-0.5 rounded-none p-0"
			>
				{#each breakdownTabs as table (table)}
					<Tabs.Trigger
						value={table}
						class="h-auto flex-none cursor-pointer rounded-none border-0 px-3 py-2.5 text-[15px] text-secondary-foreground after:bg-ring group-data-horizontal/tabs:after:bottom-0 hover:text-foreground dark:text-secondary-foreground data-active:text-foreground dark:data-active:text-foreground"
					>
						{tabLabels[table]()}
					</Tabs.Trigger>
				{/each}
			</Tabs.List>
		</div>

		<Tabs.Content value="question" class="pt-3">
			{@render printedHeading('question')}
			{@render table(
				'question',
				m.column_question(),
				m.column_question_means(),
				questionName,
				shown.question
			)}
		</Tabs.Content>
		<Tabs.Content value="brand" class="pt-3">
			{@render printedHeading('brand')}
			{@render table('brand', m.column_brand(), m.column_brand_means(), brandName, shown.brand)}
		</Tabs.Content>
		<Tabs.Content value="provider" class="pt-3">
			{@render printedHeading('provider')}
			{@render table(
				'provider',
				m.column_provider(),
				m.column_provider_means(),
				providerRowName,
				shown.provider
			)}
		</Tabs.Content>
		<Tabs.Content value="group" class="pt-3">
			{#if grouping === undefined}
				{@render printedHeading('group')}
				<p class="text-sm text-muted-foreground">{m.no_groupings()}</p>
			{:else}
				{#if breakdown.groupings.length > 1}
					<div class="mb-2.5 flex items-center gap-2 print:hidden">
						<span id="{id}-grouping" class="text-sm text-muted-foreground">
							{m.breakdown_grouping()}
						</span>
						<div
							role="group"
							aria-labelledby="{id}-grouping"
							class="inline-flex overflow-hidden rounded-lg border border-input"
						>
							{#each breakdown.groupings as option (option.grouping)}
								<button
									type="button"
									aria-pressed={grouping === option}
									class={cn(
										'h-8 cursor-pointer px-3 text-sm whitespace-nowrap not-first:border-l not-first:border-input',
										grouping === option
											? 'bg-primary text-primary-foreground'
											: 'text-secondary-foreground hover:text-foreground'
									)}
									onclick={() => {
										grouping = option;
										show({ grouping: groupingChosen() });
									}}
								>
									{option.grouping}
								</button>
							{/each}
						</div>
					</div>
				{/if}
				<!-- A printout shows the table of each grouping, the one chosen in its order. -->
				<div class="print:space-y-4">
					{#each breakdown.groupings as each (each.grouping)}
						<div class={each === grouping ? undefined : 'hidden print:block'}>
							<h3 class="mb-2 hidden font-semibold print:block">
								{m.printed_group_table({ grouping: each.grouping, metric: metricName })}
							</h3>
							{@render table(
								'group',
								each.grouping,
								m.column_group_means({ grouping: each.grouping }),
								groupName,
								each === grouping
									? shown.group
									: rowsInOrder(groupRows(each), lastShown.group ?? [], sorts.group, compareNames)
							)}
						</div>
					{/each}
				</div>
			{/if}
		</Tabs.Content>
	</Tabs.Root>

	<p class="mt-3 max-w-[90ch] text-xs text-muted-foreground">{m.breakdown_footnote()}</p>
</section>

<!-- The heading of a tab's panel, which only a printout shows, since it shows every panel and no tabs. -->
{#snippet printedHeading(which: BreakdownTab)}
	<h3 class="mb-2 hidden font-semibold print:block">
		{m.printed_table({ table: tabLabels[which](), metric: metricName })}
	</h3>
{/snippet}

{#snippet table(
	which: BreakdownTab,
	nameHeader: string,
	nameMeans: string,
	name: Snippet<[BreakdownRow]>,
	rows: BreakdownRow[]
)}
	{#if rows.length === 0}
		<p class="text-sm text-muted-foreground">{m.breakdown_no_rows()}</p>
	{:else}
		<BreakdownTable
			{rows}
			{metric}
			{comparison}
			sort={sorts[which]}
			onsort={sortBy(which)}
			{onopen}
			{nameHeader}
			{nameMeans}
			hitsMeans={hitsMeans[metric]({
				brand: which === 'brand' ? m.column_hits_brand() : ownBrand
			})}
			{name}
		/>
	{/if}
{/snippet}
