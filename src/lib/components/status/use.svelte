<script lang="ts">
	import * as Table from '#lib/components/ui/table/index.js';
	import { formatMonth, formatNumber } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { Status } from '#lib/server/status.ts';
	import Part from './part.svelte';
	import ScrollingTable from './scrolling-table.svelte';

	/**
	 * This month's use per provider, which is what the providers charge for:
	 * its calls, their attempts, and the tokens in and out and the searches of
	 * every attempt, also of those that failed.
	 */
	let { month, use }: { month: string; use: Status['use'] } = $props();

	const named = $derived(formatMonth(month));
</script>

<Part title={m.status_use({ month: named })} intro={m.status_use_intro()}>
	{#if use.length === 0}
		<p>{m.status_use_none({ month: named })}</p>
	{:else}
		<ScrollingTable caption={m.status_use_caption({ month: named })} class="min-w-[36rem]">
			<Table.Header>
				<Table.Row>
					<Table.Head>{m.column_provider()}</Table.Head>
					<Table.Head class="text-right">{m.status_calls()}</Table.Head>
					<Table.Head class="text-right">{m.status_attempts()}</Table.Head>
					<Table.Head class="text-right">{m.status_tokens_in()}</Table.Head>
					<Table.Head class="text-right">{m.status_tokens_out()}</Table.Head>
					<Table.Head class="text-right">{m.status_searches()}</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each use as provider (provider.provider)}
					<Table.Row>
						<Table.Cell>{provider.providerName}</Table.Cell>
						<Table.Cell class="text-right">{formatNumber(provider.calls)}</Table.Cell>
						<Table.Cell class="text-right">{formatNumber(provider.attempts)}</Table.Cell>
						<Table.Cell class="text-right">{formatNumber(provider.inputTokens)}</Table.Cell>
						<Table.Cell class="text-right">{formatNumber(provider.outputTokens)}</Table.Cell>
						<Table.Cell class="text-right">{formatNumber(provider.searches)}</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</ScrollingTable>
	{/if}
</Part>
