<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import ThemeButton from '#lib/components/frame/theme-button.svelte';
	import UserMenu from '#lib/components/frame/user-menu.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { LayoutProps } from './$types';

	/**
	 * The frame of the tool's own pages, for a user signed in: the product and
	 * the organisation, the tabs, the theme button and the user menu, above the content, which is
	 * at most 1,320 pixels wide.
	 */
	let { children, data }: LayoutProps = $props();

	/** A tab, the current one underlined. Settings is for administrators alone. */
	const tab =
		'py-2 text-sm font-medium underline-offset-8 aria-[current=page]:underline aria-[current=page]:decoration-2';
</script>

<header class="border-b">
	<div class="mx-auto flex max-w-[1320px] items-center gap-8 px-4 py-2">
		<div class="leading-tight">
			<a href={resolve('/(tool)')} class="font-semibold">{m.product()}</a>
			<div class="text-sm text-muted-foreground">{data.organisation?.name}</div>
		</div>
		<nav aria-label={m.views()} class="flex gap-6">
			<a
				href={resolve('/(tool)')}
				aria-current={page.url.pathname === '/' ? 'page' : undefined}
				class={tab}
			>
				{m.overview()}
			</a>
			{#if data.user?.role === 'administrator'}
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
			{#if data.user}
				<UserMenu user={data.user} />
			{/if}
		</div>
	</div>
</header>

<main class="mx-auto max-w-[1320px] px-4 py-6">
	{@render children()}
</main>
