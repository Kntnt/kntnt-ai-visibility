<script lang="ts">
	import type { SVGAttributes } from 'svelte/elements';

	/**
	 * The tool's logo: a speech bubble, an AI's answer, with a ring of the
	 * share of answers in the own brand's colour. It follows the theme, and
	 * stands beside the product's name, which names it, so it is hidden from
	 * assistive technology. The favicon, `#lib/assets/favicon.svg`, draws the
	 * same.
	 */
	let { class: className, ...rest }: SVGAttributes<SVGSVGElement> = $props();
</script>

<svg
	viewBox="0 0 32 32"
	aria-hidden="true"
	focusable="false"
	data-logo
	class={['shrink-0', className]}
	{...rest}
>
	<path
		class="fill-primary"
		d="M9 4h14a6 6 0 0 1 6 6v8a6 6 0 0 1-6 6h-8l-6 5v-5.17A6 6 0 0 1 3 18v-8a6 6 0 0 1 6-6z"
	/>
	<circle
		class="stroke-primary-foreground opacity-30"
		cx="16"
		cy="14"
		r="5.5"
		fill="none"
		stroke-width="2.6"
	/>
	<circle
		class="stroke-chart-1"
		cx="16"
		cy="14"
		r="5.5"
		fill="none"
		stroke-width="2.6"
		stroke-linecap="round"
		stroke-dasharray="22.5 34.6"
		transform="rotate(-90 16 14)"
	/>
</svg>
