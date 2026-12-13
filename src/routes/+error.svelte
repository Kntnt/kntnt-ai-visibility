<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import EntryPage from '#lib/components/entry/entry-page.svelte';
	import Header from '#lib/components/frame/header.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { LayoutData } from './$types';

	/**
	 * The page for an error, in the user's language: an address that leads
	 * nowhere (404), access refused (403), or any other error, such as one in
	 * the tool (500). A user signed in sees it in the frame of the tool, with
	 * the header and a way back to the Overview; anyone else sees it as sign-in
	 * is shown, with a way to sign in. It never shows the error's message,
	 * which only the server's log holds, so it says nothing of the tool's
	 * internals.
	 */
	const data = $derived(page.data as LayoutData);
	const status = $derived(page.status);
	const error = $derived(
		status === 404
			? { title: m.error_not_found(), text: m.error_not_found_text() }
			: status === 403
				? { title: m.error_refused(), text: m.error_refused_text() }
				: { title: m.error_failed(), text: m.error_failed_text() }
	);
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
{/snippet}

{#if data.user}
	<Header organisation={data.organisation} user={data.user} />

	<main class="mx-auto flex max-w-[1320px] flex-col gap-4 px-4 py-6">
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
