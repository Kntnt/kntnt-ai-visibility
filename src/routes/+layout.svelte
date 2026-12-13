<script lang="ts">
	import NotSetUp from '#lib/components/entry/not-set-up.svelte';
	import SeveralOrganisations from '#lib/components/entry/several-organisations.svelte';
	import './layout.css';
	import favicon from '#lib/assets/favicon.svg';
	import type { LayoutProps } from './$types';

	let { children, data }: LayoutProps = $props();
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

{#if data.notice === 'no administrator'}
	<NotSetUp />
{:else if data.notice === 'several organisations'}
	<SeveralOrganisations />
{:else}
	{@render children()}
{/if}
