<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { OverviewQuery } from '#lib/overview/address.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { Role } from '#lib/server/installation.ts';
	import ThemeButton from './theme-button.svelte';
	import UserMenu from './user-menu.svelte';

	/**
	 * The header of the tool's own pages, and of the error pages for a user
	 * signed in: the product and the organisation, the tabs, the theme button
	 * and the user menu, across the content, which is at most 1,320 pixels wide.
	 */
	let {
		organisation,
		user,
		overviewQuery = ''
	}: {
		organisation?: { name: string };
		user?: { name: string; email: string; role: Role };
		/** The query string that chooses what the Overview shows, which its tab keeps. */
		overviewQuery?: OverviewQuery;
	} = $props();

	/** A tab, the current one underlined. Settings is for administrators alone. */
	const tab =
		'py-2 text-sm font-medium underline-offset-8 aria-[current=page]:underline aria-[current=page]:decoration-2';
</script>

<header class="border-b print:hidden">
	<div class="mx-auto flex max-w-[1320px] items-center gap-8 px-4 py-2">
		<div class="leading-tight">
			<a href={resolve('/(tool)')} class="font-semibold">{m.product()}</a>
			<div class="text-sm text-muted-foreground">{organisation?.name}</div>
		</div>
		<nav aria-label={m.views()} class="flex gap-6">
			<a
				href={resolve(`/(tool)${overviewQuery}`)}
				aria-current={page.url.pathname === '/' ? 'page' : undefined}
				class={tab}
			>
				{m.overview()}
			</a>
			{#if user?.role === 'administrator'}
				<a
					href={resolve('/(tool)/settings')}
					aria-current={page.url.pathname.startsWith('/settings') ? 'page' : undefined}
					class={tab}
				>
					{m.settings()}
				</a>
			{/if}
		</nav>
		<div class="ml-auto flex items-center gap-2">
			<ThemeButton />
			{#if user}
				<UserMenu {user} />
			{/if}
		</div>
	</div>
</header>
