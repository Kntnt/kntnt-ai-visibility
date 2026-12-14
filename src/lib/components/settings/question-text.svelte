<script lang="ts">
	import type { Snippet } from 'svelte';
	import { untrack } from 'svelte';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { useDraft } from '#lib/settings/draft.svelte.ts';
	import { questionText, type SavedAs } from '#lib/settings/questions.ts';

	/**
	 * A question's text, as a field of the draft, which names the question's
	 * row. Changed, it asks whether the change is a small correction of the
	 * same question or a new question, as the correction rule preselects
	 * (ADR 0004). A correction within the rule shows an orange warning, and
	 * one outside it a red warning and a box to tick, without which it can't
	 * be saved. A question that the draft adds has nothing to choose.
	 */
	let {
		id,
		inputId,
		marks
	}: {
		/** The id that the question's changes in the draft are under. */
		id: string;
		/** The id of the field, which the question's row is named by. */
		inputId: string;
		/** Marks of the question to show beside the field, such as Added. */
		marks?: Snippet;
	} = $props();

	const draft = useDraft();
	const uid = $props.id();
	const text = $derived(questionText(draft, id));

	/**
	 * The text as typed, which the draft holds without the white space at its
	 * ends, and which follows the draft when it changes the text otherwise, as
	 * when it is thrown away.
	 */
	let typed = $state(untrack(() => text.value));
	$effect(() => {
		const value = text.value;
		if (untrack(() => typed.trim()) !== value) typed = value;
	});

	const choices = $derived<{ as: SavedAs; label: string; help: string }[]>([
		{ as: 'correction', label: m.question_correction(), help: m.question_correction_help() },
		{ as: 'new-question', label: m.question_new(), help: m.question_new_help() }
	]);
	const choosing = $derived(text.changed && text.verdict !== null);
	const warning = $derived(
		choosing && text.as === 'correction' && text.verdict !== 'case-and-punctuation'
			? text.verdict
			: null
	);
	const invalid = $derived(text.errors.length > 0 ? true : undefined);
	const describedBy = $derived(
		[text.changed && `${uid}-changed`, invalid && `${uid}-error`].filter(Boolean).join(' ') ||
			undefined
	);
</script>

<div class="flex flex-col gap-3">
	<div class="flex flex-col gap-2">
		<label for={inputId} class="sr-only">{m.question_text()}</label>
		<div class="flex flex-wrap items-center gap-2 print:hidden">
			<Input
				id={inputId}
				class="min-w-0 flex-1 basis-64 font-medium"
				autocomplete="off"
				bind:value={
					() => typed,
					(value: string) => {
						typed = value;
						text.value = value.trim();
					}
				}
				aria-describedby={describedBy}
				aria-invalid={invalid}
			/>
			{@render marks?.()}
			{#if text.changed}
				<span
					id="{uid}-changed"
					class="rounded-full bg-own-row px-2 text-xs font-medium whitespace-nowrap text-up"
				>
					{m.draft_changed()}
				</span>
			{/if}
		</div>
		{#if invalid}
			<Field.Error id="{uid}-error">
				{#each text.errors as error (error)}
					<p>{error}</p>
				{/each}
			</Field.Error>
		{/if}
		<p class="hidden font-medium print:block">
			{text.value}
			{#if text.changed}({m.draft_changed()}){/if}
		</p>
	</div>

	{#if choosing}
		<fieldset class="flex flex-col gap-2 print:hidden">
			<legend class="mb-2 text-sm leading-snug font-medium">{m.question_text_saved_as()}</legend>
			{#each choices as { as, label, help } (as)}
				<label class="flex w-fit cursor-pointer items-start gap-2">
					<input
						type="radio"
						name="{uid}-as"
						value={as}
						class="mt-1 size-4 shrink-0 accent-primary"
						checked={text.as === as}
						onchange={() => (text.as = as)}
						aria-describedby={[
							`${uid}-${as}-help`,
							as === 'correction' && warning && `${uid}-warning`
						]
							.filter(Boolean)
							.join(' ')}
					/>
					<span class="flex flex-col">
						<span>{label}</span>
						<span id="{uid}-{as}-help" class="text-sm text-muted-foreground">{help}</span>
					</span>
				</label>
			{/each}
			<div aria-live="polite" class="flex flex-col gap-2">
				{#if warning === 'within'}
					<p id="{uid}-warning" class="text-sm text-down">{m.question_correction_within()}</p>
				{:else if warning === 'outside'}
					<p id="{uid}-warning" class="text-sm text-destructive">
						{m.question_correction_outside()}
					</p>
					<label class="flex w-fit cursor-pointer items-start gap-2">
						<input
							type="checkbox"
							class="mt-1 size-4 shrink-0 accent-primary"
							checked={text.moreThanACorrection}
							onchange={(event) => (text.moreThanACorrection = event.currentTarget.checked)}
							aria-describedby={text.unticked.length > 0 ? `${uid}-unticked` : undefined}
							aria-invalid={text.unticked.length > 0 ? true : undefined}
						/>
						<span>{m.question_more_than_a_correction()}</span>
					</label>
					{#if text.unticked.length > 0}
						<p id="{uid}-unticked" class="text-sm text-destructive">{text.unticked.join(' ')}</p>
					{/if}
				{/if}
			</div>
		</fieldset>
		<p class="hidden print:block">
			<span class="font-medium">{m.question_text_saved_as()}:</span>
			{text.as === 'correction' ? m.question_correction() : m.question_new()}
		</p>
	{/if}
</div>
