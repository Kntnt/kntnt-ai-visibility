<script lang="ts">
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import { addressOf } from '#lib/analysis/citations.ts';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import { formatDateTime, formatNumber } from '#lib/format.ts';
	import { linkable } from '#lib/linkable.ts';
	import type { AnswerShown } from '#lib/overview/answers.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { FinishReason } from '#lib/server/db/collection.schema.ts';
	import { cn } from '#lib/utils.js';
	import { answerView, type AnswerView } from './answer-view.svelte.ts';
	import MarkLegend from './mark-legend.svelte';
	import MarkedText from './marked-text.svelte';
	import { switchItem } from './switch.ts';

	/**
	 * An answer in the side sheet's list: its date and time, provider, the model
	 * that answered and whether its run was started by hand, its question, the
	 * text its call asked where that was another wording, as before a
	 * correction, and a chip for each tracked brand with a hit in it. It opens
	 * in place to show its facts, its text with its hits marked, its source
	 * references and its hits.
	 */
	let { answer, timeZone }: { answer: AnswerShown; timeZone: string } = $props();

	let open = $state(false);
	const id = $props.id();
	const when = $derived(formatDateTime(answer.askedAt, timeZone));
	const facts = $derived(
		[
			when,
			answer.providerName,
			answer.modelThatAnswered,
			...(answer.trigger === 'hand' ? [m.by_hand()] : [])
		].join(' · ')
	);

	/** A tracked brand's hits in the answer. */
	interface BrandHits {
		brand: string;
		own: boolean;
		nameVariants: string[];
		/** Its domains, each with the addresses that cite it. */
		domains: { domain: string; addresses: string[] }[];
	}

	/** The answer's hits, brand by brand, in the order the metrics give them. */
	const brands = $derived.by(() => {
		const byBrand: (BrandHits & { trackedBrandId: string })[] = [];
		for (const hit of answer.hits) {
			let of = byBrand.find((b) => b.trackedBrandId === hit.trackedBrandId);
			if (of === undefined) {
				const { trackedBrandId, brand, own } = hit;
				of = { trackedBrandId, brand, own, nameVariants: [], domains: [] };
				byBrand.push(of);
			}
			if (hit.kind === 'mention') {
				of.nameVariants.push(hit.nameVariant);
			} else {
				const domain = of.domains.find((d) => d.domain === hit.domain);
				if (domain) domain.addresses.push(hit.address);
				else of.domains.push({ domain: hit.domain, addresses: [hit.address] });
			}
		}
		return byBrand;
	});

	/** The chip of a brand's hits. */
	function chipOf({ brand, nameVariants, domains }: BrandHits): string {
		if (nameVariants.length === 0) return m.hit_citation({ brand });
		if (domains.length === 0) return m.hit_mention({ brand });
		return m.hit_mention_and_citation({ brand });
	}

	/** The addresses that the answer's citations are of. */
	const cited = $derived(new Set(brands.flatMap((b) => b.domains.flatMap((d) => d.addresses))));

	const askedWith = $derived(
		[
			m.asked_with_effort({ effort: answer.settings.effort }),
			answer.settings.webSearch ? m.asked_with_web_search() : m.asked_without_web_search(),
			...(answer.settings.country === null
				? []
				: [m.asked_with_country({ country: answer.settings.country })]),
			m.asked_with_longest_answer({ tokens: formatNumber(answer.settings.longestAnswer) })
		].join(' · ')
	);

	const endings: Record<FinishReason, () => string> = {
		stop: m.ended_stop,
		length: m.ended_length,
		'content-filter': m.ended_content_filter,
		other: m.ended_other
	};

	/** An address as the list shows it, without its scheme. */
	const withoutScheme = (address: string) => address.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');

	/** The ways of showing the text, each with its name. */
	const views: [AnswerView, () => string][] = [
		['formatted', m.answer_formatted],
		['raw', m.answer_raw]
	];

	/** Shows the text in the way chosen; a way is never unchosen. */
	function show(chosen: string) {
		const way = views.find(([view]) => view === chosen);
		if (way) answerView.current = way[0];
	}

	const chip = 'inline-block rounded-full border px-2 py-px text-xs';
	const ownChip = 'border-chart-1/40 bg-chart-1/15 text-foreground';
	const competitorChip = 'border-transparent bg-muted text-secondary-foreground';
	const heading = 'mb-1.5 text-sm font-semibold';
</script>

