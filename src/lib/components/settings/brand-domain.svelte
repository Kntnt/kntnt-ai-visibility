<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import X from '@lucide/svelte/icons/x';
	import { tick } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import { choiceFor, patternFor, testWebAddress, type SimpleMode } from '#lib/domain-patterns.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { useDraft } from '#lib/settings/draft.svelte.ts';
	import {
		domainPattern,
		isAdded,
		isRemoved,
		keepDomain,
		removeDomain
	} from '#lib/settings/domains.ts';
	import type { HeldDomain } from '../../../worker/settings/edits.ts';
	import DraftField from './draft-field.svelte';

	/**
	 * A domain of a tracked brand, as the draft holds it, with its pattern: in
	 * the simple mode, as which links count, the whole domain and its
	 * subdomains, the domain only, with or without www, or only under a path,
	 * or as Custom pattern for a pattern that is none of these; or, under
	 * Advanced, as the regular expression. In both, a box tests a web address
	 * against the pattern by the analysis's own matching. A domain held,
	 * removed, shows until the draft is saved, and can be kept.
	 */
	let {
		brand,
		brandName,
		domain,
		onremove
	}: {
		/** The id of its tracked brand. */
		brand: string;
		/** The name of its tracked brand in the draft. */
		brandName: string;
		domain: HeldDomain;
		/** Called once a domain added in the draft is removed, and its row with it. */
		onremove?: () => void;
	} = $props();

	const draft = useDraft();
	const id = $props.id();
	const added = $derived(isAdded(draft, brand, domain.id));
	const removed = $derived(isRemoved(draft, brand, domain.id));
	const pattern = $derived(domainPattern(draft, brand, domain));
	const nameErrors = $derived(draft.errorsAt({ item: 'domain', id: domain.id }, 'name'));

	/** The pattern as the simple mode shows it. */
	const shown = $derived(choiceFor(domain.name, pattern.value));
	/** Whether the pattern held is a custom one, which choosing Custom pattern brings back. */
	const heldCustom = $derived(choiceFor(domain.name, domain.pattern).choice === 'custom');

	const choices = $derived(
		[
			{ choice: 'subdomains', label: m.domain_subdomains() },
			{ choice: 'domain-only', label: m.domain_only() },
			{ choice: 'path', label: m.domain_path() },
			{ choice: 'custom', label: m.domain_custom() }
		].filter(({ choice }) => choice !== 'custom' || shown.choice === 'custom' || heldCustom)
	);

	/** Makes the pattern the choice's, or, for Custom pattern, the pattern held. */
	function choose(choice: SimpleMode['choice']) {
		if (choice === shown.choice) return;
		if (choice === 'custom') pattern.value = domain.pattern;
		else if (choice === 'path') pattern.value = patternFor(domain.name, { choice, path: '' });
		else pattern.value = patternFor(domain.name, { choice });
	}

	/** Whether the pattern is shown and edited as the regular expression. */
	let advanced = $state(false);

	/** The web address typed in the test box. */
	let address = $state('');
	const tested = $derived(testWebAddress(address, pattern.value));

	let removeButton = $state<HTMLElement | null>(null);
	let undoButton = $state<HTMLElement | null>(null);

	/**
	 * Removes the domain: one added leaves the draft, and one held is removed
	 * as the draft is saved, which its row says, with Undo, which then has the focus.
	 */
	async function remove() {
		const leaves = added;
		removeDomain(draft, brand, domain.id);
		if (leaves) {
			onremove?.();
			return;
		}
		await tick();
		undoButton?.focus();
	}

	async function undo() {
		keepDomain(draft, brand, domain.id);
		await tick();
		removeButton?.focus();
	}

	const mark = 'rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap';
</script>

