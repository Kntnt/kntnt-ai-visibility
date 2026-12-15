<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import EntryPage from './entry-page.svelte';
</script>

<!-- What every page shows in an installation from before 0.3.0 that holds several organisations. -->
<EntryPage title={m.several_organisations_title()}>
	<p>{m.several_organisations_text()}</p>
	<p>
		<a
			class="underline"
			href="https://github.com/Kntnt/kntnt-ai-visibility/blob/main/docs/running.md#splitting-an-installation"
		>
			{m.running_guide_says_how()}
		</a>
	</p>
</EntryPage>