<li class="rounded-lg border bg-card">
	<details bind:open class="group">
		<summary
			class="flex cursor-pointer list-none items-start gap-3 rounded-lg px-4 py-3 hover:bg-muted/50 [&::-webkit-details-marker]:hidden"
		>
			<span class="flex min-w-0 flex-1 flex-col gap-1.5">
				<span class="text-xs text-secondary-foreground tabular-nums">{facts}</span>
				<span class="font-medium">{answer.question}</span>
				{#if answer.askedAs !== null}
					<span class="text-sm text-secondary-foreground">
						{m.asked_as({ question: answer.askedAs })}
					</span>
				{/if}
				<span class="flex flex-wrap gap-1.5">
					{#each brands as brand (brand.brand)}
						<span class={cn(chip, brand.own ? ownChip : competitorChip)}>{chipOf(brand)}</span>
						<!-- eslint-disable-next-line svelte/no-useless-mustaches -- a space between the chips' texts, which the end of the block would trim -->
						{' '}
					{:else}
						<span class={cn(chip, 'border-dashed border-input text-muted-foreground')}>
							{m.no_tracked_brand()}
						</span>
					{/each}
				</span>
			</span>
			<ChevronDownIcon
				aria-hidden="true"
				class="mt-0.5 size-4 shrink-0 text-muted-foreground group-open:rotate-180"
			/>
		</summary>
		{#if open}
			<div class="flex flex-col gap-4 border-t px-4 pt-3 pb-4">
				<dl class="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[max-content_minmax(0,1fr)]">
					<dt class="text-muted-foreground">{m.model_asked_for()}</dt>
					<dd>{answer.modelAskedFor}</dd>
					<dt class="text-muted-foreground">{m.model_that_answered()}</dt>
					<dd>{answer.modelThatAnswered}</dd>
					<dt class="text-muted-foreground">{m.asked_with()}</dt>
					<dd>{askedWith}</dd>
					<dt class="text-muted-foreground">{m.ended()}</dt>
					<dd class={answer.finishReason === 'stop' ? '' : 'font-medium text-destructive'}>
						{endings[answer.finishReason]()}
					</dd>
					<dt class="text-muted-foreground">{m.asked()}</dt>
					<dd>
						{answer.trigger === 'hand'
							? m.asked_by_hand({ time: when })
							: m.asked_by_schedule({ time: when })}
					</dd>
				</dl>

				<section aria-labelledby="{id}-text" class="flex flex-col gap-2">
					<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
						<h3 id="{id}-text" class="text-sm font-semibold">{m.answer_text()}</h3>
						<div class="flex items-center gap-2 text-xs">
							<span id="{id}-view" class="text-secondary-foreground">{m.show_answer_as()}</span>
							<ToggleGroup.Root
								type="single"
								variant="outline"
								aria-labelledby="{id}-view"
								bind:value={() => answerView.current, show}
							>
								{#each views as [view, name] (view)}
									<ToggleGroup.Item value={view} class={cn(switchItem, 'h-7 px-2.5 text-xs')}>
										{name()}
									</ToggleGroup.Item>
								{/each}
							</ToggleGroup.Root>
						</div>
					</div>
					<MarkLegend />
					{#if answerView.current === 'raw'}
						<MarkedText html={answer.text.raw} raw />
					{:else}
						<MarkedText html={answer.text.formatted} raw={false} />
					{/if}
				</section>

				<section aria-labelledby="{id}-references">
					<h3 id="{id}-references" class={heading}>{m.source_references()}</h3>
					{#if answer.sourceReferences.length === 0}
						<p class="text-sm">
							{answer.settings.webSearch
								? m.source_references_none()
								: m.source_references_none_without_web_search()}
						</p>
					{:else}
						<ul class="flex flex-col gap-1 text-sm">
							{#each answer.sourceReferences as reference, i (i)}
								{@const address = addressOf(reference)}
								<li class="flex flex-wrap items-baseline gap-x-2">
									{#if linkable(address)}
										<!-- eslint-disable svelte/no-navigation-without-resolve -- a provider's source, outside the tool -->
										<a
											href={address}
											target="_blank"
											rel="noopener noreferrer"
											class="font-medium underline underline-offset-2"
										>
											{reference.title ?? withoutScheme(address)}
										</a>
										<!-- eslint-enable svelte/no-navigation-without-resolve -->
									{:else}
										<span class="font-medium">{reference.title ?? address}</span>
									{/if}
									{#if reference.title !== null || !linkable(address)}
										<span class="break-all text-muted-foreground">{withoutScheme(address)}</span>
									{/if}
									{#if cited.has(address)}
										<span class={cn(chip, ownChip)}>{m.source_reference_cited()}</span>
									{/if}
								</li>
							{/each}
						</ul>
					{/if}
				</section>

				<div class="grid gap-4 sm:grid-cols-2">
					<section aria-labelledby="{id}-mentions">
						<h3 id="{id}-mentions" class={heading}>{m.mentions()}</h3>
						{#if brands.some((b) => b.nameVariants.length > 0)}
							<ul class="flex flex-col gap-1 text-sm">
								{#each brands.filter((b) => b.nameVariants.length > 0) as brand (brand.brand)}
									<li>
										<span class={cn(chip, brand.own ? ownChip : competitorChip)}>
											{brand.brand}
										</span>
										{brand.nameVariants.join(', ')}
									</li>
								{/each}
							</ul>
						{:else}
							<p class="text-sm">{m.hits_none()}</p>
						{/if}
					</section>
					<section aria-labelledby="{id}-citations">
						<h3 id="{id}-citations" class={heading}>{m.citations()}</h3>
						{#if brands.some((b) => b.domains.length > 0)}
							<ul class="flex flex-col gap-2 text-sm">
								{#each brands.filter((b) => b.domains.length > 0) as brand (brand.brand)}
									<li>
										<span class={cn(chip, brand.own ? ownChip : competitorChip)}>
											{brand.brand}
										</span>
										<ul class="mt-1 flex flex-col gap-1">
											{#each brand.domains as { domain, addresses } (domain)}
												<li>
													{domain}
													<ul class="text-muted-foreground">
														{#each addresses as address (address)}
															<li class="break-all">{address}</li>
														{/each}
													</ul>
												</li>
											{/each}
										</ul>
									</li>
								{/each}
							</ul>
						{:else}
							<p class="text-sm">{m.hits_none()}</p>
						{/if}
					</section>
				</div>
			</div>
		{/if}
	</details>
</li>
