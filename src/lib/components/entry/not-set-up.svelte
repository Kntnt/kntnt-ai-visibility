<script lang="ts">
	import GuideLink from '#lib/components/guide-link.svelte';
	import { guides } from '#lib/guides.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Command from './command.svelte';
	import EntryPage from './entry-page.svelte';

	/**
	 * What every page shows in an installation with no administrator, with a
	 * link to the guide to running the release that runs, whose version it is
	 * given.
	 */
	let { version }: { version: string } = $props();
</script>

<EntryPage title={m.not_set_up_title()}>
	<p>{m.not_set_up_text()}</p>
	<Command command={m.link_command()} />
	<p>
		<GuideLink class="underline" place={guides.firstAdministrator} {version}>
			{m.running_guide_says_more()}
		</GuideLink>
	</p>
</EntryPage>
