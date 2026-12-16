<script lang="ts">
	import { guideAddress, guides } from '#lib/guides.ts';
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
		<!-- eslint-disable svelte/no-navigation-without-resolve -- the guide, outside the tool -->
		<a class="underline" href={guideAddress(guides.splitting, version)}>
			{m.running_guide_says_how()}
		</a>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
	</p>
</EntryPage>
