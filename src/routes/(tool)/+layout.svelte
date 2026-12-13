<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import UserMenu from '#lib/components/frame/user-menu.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { LayoutProps } from './$types';

	/**
	 * The frame of the tool's own pages, for a user signed in: the product and
	 * the organisation, the tabs and the user menu, above the content, which is
	 * at most 1,320 pixels wide.
	 */
	let { children, data }: LayoutProps = $props();
</script>

<header class="border-b">
	<div class="mx-auto flex max-w-[1320px] items-center gap-8 px-4 py-2">
		<div class="leading-tight">
			<a href={resolve('/(tool)')} class="font-semibold">{m.product()}</a>
			<div class="text-sm text-muted-foreground">{data.organisation?.name}</div>
		</div>
		<nav aria-label={m.views()}>
			<a
				href={resolve('/(tool)')}
				aria-current={page.url.pathname === '/' ? 'page' : undefined}
				class="py-2 text-sm font-medium underline-offset-8 aria-[current=page]:underline aria-[current=page]:decoration-2"
			>
				{m.overview()}
			</a>
		</nav>
		{#if data.user}
			<div class="ml-auto">
				<UserMenu user={data.user} />
			</div>
		{/if}
	</div>
</header>

<main class="mx-auto max-w-[1320px] px-4 py-6">
	{@render children()}
</main>
