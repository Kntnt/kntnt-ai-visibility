<script lang="ts">
	import * as Table from '#lib/components/ui/table/index.js';
	import { formatDateTime, formatNumber } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { RunOutcome } from '#lib/server/status.ts';
	import Part from './part.svelte';
	import ScrollingTable from './scrolling-table.svelte';

	/**
	 * The runs of the last 14 days, newest first: when and how each started,
	 * by the schedule or by hand, its status, and its calls done, failed and
	 * waiting, with the times in the organisation's time zone.
	 */
	let { runs, timeZone }: { runs: RunOutcome[]; timeZone: string } = $props();
</script>

<Part title={m.status_runs()} intro={m.status_runs_intro({ timeZone })}>
	{#if runs.length === 0}
		<p>{m.status_runs_none()}</p>
	{:else}
		<ScrollingTable caption={m.status_runs_caption()} class="min-w-[36rem]">
			<Table.Header>
				<Table.Row>
					<Table.Head>{m.status_started()}</Table.Head>
					<Table.Head>{m.status_how()}</Table.Head>
					<Table.Head>{m.status_status()}</Table.Head>
					<Table.Head class="text-right">{m.status_done()}</Table.Head>
					<Table.Head class="text-right">{m.status_failed()}</Table.Head>
					<Table.Head class="text-right">{m.status_waiting()}</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each runs as run (run.id)}
					<Table.Row>
						<Table.Cell>{formatDateTime(run.startedAt, timeZone)}</Table.Cell>
						<Table.Cell>
							{run.trigger === 'hand' ? m.status_by_hand() : m.status_by_schedule()}
						</Table.Cell>
						<Table.Cell>
							{run.status === 'running' ? m.status_run_running() : m.status_run_complete()}
						</Table.Cell>
						<Table.Cell class="text-right">{formatNumber(run.done)}</Table.Cell>
						<Table.Cell class="text-right">{formatNumber(run.failed)}</Table.Cell>
						<Table.Cell class="text-right">{formatNumber(run.waiting)}</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</ScrollingTable>
	{/if}
</Part>
