<script lang="ts">
	import * as Table from '#lib/components/ui/table/index.js';
	import { formatDateTime, formatNumber } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { Status } from '#lib/server/status.ts';
	import Part from './part.svelte';
	import ScrollingTable from './scrolling-table.svelte';

	/**
	 * Calls of the last 14 days, the newest run's first, such as those that
	 * failed or those still being tried: when their run started, the
	 * provider, the question, how many attempts were made, and the error of
	 * the latest that failed. Says `none`, if given, where there are none.
	 */
	let {
		calls,
		timeZone,
		title,
		intro,
		caption,
		none
	}: {
		calls: Status['failedCalls'];
		timeZone: string;
		title: string;
		intro: string;
		caption: string;
		none?: string;
	} = $props();
</script>

<Part {title} {intro}>
	{#if calls.length === 0}
		<p>{none}</p>
	{:else}
		<ScrollingTable {caption} class="min-w-[48rem]">
			<Table.Header>
				<Table.Row>
					<Table.Head>{m.status_run_started()}</Table.Head>
					<Table.Head>{m.column_provider()}</Table.Head>
					<Table.Head>{m.column_question()}</Table.Head>
					<Table.Head class="text-right">{m.status_attempts()}</Table.Head>
					<Table.Head>{m.status_latest_error()}</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each calls as call, i (i)}
					<Table.Row>
						<Table.Cell class="align-top">{formatDateTime(call.startedAt, timeZone)}</Table.Cell>
						<Table.Cell class="align-top">{call.providerName}</Table.Cell>
						<Table.Cell class="min-w-56 align-top whitespace-normal">{call.question}</Table.Cell>
						<Table.Cell class="text-right align-top">{formatNumber(call.attempts)}</Table.Cell>
						<Table.Cell class="min-w-64 align-top break-words whitespace-normal">
							{call.lastError}
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</ScrollingTable>
	{/if}
</Part>
