<script lang="ts">
	import { resolve } from '$app/paths';
	import ConfirmDialog from '#lib/components/destinations/confirm-dialog.svelte';
	import DestinationCard from '#lib/components/destinations/destination-card.svelte';
	import DestinationDialog from '#lib/components/destinations/destination-dialog.svelte';
	import SecretDialog from '#lib/components/destinations/secret-dialog.svelte';
	import SendAgainDialog from '#lib/components/destinations/send-again-dialog.svelte';
	import { requestLimit } from '#lib/components/destinations/requests.ts';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { ShownSecret } from '#lib/destinations.ts';
	import { guideAddress, guides } from '#lib/guides.ts';
	import { isDetour, sendToAction, takeDetour } from '#lib/outcome.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { DestinationsPage, ListedDestination } from '#lib/server/destinations.ts';
	import type { PageProps } from './$types';

	/**
	 * Destinations, for administrators and integrators: the organisation's
	 * destinations, each in a card of its own, which the page adds, changes,
	 * switches off and on, tests, sends everything again from a day and
	 * removes, each at once, outside Settings' draft. A destination's secret
	 * is shown only when asked for, in a dialog, which never prints. Without a key secret, no destination can be added,
	 * and the page says why. Each action says what happened; where one got
	 * no answer, the page loads itself again, and says what it now shows. It
	 * links to the guide to writing a receiver of the release that runs, in a
	 * tab of its own, and doesn't print the link.
	 */
	let { data }: PageProps = $props();

	/** What the page shows: what it was loaded with, or what it was loaded again with, where an action got no answer, until it is loaded anew. */
	let shown: DestinationsPage = $derived({
		destinations: data.destinations,
		firstDays: data.firstDays,
		keySecret: data.keySecret
	});

	/**
	 * Loads the page again, from its action, which keeps what it shows where
	 * that fails too, and, where the sign-in has ended, loads it once the user
	 * has signed in again.
	 */
	async function reload(): Promise<DestinationsPage | undefined> {
		const outcome = await sendToAction<DestinationsPage, never>(
			`${resolve('/(tool)/destinations')}?/update`,
			new FormData(),
			requestLimit
		);
		if (outcome.kind === 'success') return (shown = outcome.data);
		if (isDetour(outcome)) return takeDetour(outcome, reload);
	}

	/** The dialog that adds or changes a destination, with the one it changes, if any. */
	let editing = $state(false);
	let changing = $state<ListedDestination>();

	/** The secret that the dialog shows. */
	let secretShown = $state<ShownSecret>();
	let showing = $state(false);

	/** The destination that the dialog asks about, and what it asks. */
	let asking = $state<'remove' | 'new secret'>('remove');
	let confirmed = $state<ListedDestination>();
	let confirming = $state(false);

	function show(secret: ShownSecret) {
		secretShown = secret;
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
			disabled={!shown.keySecret}
			aria-describedby={shown.keySecret ? undefined : 'no-key-secret'}
			onclick={() => edit(undefined)}
		>
			{m.add_destination()}
		</Button>
	</div>
	<p class="text-secondary-foreground">{m.destinations_intro()}</p>
	<p class="print:hidden">
		<!-- eslint-disable svelte/no-navigation-without-resolve -- the guide, outside the tool -->
		<a
			class="underline"
			href={guideAddress(guides.receivers, data.version)}
			target="_blank"
			rel="noopener noreferrer"
		>
			{m.destinations_receivers_guide()}
		</a>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
	</p>

	{#if !shown.keySecret}
		<Alert.Root class="print:hidden">
			<Alert.Description id="no-key-secret" class="text-foreground">
				{m.destinations_no_secret()}
			</Alert.Description>
		</Alert.Root>
	{/if}

	{#each shown.destinations as destination (destination.id)}
		<DestinationCard
			{destination}
			keySecret={shown.keySecret}
			timeZone={shown.firstDays.timeZone}
			canSendAgain={shown.firstDays.firstAnswer !== null}
			{reload}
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
	destinations={shown.destinations}
	firstDays={shown.firstDays}
	{reload}
	onadded={show}
/>
<SecretDialog bind:open={showing} bind:shown={secretShown} />
<SendAgainDialog
	bind:open={resending}
	destination={resent}
	firstAnswer={shown.firstDays.firstAnswer}
	{reload}
/>
<ConfirmDialog bind:open={confirming} {asking} destination={confirmed} {reload} onsecret={show} />
