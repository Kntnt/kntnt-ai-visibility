<script lang="ts">
	import { guideAddress } from '#lib/guides.ts';
	import { m } from '#lib/paraglide/messages.js';
	import EntryPage from './entry-page.svelte';

	/**
	 * What every page shows in an installation from before 0.3.0 that holds
	 * several organisations, with a link to the guide to running the release
	 * that runs, whose version it is given.
	 */
	let { version }: { version: string } = $props();
</script>

<EntryPage title={m.several_organisations_title()}>
	<p>{m.several_organisations_text()}</p>
	<p>
		<a class="underline" href={guideAddress('running', version, 'splitting-an-installation')}>
			{m.running_guide_says_how()}
		</a>
	</p>
</EntryPage>
