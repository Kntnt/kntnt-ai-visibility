<script lang="ts">
	import { page } from '$app/state';
	import DeliveryWarning from '#lib/components/frame/delivery-warning.svelte';
	import Header from '#lib/components/frame/header.svelte';
	import type { OverviewQuery } from '#lib/overview/address.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { LayoutProps } from './$types';

	/**
	 * The frame of the tool's own pages, for a user signed in: the header, and
	 * under it the warning of failing deliveries, if any, above the content,
	 * which is at most 1,320 pixels wide; and below a page with results, a
	 * footer that says what the tool measures.
	 */
	let { children, data }: LayoutProps = $props();

	// The Overview's filters, which its tab keeps while another view is shown.
	let lastOverviewQuery: OverviewQuery = $state('');
	$effect(() => {
		if (page.data.overviewQuery !== undefined) lastOverviewQuery = page.data.overviewQuery;
	});
	const overviewQuery = $derived(page.data.overviewQuery ?? lastOverviewQuery);
</script>

<!-- The hook has sent a visitor without a session to sign-in. -->
{#if data.user}
	<Header
		organisation={data.organisation}
		user={data.user}
		version={data.version}
		{overviewQuery}
	/>
	<DeliveryWarning warning={data.deliveryWarning} role={data.user.role} />
{/if}

<main class="mx-auto max-w-[1320px] px-4 py-6 print:p-0">
	{@render children()}
</main>

{#if page.data.results}
	<footer class="border-t px-4 pt-4 pb-7 text-sm text-muted-foreground print:hidden">
		<p class="mx-auto max-w-[1320px]">{m.results_footer()}</p>
	</footer>
{/if}
