<script lang="ts">
	import { tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import {
		changeInWords,
		changeKinds,
		kindName,
		type ChangeKind,
		type MadeBy
	} from '#lib/change-records.ts';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { formatDateTime, formatNumber } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { ListedChange } from '#lib/server/change-records.ts';
	import {
		changeRecordsPerPage,
		statusQuery,
		type ChangeRecordsChoice
	} from '#lib/status/address.ts';
	import Part from './part.svelte';
	import ScrollingTable from './scrolling-table.svelte';

	/**
	 * Every change record, newest first, each with when it was made, its kind,
	 * its words and who made it, 50 at a time, with Show more, and a filter by
	 * kind. Which are listed lives in the page's address, so that the page
	 * keeps them as it updates itself.
	 */
	let {
		choice,
		count,
		records,
		timeZone
	}: {
		choice: ChangeRecordsChoice;
		/** How many change records of the kind chosen there are in all. */
		count: number;
		/** The latest of them, as many as the choice shows. */
		records: ListedChange[];
		/** The organisation's time zone, which the times are written in. */
		timeZone: string;
	} = $props();

	const remaining = $derived(count - records.length);
	let rows: HTMLTableSectionElement | null = $state(null);

	/** Lists the change records of another choice, by going to its address, the focus and the scroll staying where they are. */
	function show(next: ChangeRecordsChoice): Promise<void> {
		return goto(resolve(`/(tool)/status${statusQuery(next)}`), { reset: false });
	}

	/** Lists the change records of the kind chosen in the select, from the newest. */
	function onchange(event: Event & { currentTarget: HTMLSelectElement }) {
		const kind = changeKinds.find((k) => k === event.currentTarget.value) ?? null;
		void show({ kind, shown: changeRecordsPerPage });
	}

	/** Lists 50 more, and moves the focus to the first of them. */
	async function showMore() {
		const before = records.length;
		await show({ ...choice, shown: before + changeRecordsPerPage });
		await tick();
		rows?.querySelectorAll<HTMLElement>(':scope > tr')[before]?.focus();
	}

	/** Who made a change record, as the table says it. */
	function maker(madeBy: MadeBy): string {
		switch (madeBy.by) {
			case 'user':
				return madeBy.name;
			case 'import':
				return m.status_made_by_import();
			case 'provider':
				return m.status_made_by_provider();
		}
	}

	const id = $props.id();
</script>

<Part title={m.status_change_records()} intro={m.status_change_records_intro({ timeZone })}>
	<div class="flex flex-wrap items-center gap-2 print:hidden">
		<label for="{id}-kind" class="text-sm text-muted-foreground">{m.status_kind()}</label>
		<NativeSelect.Root id="{id}-kind" value={choice.kind ?? ''} {onchange}>
			<NativeSelect.Option value="">{m.status_all_kinds()}</NativeSelect.Option>
			{#each changeKinds as kind (kind)}
				<NativeSelect.Option value={kind}>{kindName(kind)}</NativeSelect.Option>
			{/each}
		</NativeSelect.Root>
	</div>
	{#if choice.kind !== null}
		<p class="hidden print:block">{m.status_kind_chosen({ kind: kindName(choice.kind) })}</p>
	{/if}
	{#if records.length === 0}
		<p>
			{choice.kind === null
				? m.status_change_records_none()
				: m.status_change_records_none_of_kind()}
		</p>
	{:else}
		<ScrollingTable caption={m.status_change_records_caption()} class="min-w-[48rem]">
			<Table.Header>
				<Table.Row>
					<Table.Head>{m.status_when()}</Table.Head>
					<Table.Head>{m.status_kind()}</Table.Head>
					<Table.Head>{m.status_change()}</Table.Head>
					<Table.Head>{m.status_made_by()}</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body bind:ref={rows}>
				{#each records as { recordedAt, madeBy, record }, i (i)}
					<Table.Row
						tabindex={i > 0 && i % changeRecordsPerPage === 0 ? -1 : undefined}
						class="focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
					>
						<Table.Cell class="align-top">{formatDateTime(recordedAt, timeZone)}</Table.Cell>
						<Table.Cell class="align-top">{kindName(record.kind)}</Table.Cell>
						<Table.Cell class="min-w-80 align-top whitespace-normal">
							{changeInWords(record)}
						</Table.Cell>
						<Table.Cell class="align-top">{madeBy === null ? '' : maker(madeBy)}</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</ScrollingTable>
	{/if}
	{#if remaining > 0}
		<Button variant="outline" class="self-start" onclick={showMore}>
			{m.show_more({
				count: formatNumber(Math.min(changeRecordsPerPage, remaining)),
				remaining: formatNumber(remaining)
			})}
		</Button>
	{/if}
</Part>
