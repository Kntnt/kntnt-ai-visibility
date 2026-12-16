<script lang="ts">
	import Analysis from '#lib/components/status/analysis.svelte';
	import Calls from '#lib/components/status/calls.svelte';
	import ChangeRecords from '#lib/components/status/change-records.svelte';
	import Runs from '#lib/components/status/runs.svelte';
	import StartRun from '#lib/components/status/start-run.svelte';
	import Use from '#lib/components/status/use.svelte';
	import { formatTime } from '#lib/format.ts';
	import { isDetour, sendToAction, takeDetour, timeLimits } from '#lib/outcome.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { statusUpdate } from '#lib/status/address.ts';
	import type { PageProps } from './$types';
	import type { StatusPage } from './+page.server.ts';

	/**
	 * Status, for administrators: whether the collection works. It shows the
	 * release that runs, which an administrator names when they report a
	 * fault, and beside it a newer release, where one is out, with a link to
	 * its changelog, so that they ask whoever runs the server to upgrade the
	 * tool. It shows the runs of the last 14 days, the calls still being tried in
	 * them, while there are any, and those that failed, how the analysis is
	 * going, this month's use per provider, and every change record, and
	 * starts a run by hand. While a run is going, it updates
	 * itself every ten seconds. An update that fails keeps the page as it
	 * is, says when it failed, and the next one tries again.
	 */
	let { data }: PageProps = $props();

	/** What the page shows: what it was loaded with, or what its latest update gave, until it is loaded again, as when other change records are chosen. */
	let shown: StatusPage = $derived({ status: data.status, changeRecords: data.changeRecords });
	/** When the latest update failed, unless one has worked since. */
	let failedAt = $state<Date>();
	const running = $derived(shown.status.running);

	/** How often the page updates itself while a run is going, which is as long as an update may take. */
	const updateEvery = timeLimits.statusUpdate;

	$effect(() => {
		if (!running) return;
		const timer = setInterval(() => void update(), updateEvery);
		return () => clearInterval(timer);
	});

	/** Updates what the page shows from its action, or, where that fails, says when it failed and keeps what it shows. */
	async function update(): Promise<void> {
		const outcome = await sendToAction<StatusPage, never>(
			statusUpdate(shown.changeRecords.choice),
			new FormData(),
			timeLimits.statusUpdate
		);
		if (outcome.kind === 'success') {
			shown = outcome.data;
			failedAt = undefined;
		} else if (isDetour(outcome)) {
			// Where the sign-in has ended, the next update, once the user has
			// signed in again, is the one made again.
			await takeDetour(outcome);
		} else {
			failedAt = new Date();
		}
	}
</script>

<svelte:head>
	<title>{m.page_title({ page: m.status() })}</title>
</svelte:head>

<div class="flex flex-wrap items-center justify-between gap-4">
	<h1 class="text-2xl font-semibold">{m.status()}</h1>
	<StartRun toAsk={shown.status.runByHand} onasked={update} />
</div>
<div class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-secondary-foreground">
	<p>{data.release}</p>
	{#if data.newerRelease}
		<p class="print:hidden">
			<!-- eslint-disable svelte/no-navigation-without-resolve -- the changelog, outside the tool -->
			<a
				class="underline"
				href={data.newerRelease.changelog}
				target="_blank"
				rel="noopener noreferrer"
			>
				{m.status_newer_release({ version: data.newerRelease.version })}
			</a>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
			{m.status_ask_to_upgrade()}
		</p>
	{/if}
</div>
<div role="status" class="print:hidden">
	{#if failedAt}
		<p class="mt-2 text-sm text-secondary-foreground">
			{m.status_update_failed({ time: formatTime(failedAt, shown.status.timeZone) })}
		</p>
	{:else if running}
		<p class="mt-2 text-sm text-secondary-foreground">{m.status_running()}</p>
	{/if}
</div>

<div class="mt-6 flex flex-col gap-6">
	<Runs runs={shown.status.runs} timeZone={shown.status.timeZone} />
	{#if shown.status.callsStillTried.length > 0}
		<Calls
			calls={shown.status.callsStillTried}
			timeZone={shown.status.timeZone}
			title={m.status_calls_still_tried()}
			intro={m.status_calls_still_tried_intro()}
			caption={m.status_calls_still_tried_caption()}
		/>
	{/if}
	<Calls
		calls={shown.status.failedCalls}
		timeZone={shown.status.timeZone}
		title={m.status_failed_calls()}
		intro={m.status_failed_calls_intro()}
		caption={m.status_failed_calls_caption()}
		none={m.status_failed_calls_none()}
	/>
	<Analysis analysis={shown.status.analysis} timeZone={shown.status.timeZone} />
	<Use month={shown.status.month} use={shown.status.use} />
	<ChangeRecords {...shown.changeRecords} timeZone={shown.status.timeZone} />
</div>
