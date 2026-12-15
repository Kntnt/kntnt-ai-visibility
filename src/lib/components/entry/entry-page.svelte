<script lang="ts">
	import type { Snippet } from 'svelte';
	import Logo from '#lib/components/frame/logo.svelte';
	import ThemeButton from '#lib/components/frame/theme-button.svelte';
	import * as Card from '#lib/components/ui/card/index.js';
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * A page outside the tool itself, such as sign-in, set-up or a notice that
	 * takes the tool's place: a card in the middle of the window, headed by the
	 * product's name, the organisation's where it has one, and the page's own,
	 * with the theme button in the corner.
	 */
	let {
		title,
		organisation,
		children
	}: { title: string; organisation?: string; children: Snippet } = $props();
</script>

<svelte:head>
	<title>{m.page_title({ page: title })}</title>
</svelte:head>

<header class="absolute top-4 right-4 print:hidden">
	<ThemeButton />
</header>

<main class="flex min-h-svh items-center justify-center p-4 print:block print:min-h-0 print:p-0">
	<Card.Root class="w-full max-w-md">
		<Card.Header>
			<div class="flex items-center gap-3">
				<Logo class="size-8" />
				<p class="text-sm text-muted-foreground">
					{m.product()}
					{#if organisation}
						<br />
						<span class="font-medium text-foreground">{organisation}</span>
					{/if}
				</p>
			</div>
			<h1 class="text-xl font-semibold">{title}</h1>
		</Card.Header>
		<Card.Content class="flex flex-col gap-4">
			{@render children()}
		</Card.Content>
	</Card.Root>
</main>
