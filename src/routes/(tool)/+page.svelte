<script lang="ts">
	import { resolve } from '$app/paths';
	import AnswersSheet from '#lib/components/overview/answers-sheet.svelte';
	import Breakdown from '#lib/components/overview/breakdown.svelte';
	import ChangeRecords from '#lib/components/overview/change-records.svelte';
	import ComparisonNotice from '#lib/components/overview/comparison-notice.svelte';
	import DownloadMenu from '#lib/components/overview/download-menu.svelte';
	import FilterBar from '#lib/components/overview/filter-bar.svelte';
	import HowToRead from '#lib/components/overview/how-to-read.svelte';
	import MetricCard from '#lib/components/overview/metric-card.svelte';
	import OverTime from '#lib/components/overview/over-time.svelte';
	import PrintPreview from '#lib/components/overview/print-preview.svelte';
	import PrintedFilters from '#lib/components/overview/printed-filters.svelte';
	import { daysFrom } from '#lib/days.ts';
	import { formatDate, formatDateRange } from '#lib/format.ts';
	import { overviewQuery } from '#lib/overview/address.ts';
	import type { OpenedFigure } from '#lib/overview/answers.ts';
	import { filtersOn } from '#lib/overview/filters.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { Section } from '#lib/settings/sections.ts';
	import type { Missing } from '../../worker/settings/missing.ts';
	import type { PageProps } from './$types';

	/** The Overview of the measurement, for the period, comparison and filters its address chooses. */
	let { data }: PageProps = $props();

	// The Overview is missing only where the root layout shows a notice instead of this page.
	const overview = $derived(data.overview!);
	const period = $derived(overview.choice.period);

	/** What the settings still lack, which the note lists. */
	const missing = $derived(data.missing!);

	/** What the note calls each thing the settings can lack. */
	const missingInWords: Record<Missing, () => string> = {
		schedule: m.missing_schedule,
		provider: m.missing_provider,
		'own-brand': m.missing_own_brand,
		question: m.missing_question
	};

	/** The section of Settings that sets each thing the settings can lack. */
	const missingFrom: Record<Missing, Section> = {
		schedule: 'schedule',
		provider: 'providers',
		'own-brand': 'tracked-brands',
		question: 'questions'
	};

	/** The note's link to Settings: to the section where the one thing missing is set, or, with more, to Settings. */
	const settingsLink = $derived(
		resolve(
			missing.length === 1 ? `/(tool)/settings#${missingFrom[missing[0]]}` : '/(tool)/settings'
		)
	);

	/** The figure whose answers the side sheet shows, if it is open. */
	let opened: OpenedFigure | undefined = $state.raw();
	// The period by its days, so that the answers are of the days the figures are, even after midnight.
	const answersQuery = $derived(overviewQuery({ ...overview.choice, preset: null }));

	/**
	 * Opens the side sheet of the answers behind a figure, of the own brand's
	 * unless another brand is given, with what picked them: the row of a
	 * table it is in, if any, the period and the filters.
	 */
	function openAnswers({
		pill,
		...figure
	}: Pick<OpenedFigure, 'figure' | 'row' | 'metric' | 'count' | 'opener'> &
		Partial<Pick<OpenedFigure, 'brand'>> & { pill?: string }) {
		opened = {
			brand: overview.ownBrand!,
			...figure,
			pills: [
				...(pill === undefined ? [] : [pill]),
				formatDateRange(period.first, period.last),
				...filtersOn(overview.choice, overview.options).map((filter) => filter.label)
			]
		};
	}
</script>

<svelte:head>
	<title>{m.page_title({ page: m.overview() })}</title>
</svelte:head>

{#if overview.ownBrand !== null}
	<FilterBar {overview} />
{/if}

<header class="mb-5 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
	<div>
		<h1 class="text-3xl font-bold tracking-tight print:hidden">{m.overview()}</h1>
		<!-- A printout stands on its own, so it says whose it is. -->
		<h1 class="hidden text-3xl font-bold tracking-tight print:block">
			{m.report_title({ organisation: data.organisation?.name ?? '' })}
		</h1>
		{#if overview.ownBrand !== null}
			{@const summary = {
				brand: overview.ownBrand,
				period: formatDateRange(period.first, period.last),
				days: m.days({ count: daysFrom(period.first, period.last) })
			}}
			<p class="mt-1.5 max-w-[75ch] text-secondary-foreground">
				{#if overview.comparison.window === null}
					{m.overview_summary_alone(summary)}
				{:else}
					{m.overview_summary_compared({
						...summary,
						comparison: formatDateRange(
							overview.comparison.window.first,
							overview.comparison.window.last
						)
					})}
				{/if}
			</p>
			<PrintedFilters {overview} />
		{/if}
	</div>
	{#if overview.ownBrand !== null}
		<div class="flex flex-wrap items-center gap-2">
			<DownloadMenu choice={overview.choice} />
			<PrintPreview />
		</div>
	{/if}
</header>

{#if overview.ownBrand !== null}
	<ComparisonNotice
		choice={overview.choice}
		comparison={overview.comparison}
		holdsAnswers={overview.comparisonsHoldAnswers}
	/>
{/if}

{#if missing.length > 0}
	<!-- What an administrator has left to do in Settings, which a printout leaves out. -->
	<section
		aria-labelledby="settings-missing"
		class="mb-4 flex max-w-[75ch] flex-col gap-3 rounded-xl border bg-card px-5 py-4 print:hidden"
	>
		<h2 id="settings-missing" class="text-lg font-semibold">
			{m.note_settings_missing_title()}
		</h2>
		<div>
			<p>{m.note_settings_missing_text()}</p>
			<ul class="mt-1 list-disc pl-6">
				{#each missing as lacking (lacking)}
					<li>{missingInWords[lacking]()}</li>
				{/each}
			</ul>
		</div>
		{#if data.administrator}
			<p>
				<a class="underline" href={settingsLink}>
					{m.note_settings_missing_link()}
				</a>
			</p>
		{:else}
			<p>{m.note_settings_missing_observer()}</p>
		{/if}
	</section>
{/if}
{#if overview.ownBrand !== null && overview.values.basis === 0}
	<p class="mb-4 rounded-xl border border-input bg-muted px-4 py-3">{m.note_no_answers()}</p>
{/if}

{#if overview.awaitingAnalysis.from !== null}
	<p class="mb-3 text-sm text-secondary-foreground">
		{m.note_awaiting_analysis({
			count: overview.awaitingAnalysis.answers,
			date: formatDate(overview.awaitingAnalysis.from)
		})}
	</p>
{/if}

{#if overview.ownBrand !== null}
	<div class="grid gap-4 lg:grid-cols-3 print:grid-cols-3">
		{#each ['exposure', 'mention', 'citation'] as const as metric (metric)}
			<MetricCard
				{metric}
				value={overview.values[metric]}
				comparison={overview.comparison}
				brand={overview.ownBrand}
				brandId={overview.ownBrandId!}
				onopen={openAnswers}
			/>
		{/each}
	</div>

	<OverTime
		choice={overview.choice}
		daily={overview.daily}
		comparison={overview.comparison}
		records={overview.changeRecords}
	/>

	<Breakdown {overview} onopen={openAnswers} />

	<ChangeRecords records={overview.changeRecords} />

	<HowToRead brand={overview.ownBrand} />

	<AnswersSheet bind:opened query={answersQuery} timeZone={overview.timeZone} />
{/if}
