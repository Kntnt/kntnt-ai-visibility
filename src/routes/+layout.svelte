<script lang="ts">
	import { untrack } from 'svelte';
	import type { Path } from '$app/types';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import NotSetUp from '#lib/components/entry/not-set-up.svelte';
	import SeveralOrganisations from '#lib/components/entry/several-organisations.svelte';
	import { ThemeChoice, setThemeChoice } from '#lib/components/frame/theme.svelte.ts';
	import { Toaster } from '#lib/components/ui/sonner/index.js';
	import * as Tooltip from '#lib/components/ui/tooltip/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { locales, localizeHref } from '#lib/paraglide/runtime.js';
	import './layout.css';
	import favicon from '#lib/assets/favicon.svg';
	import type { LayoutProps } from './$types';

	let { children, data }: LayoutProps = $props();

	// The theme the server drew the page in, which a theme button may change.
	setThemeChoice(new ThemeChoice(untrack(() => data.theme)));
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

<Tooltip.Provider>
	{#if data.notice === 'no administrator'}
		<NotSetUp />
	{:else if data.notice === 'several organisations'}
		<SeveralOrganisations />
	{:else}
		{@render children()}
	{/if}
</Tooltip.Provider>

<!-- The toasts of every page, in a region that announces them as they come. -->
<Toaster containerAriaLabel={m.notifications()} />

<div style="display:none">
	{#each locales as locale (locale)}
		<a href={resolve(localizeHref(page.url.pathname, { locale }) as Path)}>{locale}</a>
	{/each}
</div>
