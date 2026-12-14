<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import type { HeldGrouping, HeldQuestion } from '../../../worker/settings/edits.ts';

	/**
	 * The group a question is in of each grouping, or none, under the
	 * grouping's name, as the settings in the draft hold them, and on paper
	 * as a line, as a field of the draft prints. They are changed with the
	 * groupings.
	 */
	let { question, groupings }: { question: HeldQuestion; groupings: HeldGrouping[] } = $props();
</script>

{#each groupings as grouping (grouping.id)}
	{@const group = grouping.groups.find((g) => g.id === question.groups[grouping.id])}
	{@const name = group?.name ?? m.question_no_group()}
	<div class="sm:w-36">
		<div class="flex flex-col gap-3 print:hidden">
			<span class="text-sm leading-snug font-medium">{grouping.name}</span>
			<span class={['flex min-h-9 items-center', !group && 'text-secondary-foreground']}>
				{name}
			</span>
		</div>
		<p class="hidden print:block">
			<span class="font-medium">{grouping.name}:</span>
			{name}
		</p>
	</div>
{/each}
