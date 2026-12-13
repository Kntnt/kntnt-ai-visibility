<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * How to read a printed Overview, which only a printout shows, at its
	 * end, so that it can be read without the tool: the three metrics'
	 * definitions, and what ±, the interval of a change and the parentheses
	 * around a change mean.
	 */
	let { brand }: { brand: string } = $props();

	const id = $props.id();
</script>

<section
	aria-labelledby={id}
	class="mt-4 hidden rounded-xl border bg-card px-5 py-4 text-sm print:block"
>
	<h2 {id} class="text-lg font-semibold">{m.report_how_to_read()}</h2>
	<ul class="mt-2 flex list-disc flex-col gap-1 pl-5">
		<li>{m.exposure_rate_definition({ brand })}</li>
		<li>{m.mention_rate_definition({ brand })}</li>
		<li>{m.citation_rate_definition({ brand })}</li>
		<li>{m.report_margin()}</li>
		<li>{m.report_change()}</li>
		<li>{m.report_parentheses()}</li>
	</ul>
</section>
