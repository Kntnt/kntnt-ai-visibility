<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import EntryPage from '#lib/components/entry/entry-page.svelte';
	import DeliveryWarning from '#lib/components/frame/delivery-warning.svelte';
	import Header from '#lib/components/frame/header.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { errorPage } from '#lib/views.ts';
	import type { LayoutData } from './$types';

	/**
	 * The page for an error, in the user's language: an address that leads
	 * nowhere (404), access refused (403), or any other error, such as one in
	 * the tool (500). A user signed in sees it in the frame of the tool, with
	 * the header, the warning of failing deliveries, and a way back to the Overview; anyone else sees it as sign-in
	 * is shown, with a way to sign in. It never shows the error's message,
	 * which only the server's log holds, so it says nothing of the tool's
	 * internals; an unexpected error shows the reference that its log line
	 * carries, as "Reference: 7F3A9C2D".
	 */
	const data = $derived(page.data as LayoutData);
	const status = $derived(page.status);
	const error = $derived(errorPage(status));
</script>

<svelte:head>
	<!-- Outside the tool's frame, EntryPage gives the title. -->
	{#if data.user}
		<title>{m.page_title({ page: error.title })}</title>
	{/if}
</svelte:head>

{#snippet explanation()}
	<p>{error.text}</p>
	<p class="text-sm text-muted-foreground">{m.error_code({ status })}</p>
	{#if page.error?.reference}
		<p class="text-sm text-muted-foreground">
			{m.error_reference({ reference: page.error.reference })}
		</p>
	{/if}
{/snippet}

{#if data.user}
	<Header organisation={data.organisation} user={data.user} version={data.version} />
	<DeliveryWarning warning={data.deliveryWarning} role={data.user.role} />

	<main class="mx-auto flex max-w-[1320px] flex-col gap-4 px-4 py-6 print:p-0">
		<h1 class="text-2xl font-semibold">{error.title}</h1>
		{@render explanation()}
		<p><a href={resolve('/(tool)')} class="underline">{m.go_to_overview()}</a></p>
	</main>
{:else}
	<EntryPage title={error.title} organisation={data.organisation?.name}>
		{@render explanation()}
		<p><a href={resolve('/sign-in')} class="underline">{m.sign_in()}</a></p>
	</EntryPage>
{/if}
