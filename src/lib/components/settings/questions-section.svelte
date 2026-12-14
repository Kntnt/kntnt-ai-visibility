<script lang="ts">
	import { tick } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { problemInWords, type Problem } from '#lib/settings-errors.ts';
	import { useDraft } from '#lib/settings/draft.svelte.ts';
	import {
		addQuestion,
		archiveQuestion,
		bringBackQuestion,
		draftIdOf,
		isAdded,
		isArchived,
		isReworded,
		questionWithText
	} from '#lib/settings/questions.ts';
	import QuestionGroups from './question-groups.svelte';
	import QuestionRow from './question-row.svelte';
	import Section from './section.svelte';

	/**
	 * The Questions section of Settings: the questions, active and paused, in
	 * the order of the settings, each of which the draft can pause, resume and
	 * archive; a field that adds a question, last; and the archived questions,
	 * apart and folded away, each of which the draft can bring back. It shows
	 * the questions as the settings in the draft hold them, so that one
	 * archived in the draft moves to the archived questions, and one brought
	 * back returns to its place. A new question that the draft makes of a
	 * question's changed text is in the question's place, and its row the
	 * question's, while the question is with the archived questions.
	 */
	const draft = useDraft();
	const questions = $derived(draft.after.questions);
	/** Each under the id that its changes in the draft are under, so that a row stays as its question is reworded. */
	const asked = $derived(
		questions
			.filter((q) => q.status !== 'archived')
			.map((q) => ({ ...q, id: draftIdOf(draft, q.id) }))
	);
	const archived = $derived(questions.filter((q) => q.status === 'archived'));
	const groupings = $derived(draft.after.groupings);

	/** The text of the question to add, as typed, and the rule it breaks, if any, once Add is chosen. */
	let text = $state('');
	let problem = $state<Problem>();
	let input = $state<HTMLInputElement | null>(null);
	let summary = $state<HTMLElement>();

	/** Adds the question typed, unless it is empty or another question has its text. */
	function add(event: SubmitEvent) {
		event.preventDefault();
		const other = questionWithText(draft.after, text);
		if (text.trim() === '') problem = { problem: 'empty' };
		else if (other) {
			problem = {
				problem: other.status === 'archived' ? 'archived-question-taken' : 'question-taken'
			};
		} else {
			addQuestion(draft, text.trim());
			text = '';
			problem = undefined;
		}
	}

	/**
	 * Archives the question, or removes it where the draft adds it, and moves
	 * the focus to where it went: the archived questions, or the field that
	 * adds one.
	 */
	async function archive(id: string) {
		const added = isAdded(draft, id);
		archiveQuestion(draft, id);
		await tick();
		if (added) input?.focus();
		else summary?.focus();
	}

	/** Brings the question back, and moves the focus to it, in its place among the questions. */
	async function bringBack(id: string) {
		bringBackQuestion(draft, id);
		await tick();
		document.getElementById(`question-${id}`)?.focus();
	}
</script>

<Section title={m.questions()} intro={m.questions_intro()}>
	{#if asked.length > 0}
		<ol class="flex flex-col divide-y">
			{#each asked as question (question.id)}
				<QuestionRow {question} {groupings} onarchive={() => archive(question.id)} />
			{/each}
		</ol>
	{:else}
		<p class="text-secondary-foreground">{m.questions_none()}</p>
	{/if}

	<!-- A form, which does nothing on paper. -->
	<form class="flex flex-col gap-3 border-t pt-4 print:hidden" novalidate onsubmit={add}>
		<Field.Field data-invalid={problem ? true : undefined}>
			<Field.Label for="question-to-add">{m.question_add_label()}</Field.Label>
			<div class="flex flex-wrap gap-2">
				<Input
					id="question-to-add"
					class="min-w-0 flex-1 basis-48"
					autocomplete="off"
					bind:ref={input}
					bind:value={
						() => text,
						(typed: string) => {
							text = typed;
							problem = undefined;
						}
					}
					aria-invalid={problem ? true : undefined}
					aria-describedby={problem
						? 'question-to-add-help question-to-add-error'
						: 'question-to-add-help'}
				/>
				<Button type="submit" variant="outline">{m.question_add()}</Button>
			</div>
			<Field.Description id="question-to-add-help">{m.question_add_help()}</Field.Description>
			{#if problem}
				<Field.Error id="question-to-add-error">{problemInWords(problem)}</Field.Error>
			{/if}
		</Field.Field>
	</form>

	{#if archived.length > 0}
		<details class="group border-t pt-4">
			<summary
				bind:this={summary}
				class="flex w-fit cursor-pointer list-none items-center gap-2 rounded-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden"
			>
				{m.questions_archived({ count: archived.length })}
				<span
					aria-hidden="true"
					class="text-xs text-muted-foreground group-open:rotate-180 print:hidden"
				>
					▾
				</span>
			</summary>
			<ol class="mt-2 flex flex-col divide-y">
				{#each archived as question (question.id)}
					{@const archivedNow = isArchived(draft, question.id) || isReworded(draft, question.id)}
					<li class="py-4 last:pb-0">
						<div
							role="group"
							aria-labelledby="archived-{question.id}"
							aria-describedby={archivedNow ? `archived-${question.id}-mark` : undefined}
							class="flex flex-col gap-3"
						>
							<div class="flex flex-wrap items-baseline gap-2">
								<p id="archived-{question.id}" class="text-secondary-foreground">
									{question.text}
								</p>
								{#if archivedNow}
									<span
										id="archived-{question.id}-mark"
										class="rounded-full bg-own-row px-2 text-xs font-medium whitespace-nowrap text-up"
									>
										{m.draft_question_archived()}
									</span>
								{/if}
							</div>
							<div
								class="grid grid-cols-2 items-end gap-x-4 gap-y-3 sm:flex sm:flex-wrap sm:gap-x-6"
							>
								<QuestionGroups {question} {groupings} />
								<Button
									variant="outline"
									size="sm"
									class="col-span-full justify-self-end sm:ml-auto"
									onclick={() => bringBack(question.id)}
								>
									{m.question_bring_back()}
								</Button>
							</div>
						</div>
					</li>
				{/each}
			</ol>
		</details>
	{/if}
</Section>
