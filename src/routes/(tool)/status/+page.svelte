<script lang="ts">
	import { invalidate } from '$app/navigation';
	import Analysis from '#lib/components/status/analysis.svelte';
	import ChangeRecords from '#lib/components/status/change-records.svelte';
	import FailedCalls from '#lib/components/status/failed-calls.svelte';
	import Runs from '#lib/components/status/runs.svelte';
	import StartRun from '#lib/components/status/start-run.svelte';
	import Use from '#lib/components/status/use.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	/**
	 * Status, for administrators: whether the collection works. It shows the
	 * release that runs, which an administrator names when they report a
	 * fault, the runs and the failed calls of the last 14 days, how the
	 * analysis is going, this month's use per provider, and every change
	 * record, and starts a run by hand. While a run is going, it updates
	 * itself every ten seconds.
	 */
	let { data }: PageProps = $props();

	/** How often the page updates itself while a run is going, in milliseconds. */
	const updateEvery = 10_000;

	$effect(() => {
		if (!data.status.running) return;
		const timer = setInterval(() => void invalidate('app:status'), updateEvery);
		return () => clearInterval(timer);
	});
</script>

<svelte:head>
	<title>{m.page_title({ page: m.status() })}</title>
</svelte:head>

<div class="flex flex-wrap items-center justify-between gap-4">
	<h1 class="text-2xl font-semibold">{m.status()}</h1>
	<StartRun toAsk={data.status.runByHand} />
</div>
<p class="mt-2 text-sm text-secondary-foreground">{data.release}</p>
{#if data.status.running}
	<p class="mt-2 text-sm text-secondary-foreground print:hidden">{m.status_running()}</p>
{/if}

<div class="mt-6 flex flex-col gap-6">
	<Runs runs={data.status.runs} timeZone={data.status.timeZone} />
	<FailedCalls calls={data.status.failedCalls} timeZone={data.status.timeZone} />
	<Analysis analysis={data.status.analysis} timeZone={data.status.timeZone} />
	<Use month={data.status.month} use={data.status.use} />
	<ChangeRecords {...data.changeRecords} timeZone={data.status.timeZone} />
</div>
