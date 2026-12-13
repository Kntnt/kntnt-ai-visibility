<script lang="ts">
	import type { FullAutoFill } from 'svelte/elements';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';

	/** A field of a form: its label, its input, and its help and error, which the input is described by. */
	let {
		id,
		name,
		label,
		type = 'text',
		autocomplete,
		value = '',
		help,
		error
	}: {
		id: string;
		name: string;
		label: string;
		type?: 'text' | 'email' | 'password';
		autocomplete: FullAutoFill;
		value?: string;
		help?: string;
		error?: string;
	} = $props();

	const describedBy = $derived(
		[help && `${id}-help`, error && `${id}-error`].filter(Boolean).join(' ') || undefined
	);
</script>

<Field.Field data-invalid={error ? true : undefined}>
	<Field.Label for={id}>{label}</Field.Label>
	<Input
		{id}
		{name}
		{type}
		{autocomplete}
		{value}
		required
		aria-invalid={error ? true : undefined}
		aria-describedby={describedBy}
	/>
	{#if help}
		<Field.Description id="{id}-help">{help}</Field.Description>
	{/if}
	{#if error}
		<Field.Error id="{id}-error">{error}</Field.Error>
	{/if}
</Field.Field>
