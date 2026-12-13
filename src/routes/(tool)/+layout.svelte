<script lang="ts">
	import Header from '#lib/components/frame/header.svelte';
	import type { LayoutProps } from './$types';

	/**
	 * The frame of the tool's own pages, for a user signed in: the header,
	 * above the content, which is at most 1,320 pixels wide.
	 */
	let { children, data }: LayoutProps = $props();
</script>

<Header organisation={data.organisation} user={data.user} />

<main class="mx-auto max-w-[1320px] px-4 py-6">
	{@render children()}
</main>
