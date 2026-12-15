<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import Command from './command.svelte';
	import EntryPage from './entry-page.svelte';
</script>

<!-- What every page shows in an installation with no administrator. -->
<EntryPage title={m.not_set_up_title()}>
	<p>{m.not_set_up_text()}</p>
	<Command command={m.link_command()} />
	<p>
		<a
			class="underline"
			href="https://github.com/Kntnt/kntnt-ai-visibility/blob/main/docs/running.md#the-first-administrator"
		>
			{m.running_guide_says_more()}
		</a>
	</p>
</EntryPage>
