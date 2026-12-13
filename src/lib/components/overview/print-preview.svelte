<script lang="ts">
	import PrinterIcon from '@lucide/svelte/icons/printer';
	import { Dialog } from 'bits-ui';
	import { tick } from 'svelte';
	import { printing, readyForPaper } from '#lib/components/frame/printing.svelte.ts';
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { PagedPreview } from '#lib/print-preview.ts';
	import { printsLinesOfItsOwn } from '#lib/print.ts';

	/**
	 * The Print button, which first shows a preview of the pages the page's
	 * main content prints as, full-screen: A4 pages, laid out by Paged.js from
	 * the page as it prints, with the tool's own header and footer on each.
	 * The preview's Print prints those pages. Its bar, of its own colours,
	 * since the page's style is switched off while it shows, says what the
	 * pages are, with a tip for the browsers that add lines of their own.
	 */

	let open = $state(false);
	let into: HTMLElement | undefined = $state();
	let printButton: HTMLButtonElement | undefined = $state();
	/** The pages laid out, until the preview closes. */
	let preview: PagedPreview | undefined;
	let laidOut = $state(false);
	/** Whether the browser prints its own headers and footers over the pages, unless told not to. */
	let printsOwnLines = $state(false);

	/** Lays out the pages from a copy of the page's main content, as it prints. */
	async function layOut() {
		printsOwnLines = printsLinesOfItsOwn(navigator.userAgent);
		const source = document.querySelector('main');
		if (source === null || into === undefined) return;
		const { PagedPreview, copyForPaper } = await import('#lib/print-preview.ts');
		if (!open) return;
		readyForPaper();
		await tick();
		const copy = copyForPaper(source);
		printing.now = false;
		preview = new PagedPreview(copy, into);
		await preview.pages;
		laidOut = true;
	}

	function close() {
		preview?.close();
		preview = undefined;
		laidOut = false;
	}
</script>

<Dialog.Root
	bind:open
	onOpenChange={(opened) => {
		if (!opened) close();
	}}
>
	<Dialog.Trigger>
		{#snippet child({ props })}
			<Button {...props} variant="outline">
				<PrinterIcon aria-hidden="true" />
				{m.print()}
			</Button>
		{/snippet}
	</Dialog.Trigger>
	<Dialog.Portal>
		<Dialog.Content
			data-print-preview
			class="fixed inset-0 z-50 flex flex-col bg-zinc-700"
			onOpenAutoFocus={(event) => {
				event.preventDefault();
				printButton?.focus();
				void layOut();
			}}
		>
			<div class="flex flex-wrap items-center gap-x-6 gap-y-3 bg-zinc-900 px-5 py-3 text-zinc-50">
				<div class="min-w-0 flex-1">
					<Dialog.Title class="font-semibold">{m.print_preview()}</Dialog.Title>
					<Dialog.Description class="text-sm text-zinc-300">
						{m.print_preview_text()}
					</Dialog.Description>
					{#if printsOwnLines}
						<p class="mt-1 text-sm text-zinc-300">{m.print_preview_tip()}</p>
					{/if}
				</div>
				<div class="flex items-center gap-2">
					<button
						bind:this={printButton}
						type="button"
						class="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md bg-zinc-50 px-3 text-sm font-medium text-zinc-900"
						onclick={async () => {
							await preview?.pages;
							window.print();
						}}
					>
						<PrinterIcon aria-hidden="true" class="size-4" />
						{m.print()}
					</button>
					<Dialog.Close
						class="inline-flex h-9 cursor-pointer items-center rounded-md border border-zinc-500 px-3 text-sm font-medium"
					>
						{m.close()}
					</Dialog.Close>
				</div>
			</div>
			<!-- The pages scroll, so the keyboard must reach them. -->
			<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
			<div
				data-print-preview-pages
				class="min-h-0 flex-1 overflow-auto"
				role="region"
				aria-label={m.print_preview_pages()}
				aria-busy={!laidOut}
				tabindex="0"
			>
				{#if !laidOut}
					<p role="status" class="p-6 text-center text-sm text-zinc-200">
						{m.print_preview_laying_out()}
					</p>
				{/if}
				<div bind:this={into}></div>
			</div>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
