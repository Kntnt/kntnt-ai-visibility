<script lang="ts">
	import { cn } from '#lib/utils.js';

	/**
	 * An answer's text, as HTML that the server has rendered with its marks
	 * and sanitised, formatted or raw, with the tooltip of each mark: it shows
	 * on hover, and on keyboard focus, since a mark outside a link takes the
	 * focus and a link does itself. Escape hides it before it closes the sheet.
	 */
	let { html, raw }: { html: string; raw: boolean } = $props();

	const id = $props.id();
	let box: HTMLDivElement | null = $state(null);
	let tipElement: HTMLDivElement | null = $state(null);
	/** The tooltip shown: its text, and where its mark is, below which it shows. */
	let tip: { text: string; left: number; top: number } | undefined = $state.raw();
	/** The mark whose tooltip shows, which the tooltip describes. */
	let anchor: HTMLElement | undefined;

	/** The mark that an event's target is in, if any. */
	const markOf = (target: EventTarget | null) =>
		target instanceof Element ? target.closest<HTMLElement>('[data-tip]') : null;

	function show(mark: HTMLElement) {
		if (anchor !== mark) anchor?.removeAttribute('aria-describedby');
		anchor = mark;
		mark.setAttribute('aria-describedby', `${id}-tip`);
		const outer = box!.getBoundingClientRect();
		// Below the first line of a mark that wraps.
		const rect = mark.getClientRects()[0] ?? mark.getBoundingClientRect();
		tip = {
			text: mark.dataset.tip ?? '',
			left: rect.left - outer.left,
			top: rect.bottom - outer.top + 6
		};
	}

	function hide() {
		anchor?.removeAttribute('aria-describedby');
		anchor = undefined;
		tip = undefined;
	}

	$effect(() => {
		const element = box;
		if (element === null) return;
		const over = (event: PointerEvent) => {
			const mark = markOf(event.target);
			if (mark) show(mark);
		};
		const out = (event: PointerEvent) => {
			const mark = markOf(event.target);
			if (mark === null || mark.contains(event.relatedTarget as Node | null)) return;
			// Out of a mention in a link, into the link, whose tooltip then shows.
			const next = markOf(event.relatedTarget);
			if (next && element.contains(next)) show(next);
			else if (document.activeElement !== mark) hide();
		};
		const focusIn = (event: FocusEvent) => {
			const mark = markOf(event.target);
			if (mark) show(mark);
		};
		// Escape hides a tooltip that shows, and only that, before it closes the sheet.
		const keyDown = (event: KeyboardEvent) => {
			if (event.key !== 'Escape' || tip === undefined) return;
			event.stopPropagation();
			hide();
		};
		element.addEventListener('pointerover', over);
		element.addEventListener('pointerout', out);
		element.addEventListener('focusin', focusIn);
		element.addEventListener('focusout', hide);
		element.addEventListener('keydown', keyDown);
		return () => {
			element.removeEventListener('pointerover', over);
			element.removeEventListener('pointerout', out);
			element.removeEventListener('focusin', focusIn);
			element.removeEventListener('focusout', hide);
			element.removeEventListener('keydown', keyDown);
		};
	});

	// A new text, formatted or raw, has marks of its own.
	$effect(() => {
		void html;
		return hide;
	});

	// Within the text's width, however near its right edge the mark is.
	$effect(() => {
		if (tip === undefined || tipElement === null || box === null) return;
		const widest = box.clientWidth - tipElement.offsetWidth;
		tipElement.style.left = `${Math.max(0, Math.min(tip.left, widest))}px`;
		tipElement.style.top = `${tip.top}px`;
	});
</script>

<div class="relative">
	<!-- eslint-disable svelte/no-at-html-tags -- rendered from the answer's text on the server, and sanitised there -->
	<div
		bind:this={box}
		class={cn(
			'answer-text rounded-md px-3 py-2 break-words',
			raw
				? 'bg-muted/60 font-mono text-[13px] leading-relaxed whitespace-pre-wrap'
				: 'answer-formatted border text-sm'
		)}
	>
		{@html html}
	</div>
	<!-- eslint-enable svelte/no-at-html-tags -->
	{#if tip}
		<div
			bind:this={tipElement}
			id="{id}-tip"
			role="tooltip"
			class="pointer-events-none absolute z-50 w-max max-w-xs rounded-md bg-foreground px-3 py-1.5 text-xs text-background"
		>
			<!-- One line to each line of the text. -->
			<span class="whitespace-pre-line">{tip.text}</span>
		</div>
	{/if}
</div>
