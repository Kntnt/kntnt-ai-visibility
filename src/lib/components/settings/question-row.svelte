<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { useDraft } from '#lib/settings/draft.svelte.ts';
	import {
		isAdded,
		isBroughtBack,
		statusField,
		type QuestionStatus
	} from '#lib/settings/questions.ts';
	import type { HeldGrouping, HeldQuestion } from '../../../worker/settings/edits.ts';
	import DraftField from './draft-field.svelte';
	import QuestionGroups from './question-groups.svelte';
	import QuestionText from './question-text.svelte';

	/**
	 * A question of the Questions section, active or paused, as the draft
	 * holds it: its text, which the draft changes, as a correction or a new
	 * question, marked while the draft adds it or brings it back, and below
	 * it, its status and the group it is in of each grouping, which the draft
	 * changes, and Archive, or Remove for a question that the draft adds.
	 * The row is a group named by the text, so that its fields are the
	 * question's.
	 */
	let {
		question,
		groupings,
		onarchive
	}: {
		/**
		 * As the settings in the draft hold it, under the id that its changes in
		 * the draft are under: for a new question that the draft makes of a
		 * question's changed text, the id of the question it replaces.
		 */
		question: HeldQuestion;
		/** The groupings, as the settings in the draft hold them. */
		groupings: HeldGrouping[];
		/** Archives it, or removes it where the draft adds it. */
		onarchive: () => void;
	} = $props();

	const draft = useDraft();
	const id = $props.id();
	const status = $derived(statusField(draft, question.id));
	const added = $derived(isAdded(draft, question.id));
	const broughtBack = $derived(isBroughtBack(draft, question.id));
	const mark = $derived(
		added ? m.draft_question_added() : broughtBack ? m.draft_question_brought_back() : undefined
	);
	/** The rules it breaks that no field of it shows. */
	const errors = $derived(draft.errorsAt({ item: 'question', id: question.id }));
	const describedBy = $derived(
		[mark && `${id}-mark`, errors.length > 0 && `${id}-error`].filter(Boolean).join(' ') ||
			undefined
	);
	const statuses = $derived<Record<QuestionStatus, string>>({
		active: m.question_active(),
		paused: m.question_paused_status()
	});
</script>

<li class="py-4 first:pt-0 last:pb-0">
	<div
		role="group"
		id="question-{question.id}"
		tabindex="-1"
		aria-labelledby="{id}-text"
		aria-describedby={describedBy}
		class="flex flex-col gap-3 rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
	>
		<QuestionText id={question.id} inputId="{id}-text">
			{#snippet marks()}
				{#if mark}
					<span
						id="{id}-mark"
						class="rounded-full bg-own-row px-2 text-xs font-medium whitespace-nowrap text-up"
					>
						{mark}
					</span>
				{/if}
			{/snippet}
		</QuestionText>
		{#if errors.length > 0}
			<div id="{id}-error" class="text-sm text-destructive">
				{#each errors as error (error)}
					<p>{error}</p>
				{/each}
			</div>
		{/if}
		<div class="grid grid-cols-2 items-end gap-x-4 gap-y-3 sm:flex sm:flex-wrap sm:gap-x-6">
			<div class="sm:w-36">
				<DraftField
					label={m.question_status()}
					changed={status.changed}
					errors={status.errors}
					printed={statuses[status.value]}
				>
					{#snippet control({ id, describedBy, invalid })}
						<NativeSelect.Root
							{id}
							class="w-full"
							bind:value={() => status.value, (value: QuestionStatus) => (status.value = value)}
							aria-describedby={describedBy}
							aria-invalid={invalid}
						>
							{#each Object.entries(statuses) as [value, label] (value)}
								<NativeSelect.Option {value}>{label}</NativeSelect.Option>
							{/each}
						</NativeSelect.Root>
					{/snippet}
				</DraftField>
			</div>
			<QuestionGroups {question} {groupings} editable />
			<Button
				variant="outline"
				size="sm"
				class="col-span-full justify-self-end sm:ml-auto"
				onclick={onarchive}
			>
				{added ? m.remove() : m.question_archive()}
			</Button>
		</div>
	</div>
</li>
