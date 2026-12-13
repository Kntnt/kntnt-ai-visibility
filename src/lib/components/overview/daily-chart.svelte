<script lang="ts" module>
	// What measures the width of a text, once the page has drawn.
	let measure: CanvasRenderingContext2D | null = null;

	/** The width of a text in the chart's labels, in pixels, or an estimate before the page has drawn. */
	function textWidth(text: string): number {
		if (typeof document === 'undefined') return text.length * 6.5;
		measure ??= document.createElement('canvas').getContext('2d');
		if (measure === null) return text.length * 6.5;
		measure.font = `11px ${getComputedStyle(document.body).fontFamily}`;
		return Math.ceil(measure.measureText(text).width);
	}
</script>

<script lang="ts">
	import {
		Area,
		Axis,
		Chart,
		Highlight,
		Layer,
		Spline,
		Text,
		Tooltip as ChartTooltip,
		type ChartState
	} from 'layerchart';
	import * as ChartUI from '#lib/components/ui/chart/index.js';
	import { printing } from '#lib/components/frame/printing.svelte.ts';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import * as Tooltip from '#lib/components/ui/tooltip/index.js';
	import {
		formatDate,
		formatDayOfMonth,
		formatNumber,
		formatPercentage,
		formatWholePercentage
	} from '#lib/format.ts';
	import {
		axisTicks,
		axisTop,
		dayTicks,
		labelsCrowd,
		printedWidth,
		type ChartSeries
	} from '#lib/overview/charts.ts';
	import { comparisonName } from '#lib/overview/names.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { ChangeKind } from '#lib/server/db/schema.ts';
	import type { Days } from '#lib/days.ts';
	import type { ComparisonKind, Share } from '#lib/server/metrics.ts';

	/**
	 * A chart of the daily values of one metric: each brand's curve of the 28
	 * days up to each day of the period, the own brand's with its 95% band, a
	 * day with no answers leaving a gap; with one to three competitors, each
	 * one's name at its curve's end, unless the names crowd; the own brand's
	 * curve in the comparison, dashed and drawn over the period's days, unless
	 * it is hidden; and a triangle on the baseline on the day of each change
	 * record. A button shows it as a table instead. The crosshair is shared
	 * with the other charts of the ChartGroup it is drawn in, and the keyboard
	 * steps it a day at a time.
	 */
	let {
		name,
		days,
		series,
		comparison,
		records
	}: {
		/** The metric's name, such as "Exposure rate". */
		name: string;
		/** The period's days, oldest first, each with the comparison's day in its place. */
		days: { day: string; comparisonDay: string | null }[];
		/** The brands' curves, the own brand's first. */
		series: ChartSeries[];
		/**
		 * The own brand's curve in the comparison, with the comparison's kind
		 * and days, and whether the curve is hidden, though its values are
		 * still read; null without a comparison.
		 */
		comparison: { kind: ComparisonKind; window: Days; shares: Share[]; hidden: boolean } | null;
		/** The period's change records. */
		records: { day: string; kind: ChangeKind; description: string }[];
	} = $props();

	const kinds: Record<ChangeKind, () => string> = {
		schedule: m.kind_schedule,
		endings: m.kind_endings,
		'measurement-start': m.kind_measurement_start,
		provider: m.kind_provider,
		model: m.kind_model,
		grouping: m.kind_grouping,
		'tracked-brand': m.kind_tracked_brand,
		domain: m.kind_domain,
		question: m.kind_question
	};

	/** A point that LayerChart's Highlight gives a curve at the day under the crosshair. */
	type Dot = { x: number; y: number; data: { y: unknown } };

	const id = $props.id();
	const own = $derived(series.find((s) => s.own) ?? series[0]);
	let asTable = $state(false);
	let width = $state(0);
	// The width it is drawn to: the one it measures, or the paper's as the page prints.
	const drawnWidth = $derived(printing.now ? printedWidth : width);
	// LayerChart's state of the chart, with its scales and padding, once drawn.
	let context = $state<ChartState<{ i: number }>>();

	/** A row of the chart's data: a day, by its place. */
	const rows = $derived(days.map((_, i) => ({ i })));
	const rate = (shares: Share[]) => (r: { i: number }) => shares[r.i]?.rate ?? null;
	const lowOf = (r: { i: number }) => own?.shares[r.i]?.marginOfError?.low ?? null;
	const highOf = (r: { i: number }) => own?.shares[r.i]?.marginOfError?.high ?? null;
	const hasValue = (shares: Share[]) => (r: { i: number }) => shares[r.i]?.rate != null;

	// The comparison's curve, where it is drawn.
	const drawnComparison = $derived(comparison === null || comparison.hidden ? null : comparison);

	// The value axis ends just above the highest point, the own brand's band included.
	const top = $derived(
		axisTop(
			Math.max(
				0.04,
				...(own?.shares ?? []).map((s) => s.marginOfError?.high ?? 0),
				...series.flatMap((s) => s.shares.map((share) => share.rate ?? 0)),
				...(drawnComparison?.shares ?? []).map((share) => share.rate ?? 0)
			)
		)
	);

	// With one to three competitors, their names stand at their curves' ends,
	// in a margin as wide as the longest, where it takes at most a quarter of
	// the chart's width. The margin depends on the names alone, so that the
	// three charts' days lie at the same places.
	const competitors = $derived(series.filter((s) => !s.own));
	const labelGap = 6;
	const labelMargin = $derived(
		competitors.length >= 1 && competitors.length <= 3
			? labelGap + Math.max(...competitors.map((c) => textWidth(c.name)))
			: 0
	);
	const labelled = $derived(labelMargin > 0 && labelMargin <= drawnWidth / 4);
	const padding = $derived({
		top: 10,
		right: 14 + (labelled ? labelMargin : 0),
		bottom: 26,
		left: 44
	});
	const xTicks = $derived(dayTicks(days.length, drawnWidth - padding.left - padding.right));
	// The period's change records by their days' places, oldest first, those of a day together.
	const marks = $derived(
		[...new Set(records.map((r) => r.day))]
			.map((day) => ({
				index: days.findIndex((d) => d.day === day),
				records: records.filter((r) => r.day === day)
			}))
			.filter((mark) => mark.index >= 0)
			.sort((a, b) => a.index - b.index)
	);

	/** The names at the competitors' curves' ends: each at its last value, and none where they would crowd. */
	const labelHeight = 13;
	const labels = $derived.by(() => {
		if (!labelled || context === undefined) return [];
		const ends = competitors.flatMap((c) => {
			const last = c.shares.findLast((share) => share.rate !== null);
			return last?.rate == null ? [] : [{ key: c.key, name: c.name, y: yOf(last.rate) }];
		});
		return labelsCrowd(
			ends.map((end) => end.y),
			labelHeight
		)
			? []
			: ends;
	});

	const label = $derived(m.chart_label({ metric: name, brand: own?.name ?? '' }));

	// LayerChart's tooltip state holds the day under the crosshair, which its
	// ChartGroup shares with the other charts: the day the pointer is nearest,
	// in the chart under it or another, or the one the keyboard has reached.
	const tooltip = $derived(context?.tooltip);
	const shownData = $derived(tooltip?.data as { i: number } | null | undefined);
	const shown = $derived(shownData == null || shownData.i >= days.length ? null : shownData.i);
	// Whether this chart's own tooltip shows the day, rather than only its crosshair.
	const ownTooltip = $derived(shown !== null && tooltip?.suppressed === false);

	/** Where a day lies across the chart's plot, by its place, in pixels. */
	const xOf = (index: number): number => Number(context?.xScale(index) ?? 0);
	/** Where a share lies up the chart's plot, in pixels from its top. */
	const yOf = (share: number): number => Number(context?.yScale(share) ?? 0);

	// LayerChart reads the pointer over the plot alone, and not the keyboard,
	// so the pointer beside the plot, over an axis or the curves' names, and
	// the keys are read here. They show the day they reach as the pointer over
	// the plot does, through the chart's tooltip, which then shows it in the
	// other charts too.
	let byKeyboard = $state(false);

	/** Shows the day under the crosshair, by its place. */
	function showDay(index: number, keyboard: boolean) {
		byKeyboard = keyboard;
		tooltip?.show({ data: rows[index] });
	}

	/** The day nearest the pointer, by its place, where it is beside the plot rather than over it. */
	function dayBeside(event: PointerEvent): number | null {
		if (context === undefined || days.length === 0) return null;
		const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
		const x = event.clientX - box.left - context.padding.left;
		const y = event.clientY - box.top - context.padding.top;
		if (x >= 0 && x <= context.width && y >= 0 && y <= context.height) return null;
		const first = xOf(0);
		const last = xOf(Math.max(1, days.length - 1));
		const place = ((x - first) / (last - first)) * Math.max(1, days.length - 1);
		return Math.min(days.length - 1, Math.max(0, Math.round(place)));
	}

	function onpointermove(event: PointerEvent) {
		byKeyboard = false;
		const index = dayBeside(event);
		if (index !== null) showDay(index, false);
	}

	function onkeydown(event: KeyboardEvent) {
		const last = days.length - 1;
		if (last < 0) return;
		const now = shown ?? last;
		const next =
			event.key === 'ArrowLeft'
				? Math.max(0, now - 1)
				: event.key === 'ArrowRight'
					? Math.min(last, now + 1)
					: event.key === 'Home'
						? 0
						: event.key === 'End'
							? last
							: null;
		if (next === null) return;
		event.preventDefault();
		showDay(next, true);
	}

	const percent = (share: Share | undefined) =>
		share?.rate == null ? '–' : formatPercentage(share.rate);
	const interval = (share: Share | undefined) =>
		share?.marginOfError == null
			? '–'
			: m.chart_interval({
					low: formatPercentage(share.marginOfError.low),
					high: formatPercentage(share.marginOfError.high)
				});

	/** What the day under the crosshair holds, as the tooltip shows it and a screen reader reads it. */
	function readingOf(index: number) {
		const day = days[index];
		return {
			date: formatDate(day.day),
			window: m.chart_tooltip_window({ metric: name }),
			series: series
				.map((s) => ({ s, share: s.shares[index] }))
				.sort((a, b) => (a.s.own ? -1 : b.s.own ? 1 : (b.share.rate ?? -1) - (a.share.rate ?? -1)))
				.map(({ s, share }) => ({
					colour: s.colour,
					value: percent(share),
					name: s.name,
					detail: !s.own
						? null
						: share.rate === null
							? m.no_answers()
							: m.chart_tooltip_basis({
									interval: interval(share),
									basis: formatNumber(share.basis)
								})
				})),
			comparison:
				comparison === null || day.comparisonDay === null
					? null
					: {
							value: percent(comparison.shares[index]),
							name: comparisonName(comparison.kind),
							detail: m.chart_tooltip_compared({
								date: formatDate(day.comparisonDay),
								basis: formatNumber(comparison.shares[index].basis)
							})
						},
			records: records.filter((r) => r.day === day.day).map((r) => r.description)
		};
	}

	const reading = $derived(shown === null ? null : readingOf(shown));
	// What a screen reader is told as the keyboard steps through the days.
	const spoken = $derived(
		!ownTooltip || !byKeyboard || reading === null
			? ''
			: [
					reading.date,
					...reading.series.map((s) => [s.name, s.value, s.detail].filter(Boolean).join(', ')),
					...(reading.comparison === null
						? []
						: [
								[reading.comparison.name, reading.comparison.value, reading.comparison.detail].join(
									', '
								)
							]),
					...reading.records
				].join('. ')
	);
