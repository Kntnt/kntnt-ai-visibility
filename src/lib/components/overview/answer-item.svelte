<script lang="ts">
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import { addressOf } from '#lib/analysis/citations.ts';
	import { formatDateTime, formatNumber } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { FinishReason } from '#lib/server/db/collection.schema.ts';
	import type { AnswerBehind } from '#lib/server/metrics.ts';
	import { cn } from '#lib/utils.js';

	/**
	 * An answer in the side sheet's list: its date and time, provider, the model
	 * that answered and whether its run was started by hand, its question, and
	 * a chip for each tracked brand with a hit in it. It opens in place to show
	 * its facts, its text, its source references and its hits.
	 */
	let { answer, timeZone }: { answer: AnswerBehind; timeZone: string } = $props();

	let open = $state(false);
	const id = $props.id();
	const when = $derived(formatDateTime(answer.askedAt, timeZone));
	const facts = $derived(
		[
			when,
			answer.provider,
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

	/** Whether an address is one that a link may lead to: a web page, never a script. */
	const linkable = (address: string) => /^https?:\/\//i.test(address);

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

				<section aria-labelledby="{id}-text">
					<h3 id="{id}-text" class={heading}>{m.answer_text()}</h3>
					<pre
						class="rounded-md bg-muted/60 px-3 py-2 font-mono text-[13px] leading-relaxed break-words whitespace-pre-wrap">{answer.text}</pre>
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
