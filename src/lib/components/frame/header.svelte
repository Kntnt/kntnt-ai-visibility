<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { connectsDestinations } from '#lib/destinations.ts';
	import type { OverviewQuery } from '#lib/overview/address.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { Role } from '#lib/server/installation.ts';
	import Logo from './logo.svelte';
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
		version,
		overviewQuery = ''
	}: {
		organisation?: { name: string };
		user: { name: string; email: string; role: Role };
		/** The version of the release that runs, whose guide Help opens. */
		version: string;
		/** The query string that chooses what the Overview shows, which its tab keeps. */
		overviewQuery?: OverviewQuery;
	} = $props();

	/**
	 * A tab, the current one underlined. Settings and Status are for
	 * administrators alone, and Destinations for administrators and integrators.
	 */
	const tab =
		'py-2 text-sm font-medium underline-offset-8 aria-[current=page]:underline aria-[current=page]:decoration-2';
</script>

<!-- Where the screen is too narrow for one row, what doesn't fit wraps to the next, in order. -->
<header class="border-b print:hidden">
	<div
		class="mx-auto flex max-w-[1320px] flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 sm:gap-x-8"
	>
		<div class="flex items-center gap-3">
			<Logo class="size-8" />
			<div class="leading-tight">
				<a href={resolve('/(tool)')} class="font-semibold">{m.product()}</a>
				<div class="text-sm text-muted-foreground">{organisation?.name}</div>
			</div>
		</div>
		<nav aria-label={m.views()} class="flex gap-4 sm:gap-6">
			<a
				href={resolve(`/(tool)${overviewQuery}`)}
				aria-current={page.url.pathname === '/' ? 'page' : undefined}
				class={tab}
			>
				{m.overview()}
			</a>
			{#if user.role === 'administrator'}
				<a
					href={resolve('/(tool)/settings')}
					aria-current={page.url.pathname.startsWith('/settings') ? 'page' : undefined}
					class={tab}
				>
					{m.settings()}
				</a>
				<a
					href={resolve('/(tool)/status')}
					aria-current={page.url.pathname.startsWith('/status') ? 'page' : undefined}
					class={tab}
				>
					{m.status()}
				</a>
			{/if}
			{#if connectsDestinations(user.role)}
				<a
					href={resolve('/(tool)/destinations')}
					aria-current={page.url.pathname.startsWith('/destinations') ? 'page' : undefined}
					class={tab}
				>
					{m.destinations()}
				</a>
			{/if}
		</nav>
		<div class="ml-auto flex items-center gap-2">
			<ThemeButton />
			<UserMenu {user} {version} />
		</div>
	</div>
</header>
