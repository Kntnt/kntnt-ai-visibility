<script lang="ts">
	import { untrack } from 'svelte';
	import { page } from '$app/state';
	import NotSetUp from '#lib/components/entry/not-set-up.svelte';
	import SeveralOrganisations from '#lib/components/entry/several-organisations.svelte';
	import PrintFrame from '#lib/components/frame/print-frame.svelte';
	import SignInDialog from '#lib/components/frame/sign-in-dialog.svelte';
	import { ThemeChoice, setThemeChoice } from '#lib/components/frame/theme.svelte.ts';
	import { Toaster } from '#lib/components/ui/sonner/index.js';
	import * as Tooltip from '#lib/components/ui/tooltip/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { pageNumbering } from '#lib/print.ts';
	import { viewName } from '#lib/views.ts';
	import './layout.css';
	import favicon from '#lib/assets/favicon.svg';
	import type { LayoutProps } from './$types';

	let { children, data }: LayoutProps = $props();

	// The theme the server drew the page in, which a theme button may change.
	setThemeChoice(new ThemeChoice(untrack(() => data.theme)));

	const view = $derived(
		viewName({
			route: page.route.id,
			status: page.status,
			error: page.error !== null,
			notice: data.notice
		})
	);
</script>

<svelte:head>
	<!-- The SVG for browsers that take one, the ICO for the others, and a PNG for
	     a phone's home screen; static/ holds the last two, drawn from the SVG. -->
	<link rel="icon" href="/favicon.ico" sizes="32x32" />
	<link rel="icon" href={favicon} type="image/svg+xml" />
	<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
	<!-- eslint-disable svelte/no-at-html-tags -- the tool's own words, written as CSS strings -->
	{@html `<style>${pageNumbering()}</style>`}
	<!-- eslint-enable svelte/no-at-html-tags -->
</svelte:head>

<Tooltip.Provider>
	<PrintFrame organisation={data.organisation?.name} {view} today={data.today}>
		{#if data.notice === 'no administrator'}
			<NotSetUp version={data.version} />
		{:else if data.notice === 'several organisations'}
			<SeveralOrganisations version={data.version} />
		{:else}
			{@render children()}
		{/if}
	</PrintFrame>
</Tooltip.Provider>

<!-- Where a request finds that the sign-in has ended, the user signs in again here, on the page. -->
{#if data.user}
	<SignInDialog user={data.user} />
{/if}

<!-- The toasts of every page, in a region that announces them as they come. -->
<Toaster containerAriaLabel={m.notifications()} />
