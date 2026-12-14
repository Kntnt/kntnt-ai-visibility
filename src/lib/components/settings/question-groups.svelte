<script lang="ts">
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { useDraft } from '#lib/settings/draft.svelte.ts';
	import { groupField } from '#lib/settings/questions.ts';
	import type { HeldGrouping, HeldQuestion } from '../../../worker/settings/edits.ts';
	import DraftField from './draft-field.svelte';

	/**
	 * The group a question is in of each grouping, or none, under the
	 * grouping's name, as the settings in the draft hold them, and on paper
	 * as a line, as a field of the draft prints. Where it can be changed, as
	 * for a question that is asked, each is a field of the draft that chooses
	 * among the grouping's groups; an archived question's are shown alone.
	 */
	let {
		question,
		groupings,
		editable = false
	}: { question: HeldQuestion; groupings: HeldGrouping[]; editable?: boolean } = $props();

	const draft = useDraft();
</script>

{#each groupings as grouping (grouping.id)}
	{@const group = grouping.groups.find((g) => g.id === question.groups[grouping.id])}
	{@const name = group?.name ?? m.question_no_group()}
	<div class="sm:w-36">
		{#if editable}
			{@const field = groupField(draft, question.id, grouping.id)}
			<DraftField
				label={grouping.name.trim() || m.grouping_no_name()}
				changed={field.changed}
				errors={field.errors}
				printed={name}
			>
				{#snippet control({ id, describedBy, invalid })}
					<NativeSelect.Root
						{id}
						class="w-full"
						bind:value={
							() => group?.id ?? '', (value: string) => (field.value = value === '' ? null : value)
						}
						aria-describedby={describedBy}
						aria-invalid={invalid}
					>
						<NativeSelect.Option value="">{m.question_no_group()}</NativeSelect.Option>
						{#each grouping.groups as option (option.id)}
							<NativeSelect.Option value={option.id}>{option.name}</NativeSelect.Option>
						{/each}
					</NativeSelect.Root>
				{/snippet}
			</DraftField>
		{:else}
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
		{/if}
	</div>
{/each}
