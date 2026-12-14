<script lang="ts">
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { formatDateTime } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { AnalysisState } from '#lib/server/status.ts';
	import Part from './part.svelte';

	/**
	 * How many answers await analysis, and while the analysis keeps failing,
	 * when it failed most recently and why.
	 */
	let { analysis, timeZone }: { analysis: AnalysisState; timeZone: string } = $props();
</script>

<Part title={m.status_analysis()}>
	<p>
		{analysis.awaiting === 0
			? m.status_awaiting_none()
			: m.status_awaiting({ count: analysis.awaiting })}
	</p>
	{#if analysis.failure}
		<Alert.Root variant="destructive">
			<Alert.Title>{m.status_analysis_failing()}</Alert.Title>
			<Alert.Description class="break-words">
				{m.status_analysis_failed_at({
					time: formatDateTime(analysis.failure.failedAt, timeZone),
					error: analysis.failure.error
				})}
			</Alert.Description>
		</Alert.Root>
	{/if}
</Part>
