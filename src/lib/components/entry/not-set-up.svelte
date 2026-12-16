<script lang="ts">
	import { guideAddress, guides } from '#lib/guides.ts';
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
		<!-- eslint-disable svelte/no-navigation-without-resolve -- the guide, outside the tool -->
		<a class="underline" href={guideAddress(guides.firstAdministrator, version)}>
			{m.running_guide_says_more()}
		</a>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
	</p>
</EntryPage>