</script>

<!-- The dots of a curve at the day under the crosshair, where it has a value there. -->
{#snippet dots(
	points: { x: number; y: number; data: { y: unknown } }[],
	fill?: string,
	colour?: string
)}
	{#each points.filter((p) => p.data.y != null) as point, i (i)}
		<circle
			cx={point.x}
			cy={point.y}
			r={4}
			class={['stroke-card', fill]}
			fill={colour}
			stroke-width={2}
			data-mark="dot"
		/>
	{/each}
{/snippet}

<!-- What the tooltip says of the day under the crosshair. -->
{#snippet tooltipContent(reading: NonNullable<ReturnType<typeof readingOf>>)}
	<div class="font-semibold">
		{reading.date}
		<span class="block font-normal opacity-75">{reading.window}</span>
	</div>
	{#each reading.series as s (s.name)}
		<div class="grid grid-cols-[1rem_auto_1fr] items-baseline gap-2">
			<i
				class="inline-block h-0 w-4 -translate-y-0.5 border-t-[2.5px]"
				style:border-color={s.colour}
			></i>
			<b class="tabular-nums">{s.value}</b>
			<span>
				{s.name}
				{#if s.detail !== null}<small class="block opacity-75">{s.detail}</small>{/if}
			</span>
		</div>
	{/each}
	{#if reading.comparison !== null}
		<div class="grid grid-cols-[1rem_auto_1fr] items-baseline gap-2">
			<i
				class="inline-block h-0 w-4 -translate-y-0.5 border-t-2 border-dashed border-chart-comparison"
			></i>
			<b class="tabular-nums">{reading.comparison.value}</b>
			<span>
				{reading.comparison.name}
				<small class="block opacity-75">{reading.comparison.detail}</small>
			</span>
		</div>
	{/if}
	{#each reading.records as record, i (i)}
		<div class="opacity-90">▲ {record}</div>
	{/each}
{/snippet}

<figure aria-labelledby="{id}-name" class="border-t pt-3 first-of-type:border-t-0">
	<figcaption class="flex items-center justify-between gap-3">
		<h3 id="{id}-name" class="font-semibold">{name}</h3>
		<Button variant="outline" size="sm" onclick={() => (asTable = !asTable)}>
			{asTable ? m.chart_show_chart() : m.chart_show_table()}
		</Button>
	</figcaption>

	{#if asTable}
		<!-- The table scrolls, so the keyboard must reach it. -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div
			class="mt-2 max-h-[340px] overflow-auto rounded-lg border print:max-h-none print:overflow-visible"
			tabindex="0"
			role="region"
			aria-labelledby="{id}-caption"
		>
			<!-- On paper, where it can't scroll, it takes the page's width, its cells narrower and wrapping. -->
			<Table.Root
				class="print:text-xs print:[&_:is(th,td)]:px-1 print:[&_:is(th,td)]:whitespace-normal print:[&_th]:h-auto print:[&_th]:py-1.5"
			>
				<Table.Caption id="{id}-caption" class="sr-only">
					{m.chart_table_caption({ metric: name, brand: own?.name ?? '' })}
				</Table.Caption>
				<Table.Header class="sticky top-0 bg-card">
					<Table.Row>
						<Table.Head>{m.chart_table_day()}</Table.Head>
						<Table.Head class="text-right">{own?.name}</Table.Head>
						<Table.Head class="text-right">{m.chart_table_interval()}</Table.Head>
						<Table.Head class="text-right">{m.chart_table_basis()}</Table.Head>
						{#if comparison !== null}
							<Table.Head class="text-right">{comparisonName(comparison.kind)}</Table.Head>
						{/if}
						{#each series.filter((s) => !s.own) as s (s.key)}
							<Table.Head class="text-right">{s.name}</Table.Head>
						{/each}
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each days.map((d, i) => ({ ...d, i })).reverse() as day (day.day)}
						<Table.Row>
							<Table.Cell class="whitespace-nowrap tabular-nums">{formatDate(day.day)}</Table.Cell>
							<Table.Cell class="text-right font-semibold tabular-nums">
								{percent(own?.shares[day.i])}
							</Table.Cell>
							<Table.Cell class="text-right whitespace-nowrap tabular-nums">
								{interval(own?.shares[day.i])}
							</Table.Cell>
							<Table.Cell class="text-right tabular-nums">
								{formatNumber(own?.shares[day.i]?.basis ?? 0)}
							</Table.Cell>
							{#if comparison !== null}
								<Table.Cell class="text-right tabular-nums">
									{percent(comparison.shares[day.i])}
								</Table.Cell>
							{/if}
							{#each series.filter((s) => !s.own) as s (s.key)}
								<Table.Cell class="text-right tabular-nums">{percent(s.shares[day.i])}</Table.Cell>
							{/each}
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		</div>
	{:else}
		<div class="relative mt-1" bind:clientWidth={width}>
			<!-- The chart reads its days with the arrow keys, so it is an application, not a document. -->
			<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
			<div
				role="application"
				tabindex="0"
				aria-label={label}
				aria-describedby={ownTooltip ? `${id}-tooltip` : undefined}
				class="rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
				{onpointermove}
				onpointerleave={() => tooltip?.hide()}
				onfocus={() => showDay(days.length - 1, true)}
				onblur={() => tooltip?.hide()}
				{onkeydown}
			>
				<ChartUI.Container config={{}} class="aspect-auto h-[220px] w-full">
					<Chart
						data={rows}
						x="i"
						xDomain={[0, Math.max(1, days.length - 1)]}
						y={rate(own?.shares ?? [])}
						yDomain={[0, top]}
						yNice={false}
						{padding}
						width={printing.now ? printedWidth : undefined}
						tooltipContext={{ mode: 'bisect-x' }}
						bind:context
					>
						<!-- Its keyboard, its tooltip and the table read the chart; what it draws is for the eye. -->
						<Layer type="svg" aria-hidden="true">
							<Axis
								placement="left"
								ticks={axisTicks(top)}
								format={(v: number) => formatWholePercentage(v)}
								grid={{ class: 'stroke-chart-grid' }}
								rule={false}
								tickMarks={false}
								classes={{ tickLabel: 'fill-muted-foreground' }}
							/>
							<Axis
								placement="bottom"
								ticks={xTicks}
								format={(i: number) => (days[i] ? formatDayOfMonth(days[i].day) : '')}
								rule={{ class: 'stroke-chart-axis' }}
								tickMarks={false}
								classes={{ tickLabel: 'fill-muted-foreground' }}
							>
								<!-- The first and last labels end at the chart's edges, clear of the value axis. -->
								{#snippet tickLabel({ props, index })}
									<Text
										{...props}
										textAnchor={xTicks.length < 2
											? 'middle'
											: index === 0
												? 'start'
												: index === xTicks.length - 1
													? 'end'
													: 'middle'}
									/>
								{/snippet}
							</Axis>
							{#if own !== undefined}
								<Area
									y0={lowOf}
									y1={highOf}
									defined={hasValue(own.shares)}
									class="fill-chart-band"
									line={false}
									data-mark="band"
								/>
								<Spline
									y={lowOf}
									defined={hasValue(own.shares)}
									class="fill-none stroke-chart-band-edge"
									stroke-width={1}
									data-mark="band-edge"
								/>
								<Spline
									y={highOf}
									defined={hasValue(own.shares)}
									class="fill-none stroke-chart-band-edge"
									stroke-width={1}
									data-mark="band-edge"
								/>
							{/if}
							{#if drawnComparison !== null}
								<Spline
									y={rate(drawnComparison.shares)}
									defined={hasValue(drawnComparison.shares)}
									class="fill-none stroke-chart-comparison"
									stroke-width={1.5}
									stroke-dasharray="6 4"
									data-mark="comparison"
								/>
							{/if}
							{#each [...series].reverse() as s (s.key)}
								<Spline
									y={rate(s.shares)}
									defined={hasValue(s.shares)}
									class="fill-none"
									stroke={s.colour}
									stroke-width={s.own ? 2.25 : 2}
									stroke-linejoin="round"
									stroke-linecap="round"
									data-mark={s.own ? 'own' : 'competitor'}
									data-brand={s.name}
								/>
							{/each}
							{#each labels as label (label.key)}
								<text
									x={(context?.width ?? 0) + labelGap}
									y={label.y}
									dominant-baseline="middle"
									class="fill-secondary-foreground text-[11px]"
									data-mark="label"
								>
									{label.name}
								</text>
							{/each}
							<!-- LayerChart's Highlight places the crosshair and the dots at the day under it.
							     They are drawn here, rather than as its own line and points, which
							     the chart component's styles hide, and in the tool's colours. -->
							<Highlight motion="none">
								{#snippet lines({ lines })}
									{#each lines as line, i (i)}
										<line
											x1={line.x1}
											y1={line.y1}
											x2={line.x2}
											y2={line.y2}
											class="stroke-muted-foreground"
											stroke-width={1}
											data-mark="crosshair"
										/>
									{/each}
								{/snippet}
							</Highlight>
							{#if drawnComparison !== null}
								<Highlight y={rate(drawnComparison.shares)} motion="none">
									{#snippet points({ points }: { points: Dot[] })}
										{@render dots(points, 'fill-chart-comparison')}
									{/snippet}
								</Highlight>
							{/if}
							{#each series as s (s.key)}
								<Highlight y={rate(s.shares)} motion="none">
									{#snippet points({ points }: { points: Dot[] })}
										{@render dots(points, undefined, s.colour)}
									{/snippet}
								</Highlight>
							{/each}
						</Layer>
						<!-- LayerChart's tooltip, beside the crosshair, on the side with room. Its
						     content is the tool's own: shadcn-svelte's lists only the chart's
						     series, and can't give the comparison its own day and basis, order the
						     competitors by their values, or add the day's change records. -->
						<ChartTooltip.Root
							variant="none"
							portal={false}
							x="data"
							y={8}
							xOffset={12}
							motion="none"
							fadeDuration={0}
							contained="container"
							props={{ content: { role: 'tooltip', id: `${id}-tooltip` } }}
							classes={{
								root: 'pointer-events-none z-10',
								container:
									'grid min-w-56 gap-1 rounded-lg bg-foreground px-3 py-2 text-xs text-background shadow-lg'
							}}
						>
							{#if reading !== null}
								{@render tooltipContent(reading)}
							{/if}
						</ChartTooltip.Root>
					</Chart>
				</ChartUI.Container>

				{#if context !== undefined}
					{#each marks as mark (mark.index)}
						{@const lines = mark.records.map((r) =>
							m.chart_change_record({
								date: formatDate(r.day),
								kind: kinds[r.kind](),
								description: r.description
							})
						)}
						<Tooltip.Root>
							<Tooltip.Trigger
								class="group absolute flex h-5 w-5 -translate-x-1/2 items-end justify-center rounded-sm"
								style="left: {context.padding.left + xOf(mark.index)}px; top: {context.padding.top +
									context.height -
									18}px"
								aria-label={lines.join(' ')}
								data-mark="change-record"
							>
								<svg viewBox="0 0 10 9" class="h-2.5 w-3" aria-hidden="true">
									<path
										d="M0 9 L10 9 L5 0 Z"
										class="fill-muted-foreground group-hover:fill-foreground group-focus-visible:fill-foreground"
									/>
								</svg>
							</Tooltip.Trigger>
							<Tooltip.Content class="flex-col items-start gap-0.5">
								{#each lines as line, i (i)}
									<span>{line}</span>
								{/each}
							</Tooltip.Content>
						</Tooltip.Root>
					{/each}
				{/if}
			</div>

			<p class="sr-only" role="status">{spoken}</p>
		</div>
	{/if}
</figure>
