<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import type { QuestionStatus } from '#lib/server/metrics.ts';

	/** The dashed mark of a question that is paused or archived; nothing for one that is asked. */
	let { status }: { status: QuestionStatus } = $props();
</script>

{#if status !== 'active'}
	<span
		class="rounded-full border border-dashed border-muted-foreground px-2 text-xs leading-5 whitespace-nowrap text-secondary-foreground"
	>
		{status === 'paused' ? m.question_paused() : m.question_archived()}
	</span>
{/if}
