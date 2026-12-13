<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import ThemeButton from '#lib/components/frame/theme-button.svelte';
	import UserMenu from '#lib/components/frame/user-menu.svelte';
	import type { OverviewQuery } from '#lib/overview/address.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { LayoutProps } from './$types';

	/**
	 * The frame of the tool's own pages, for a user signed in: the product and
	 * the organisation, the tabs, the theme button and the user menu, above the content, which is
	 * at most 1,320 pixels wide; and below a page with results, a footer that
	 * says what the tool measures.
	 */
	let { children, data }: LayoutProps = $props();

	// The Overview's filters, which its link keeps while another view is shown.
	let lastOverviewQuery: OverviewQuery = $state('');
	$effect(() => {
		if (page.data.overviewQuery !== undefined) lastOverviewQuery = page.data.overviewQuery;
	});
	const overviewQuery = $derived(page.data.overviewQuery ?? lastOverviewQuery);
</script>

<header class="border-b">
	<div class="mx-auto flex max-w-[1320px] items-center gap-8 px-4 py-2">
		<div class="leading-tight">
			<a href={resolve('/(tool)')} class="font-semibold">{m.product()}</a>
			<div class="text-sm text-muted-foreground">{data.organisation?.name}</div>
		</div>
		<nav aria-label={m.views()}>
			<a
				href={resolve(`/(tool)${overviewQuery}`)}
				aria-current={page.url.pathname === '/' ? 'page' : undefined}
				class="py-2 text-sm font-medium underline-offset-8 aria-[current=page]:underline aria-[current=page]:decoration-2"
			>
				{m.overview()}
			</a>
		</nav>
		<div class="ml-auto flex items-center gap-2">
			<ThemeButton />
			{#if data.user}
				<UserMenu user={data.user} />
			{/if}
		</div>
	</div>
</header>

<main class="mx-auto max-w-[1320px] px-4 py-6">
	{@render children()}
</main>

{#if page.data.results}
	<footer class="border-t px-4 pt-4 pb-7 text-sm text-muted-foreground">
		<p class="mx-auto max-w-[1320px]">{m.results_footer()}</p>
	</footer>
{/if}
