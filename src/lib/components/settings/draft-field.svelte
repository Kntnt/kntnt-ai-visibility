<script lang="ts">
	import type { Snippet } from 'svelte';
	import * as Field from '#lib/components/ui/field/index.js';
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * A field of a section of Settings, as the draft holds it: its label,
	 * marked Changed while the draft holds a change of it, its control, its
	 * help, and the rules it breaks, which the control is described by. On
	 * paper, where a form's fields leave themselves out, it is its label and
	 * the value it shows.
	 */
	let {
		label,
		changed,
		errors,
		help,
		printed,
		control
	}: {
		label: string;
		changed: boolean;
		errors: string[];
		help?: string;
		/** What it shows, as text, for paper. */
		printed: string;
		/** The control, with the id its label names, and the ids of what describes it. */
		control: Snippet<[{ id: string; describedBy: string | undefined; invalid: true | undefined }]>;
	} = $props();

	const id = $props.id();
	const invalid = $derived(errors.length > 0 ? true : undefined);
	const describedBy = $derived(
		[changed && `${id}-changed`, help && `${id}-help`, invalid && `${id}-error`]
			.filter(Boolean)
			.join(' ') || undefined
	);
</script>

<div>
	<Field.Field data-invalid={invalid}>
		<div class="flex flex-wrap items-center gap-2">
			<Field.Label for={id}>{label}</Field.Label>
			{#if changed}
				<span
					id="{id}-changed"
					class="rounded-full bg-own-row px-2 text-xs font-medium whitespace-nowrap text-up"
				>
					{m.draft_changed()}
				</span>
			{/if}
		</div>
		{@render control({ id, describedBy, invalid })}
		{#if help}
			<Field.Description id="{id}-help">{help}</Field.Description>
		{/if}
		{#if invalid}
			<Field.Error id="{id}-error">
				{#each errors as error (error)}
					<p>{error}</p>
				{/each}
			</Field.Error>
		{/if}
	</Field.Field>
	<p class="hidden print:block">
		<span class="font-medium">{label}:</span>
		{printed}
		{#if changed}({m.draft_changed()}){/if}
	</p>
</div>
