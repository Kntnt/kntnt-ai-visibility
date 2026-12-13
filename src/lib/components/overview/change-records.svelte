<script lang="ts">
	import { formatDate } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { ChangeKind } from '#lib/server/db/schema.ts';

	/**
	 * The change records of the period, newest first, each with its date, a
	 * pill for its kind and its description, under a heading that counts
	 * them. It is open when it holds one to six, so that a few are seen at
	 * once and many take no room until asked for.
	 */
	let { records }: { records: { day: string; kind: ChangeKind; description: string }[] } = $props();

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
</script>

<details
	open={records.length >= 1 && records.length <= 6}
	class="group mt-4 rounded-xl border bg-card px-5 py-4"
>
	<summary
		class="flex cursor-pointer list-none items-center justify-between gap-3 font-semibold [&::-webkit-details-marker]:hidden"
	>
		<span>
			{records.length === 0
				? m.no_change_records_in_period()
				: m.change_records_in_period({ count: records.length })}
		</span>
		<span
			aria-hidden="true"
			class="text-xs text-muted-foreground group-open:rotate-180 print:hidden"
		>
			▾
		</span>
	</summary>
	{#if records.length > 0}
		<ul class="mt-2.5">
			{#each records as record, i (i)}
				<li
					class="grid gap-x-3 gap-y-1 border-t py-2 text-sm md:grid-cols-[8.5em_10em_minmax(0,1fr)]"
				>
					<span class="tabular-nums">{formatDate(record.day)}</span>
					<span>
						<span
							class="inline-block rounded-full border border-input px-2 text-xs whitespace-nowrap text-secondary-foreground"
						>
							{kinds[record.kind]()}
						</span>
					</span>
					<span>{record.description}</span>
				</li>
			{/each}
		</ul>
	{/if}
</details>
