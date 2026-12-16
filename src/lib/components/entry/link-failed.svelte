<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { messageOf, type Failure } from '#lib/outcome.ts';
	import { m } from '#lib/paraglide/messages.js';
	import EntryPage from './entry-page.svelte';

	/**
	 * What a link's page shows where the tool could not say what the link
	 * leads to, rather than that it no longer works: an unexpected error, with
	 * its reference, or no answer, and a button that tries again.
	 */
	let {
		failure,
		organisation,
		ontryagain
	}: { failure: Failure; organisation?: string; ontryagain: () => void } = $props();
</script>

<EntryPage title={m.link_failed_title()} {organisation}>
	<p role="alert">{messageOf(failure)}</p>
	<Button class="self-start" onclick={ontryagain}>{m.try_again()}</Button>
</EntryPage>