<div role="group" aria-labelledby="{id}-name" class="flex flex-col gap-4 rounded-md border p-3">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<div class="flex min-w-0 flex-wrap items-center gap-2">
			<span id="{id}-name" class="font-medium break-all">{domain.name}</span>
			{#if removed}
				<span class={mark}>{m.domain_removed()}</span>
			{:else if added}
				<span class={mark}>{m.domain_new()}</span>
			{/if}
		</div>
		<div class="print:hidden">
			{#if removed}
				<Button
					bind:ref={undoButton}
					variant="outline"
					size="sm"
					aria-label={m.undo_remove_domain({ domain: domain.name })}
					onclick={undo}
				>
					{m.undo_remove()}
				</Button>
			{:else}
				<Button
					bind:ref={removeButton}
					variant="outline"
					size="sm"
					class="text-destructive hover:text-destructive"
					aria-label={m.remove_domain({ domain: domain.name })}
					onclick={remove}
				>
					{m.remove()}
				</Button>
			{/if}
		</div>
	</div>
	{#if nameErrors.length > 0}
		<div class="text-sm text-destructive">
			{#each nameErrors as error (error)}
				<p>{error}</p>
			{/each}
		</div>
	{/if}

	{#if !removed}
		<div class="grid gap-4 md:grid-cols-2">
			<div class="flex flex-col gap-4">
				{#if advanced}
					<DraftField
						label={m.pattern()}
						changed={pattern.changed}
						errors={pattern.errors}
						help={m.pattern_help()}
						printed={pattern.value}
					>
						{#snippet control({ id, describedBy, invalid })}
							<Input
								{id}
								class="font-mono"
								autocomplete="off"
								spellcheck="false"
								bind:value={() => pattern.value, (value: string) => (pattern.value = value)}
								aria-describedby={describedBy}
								aria-invalid={invalid}
							/>
						{/snippet}
					</DraftField>
				{:else}
					<DraftField
						label={m.domain_links()}
						changed={pattern.changed}
						errors={pattern.errors}
						help={shown.choice === 'custom' ? m.domain_custom_help() : undefined}
						printed={choices.find((c) => c.choice === shown.choice)?.label ?? ''}
					>
						{#snippet control({ id, describedBy, invalid })}
							<NativeSelect.Root
								{id}
								class="w-full"
								bind:value={() => shown.choice, choose}
								aria-describedby={describedBy}
								aria-invalid={invalid}
							>
								{#each choices as { choice, label } (choice)}
									<NativeSelect.Option value={choice}>{label}</NativeSelect.Option>
								{/each}
							</NativeSelect.Root>
						{/snippet}
					</DraftField>
					{#if shown.choice === 'path'}
						{@const path = shown.path}
						<DraftField
							label={m.path()}
							changed={false}
							errors={[]}
							help={m.path_help()}
							printed={path}
						>
							{#snippet control({ id, describedBy, invalid })}
								<Input
									{id}
									autocomplete="off"
									spellcheck="false"
									bind:value={
										() => path,
										(value: string) =>
											(pattern.value = patternFor(domain.name, { choice: 'path', path: value }))
									}
									aria-describedby={describedBy}
									aria-invalid={invalid}
								/>
							{/snippet}
						</DraftField>
					{/if}
				{/if}
				<div class="flex items-center gap-2 print:hidden">
					<Switch id="{id}-advanced" bind:checked={advanced} />
					<Label for="{id}-advanced">{m.advanced()}</Label>
				</div>
			</div>

			<Field.Field class="print:hidden">
				<Field.Label for="{id}-test">{m.test_web_address()}</Field.Label>
				<Input
					id="{id}-test"
					inputmode="url"
					autocomplete="off"
					spellcheck="false"
					bind:value={address}
					aria-describedby="{id}-verdict"
				/>
				<p
					id="{id}-verdict"
					aria-live="polite"
					class="flex items-start gap-1.5 text-sm wrap-anywhere"
				>
					{#if tested}
						{#if tested.counts}
							<Check class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
							{m.test_web_address_counts({ address: tested.address, brand: brandName })}
						{:else}
							<X class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
							{m.test_web_address_does_not_count({ address: tested.address, brand: brandName })}
						{/if}
					{:else if address.trim() !== ''}
						{m.test_web_address_no_pattern()}
					{/if}
				</p>
			</Field.Field>
		</div>
	{/if}
</div>
