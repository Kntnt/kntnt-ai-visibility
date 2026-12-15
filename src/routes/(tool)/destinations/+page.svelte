<script lang="ts">
	import ConfirmDialog from '#lib/components/destinations/confirm-dialog.svelte';
	import DestinationCard from '#lib/components/destinations/destination-card.svelte';
	import DestinationDialog from '#lib/components/destinations/destination-dialog.svelte';
	import SecretDialog from '#lib/components/destinations/secret-dialog.svelte';
	import SendAgainDialog from '#lib/components/destinations/send-again-dialog.svelte';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { ShownSecret } from '#lib/destinations.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { ListedDestination } from '#lib/server/destinations.ts';
	import type { PageProps } from './$types';

	/**
	 * Destinations, for administrators and integrators: the organisation's
	 * destinations, each in a card of its own, which the page adds, changes,
	 * switches off and on, tests, sends everything again from a day and
	 * removes, each at once, outside Settings' draft. A destination's secret is shown only when asked for, in a dialog,
	 * which never prints. Without a key secret, no destination can be added,
	 * and the page says why.
	 */
	let { data }: PageProps = $props();

	/** The dialog that adds or changes a destination, with the one it changes, if any. */
	let editing = $state(false);
	let changing = $state<ListedDestination>();

	/** The secret that the dialog shows. */
	let shown = $state<ShownSecret>();
	let showing = $state(false);

	/** The destination that the dialog asks about, and what it asks. */
	let asking = $state<'remove' | 'new secret'>('remove');
	let confirmed = $state<ListedDestination>();
	let confirming = $state(false);

	function show(secret: ShownSecret) {
		shown = secret;
		showing = true;
	}

	function edit(destination: ListedDestination | undefined) {
		changing = destination;
		editing = true;
	}

	/** The destination that the dialog sends everything again to. */
	let resent = $state<ListedDestination>();
	let resending = $state(false);

	function sendAgain(destination: ListedDestination) {
		resent = destination;
		resending = true;
	}

	function ask(what: 'remove' | 'new secret', destination: ListedDestination) {
		asking = what;
		confirmed = destination;
		confirming = true;
	}
</script>

<svelte:head>
	<title>{m.page_title({ page: m.destinations() })}</title>
</svelte:head>

<div class="flex max-w-[900px] flex-col gap-6">
	<div class="flex flex-wrap items-center justify-between gap-4">
		<h1 class="text-2xl font-semibold">{m.destinations()}</h1>
		<Button
			disabled={!data.keySecret}
			aria-describedby={data.keySecret ? undefined : 'no-key-secret'}
			onclick={() => edit(undefined)}
		>
			{m.add_destination()}
		</Button>
	</div>
	<p class="text-secondary-foreground">{m.destinations_intro()}</p>

	{#if !data.keySecret}
		<Alert.Root class="print:hidden">
			<Alert.Description id="no-key-secret" class="text-foreground">
				{m.destinations_no_secret()}
			</Alert.Description>
		</Alert.Root>
	{/if}

	{#each data.destinations as destination (destination.id)}
		<DestinationCard
			{destination}
			keySecret={data.keySecret}
			timeZone={data.firstDays.timeZone}
			canSendAgain={data.firstDays.firstAnswer !== null}
			onshown={show}
			onchange={() => edit(destination)}
			onnewsecret={() => ask('new secret', destination)}
			onsendagain={() => sendAgain(destination)}
			onremove={() => ask('remove', destination)}
		/>
	{:else}
		<p>{m.destinations_none()}</p>
	{/each}
</div>

<DestinationDialog
	bind:open={editing}
	destination={changing}
	firstDays={data.firstDays}
	onadded={show}
/>
<SecretDialog bind:open={showing} bind:shown />
<SendAgainDialog
	bind:open={resending}
	destination={resent}
	firstAnswer={data.firstDays.firstAnswer}
/>
<ConfirmDialog bind:open={confirming} {asking} destination={confirmed} onsecret={show} />
