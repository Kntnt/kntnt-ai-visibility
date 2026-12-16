<script lang="ts">
	import GuideLink from '#lib/components/guide-link.svelte';
	import { guides } from '#lib/guides.ts';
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
		<GuideLink class="underline" place={guides.splitting} {version}>
			{m.running_guide_says_how()}
		</GuideLink>
	</p>
</EntryPage>
