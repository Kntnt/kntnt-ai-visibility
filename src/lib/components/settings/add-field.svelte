<script lang="ts">
	import type { ClassValue } from 'svelte/elements';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { problemInWords, type Problem } from '#lib/settings-errors.ts';

	/**
	 * A field that adds an item to the draft by its name, with Add: the name
	 * typed, without spaces at either end, unless it breaks a rule, which the
	 * field then shows until the name is typed again. A form, which does
	 * nothing on paper.
	 */
	let {
		id,
		label,
		help,
		check,
		onadd,
		input = $bindable(null),
		class: className
	}: {
		/** The input's id. */
		id: string;
		label: string;
		help?: string;
		/** The rule that a name breaks, if any. */
		check: (name: string) => Problem | undefined;
		/** Adds the item of the name. */
		onadd: (name: string) => void;
		/** The input, for the focus. */
		input?: HTMLInputElement | null;
		class?: ClassValue;
	} = $props();

	let name = $state('');
	let problem = $state<Problem>();
	const describedBy = $derived(
		[help && `${id}-help`, problem && `${id}-error`].filter(Boolean).join(' ') || undefined
	);

	function add(event: SubmitEvent) {
		event.preventDefault();
		const typed = name.trim();
		problem = check(typed);
		if (problem) return;
		onadd(typed);
		name = '';
	}
</script>

<form class={['flex flex-col gap-3 print:hidden', className]} novalidate onsubmit={add}>
	<Field.Field data-invalid={problem ? true : undefined}>
		<Field.Label for={id}>{label}</Field.Label>
		<div class="flex flex-wrap gap-2">
			<Input
				{id}
				class="min-w-0 flex-1 basis-48"
				autocomplete="off"
				bind:ref={input}
				bind:value={
					() => name,
					(typed: string) => {
						name = typed;
						problem = undefined;
					}
				}
				aria-invalid={problem ? true : undefined}
				aria-describedby={describedBy}
			/>
			<Button type="submit" variant="outline">{m.add()}</Button>
		</div>
		{#if help}
			<Field.Description id="{id}-help">{help}</Field.Description>
		{/if}
		{#if problem}
			<Field.Error id="{id}-error">{problemInWords(problem)}</Field.Error>
		{/if}
	</Field.Field>
</form>
