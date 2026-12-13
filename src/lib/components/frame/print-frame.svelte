<script lang="ts">
	import { flushSync, onMount, type Snippet } from 'svelte';
	import { formatDate } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { printing } from './printing.svelte.ts';

	/**
	 * The frame that every page prints in, as a table whose header and footer
	 * groups the browser repeats on each printed page: the tool's own header,
	 * with the tool, the organisation and the view, and its footer, with what
	 * the tool measures and the day it was printed. On screen it shows the
	 * page alone. It is laid out by the style sheet only, so that a paged-media
	 * library can lay out the same pages.
	 */
	let {
		organisation,
		view,
		today,
		children
	}: {
		organisation?: string;
		/** The name of the view the page shows, if it has one. */
		view?: string;
		/** The day the server drew the page on, until the browser gives its own. */
		today: string;
		children: Snippet;
	} = $props();

	/** The day of printing, in the browser's own time zone once it runs, taken again as it prints. */
	let printedOn = $derived(today);
	function takeToday() {
		const now = new Date();
		const two = (n: number) => String(n).padStart(2, '0');
		printedOn = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
	}
	onMount(takeToday);

	/** Readies the page for paper, at once, since the browser lays it out as soon as this returns. */
	function beforePrint() {
		takeToday();
		printing.now = true;
		flushSync();
	}
</script>

<svelte:window onbeforeprint={beforePrint} onafterprint={() => (printing.now = false)} />

<div class="contents print:table print:w-full print:table-fixed">
	<div data-print="header" class="hidden break-inside-avoid print:table-header-group">
		<div
			class="mb-6 flex items-baseline justify-between gap-6 border-b pt-[10mm] pb-2 text-sm text-secondary-foreground"
		>
			<p>
				<span class="font-semibold text-foreground">{m.product()}</span>
				{#if organisation}
					· {organisation}
				{/if}
			</p>
			{#if view}
				<p class="text-right">{view}</p>
			{/if}
		</div>
	</div>
	<div class="contents print:table-row-group">
		{@render children()}
	</div>
	<div data-print="footer" class="hidden break-inside-avoid print:table-footer-group">
		<div
			class="mt-6 flex items-baseline justify-between gap-6 border-t pt-2 text-xs text-secondary-foreground"
		>
			<p>{m.results_footer()}</p>
			<p class="whitespace-nowrap">{m.printed({ date: formatDate(printedOn) })}</p>
		</div>
	</div>
</div>
