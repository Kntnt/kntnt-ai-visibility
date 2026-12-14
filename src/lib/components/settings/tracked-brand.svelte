<script lang="ts">
	import X from '@lucide/svelte/icons/x';
	import { tick } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Tooltip from '#lib/components/ui/tooltip/index.js';
	import { formatList } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { useDraft } from '#lib/settings/draft.svelte.ts';
	import { problemInWords } from '#lib/settings-errors.ts';
	import {
		addNameVariant as addToDraft,
		isAdded,
		isRemoved,
		keepTrackedBrand,
		makeOwnBrand,
		nameField,
		nameVariantsChanged,
		nameVariantsOf,
		removeNameVariant as removeFromDraft,
		removeTrackedBrand
	} from '#lib/settings/tracked-brands.ts';
	import type { HeldTrackedBrand } from '#lib/settings/edits.ts';
	import BrandDomains from './brand-domains.svelte';
	import DraftField from './draft-field.svelte';

	/**
	 * A tracked brand in the Tracked brands section, as the draft holds it:
	 * its name, its name variants and its domains, with whether it is the own
	 * brand or a competitor. A competitor can be made the own brand, which
	 * makes the own brand a competitor, and removed, which shows until the
	 * draft is saved and can be undone; the own brand can't be removed. The
	 * fields of a brand added in the draft are part of adding it.
	 */
	let {
		brand,
		own,
		onremove
	}: {
		brand: HeldTrackedBrand;
		own: boolean;
		/** Called once a brand added in the draft is removed, and its card with it. */
		onremove?: () => void;
	} = $props();

	const draft = useDraft();
	const id = $props.id();
	const added = $derived(isAdded(draft, brand.id));
	const removed = $derived(isRemoved(draft, brand.id));

	const name = $derived(nameField(draft, brand));
	const nameVariants = $derived(nameVariantsOf(draft, brand));

	/** The name variant being typed, which Enter or Add adds. */
	let typed = $state('');
	let typing = $state<HTMLInputElement | null>(null);
	/** A name variant typed that the brand has already, which is not added again. */
	let given = $state<string | null>(null);
	const nameVariantErrors = $derived([
		...draft.errorsAt({ item: 'tracked-brand', id: brand.id }, 'nameVariants'),
		...(given === null
			? []
			: [problemInWords({ problem: 'name-variant-twice', nameVariant: given })])
	]);

	function addNameVariant() {
		const variant = typed.trim();
		if (variant === '') return;
		if (nameVariants.includes(variant)) {
			given = variant;
			return;
		}
		addToDraft(draft, brand, variant);
		typed = '';
	}

	/** Removes a name variant, and moves the focus, which its button had, to the field. */
	function removeNameVariant(variant: string) {
		removeFromDraft(draft, brand, variant);
		typing?.focus();
	}

	let heading = $state<HTMLElement | null>(null);

	/** Makes the brand the own brand, and moves the focus, which its button had, to its heading. */
	async function makeOwn() {
		makeOwnBrand(draft, brand.id);
		await tick();
		heading?.focus();
	}

	let removeButton = $state<HTMLElement | null>(null);
	let undoButton = $state<HTMLElement | null>(null);

	/**
	 * Removes the brand, with what the draft changed of it: one added leaves
	 * the draft, and one held is removed as the draft is saved, which its
	 * card says, with Undo, which then has the focus.
	 */
	async function remove() {
		const leaves = added;
		removeTrackedBrand(draft, brand.id);
		if (leaves) {
			onremove?.();
			return;
		}
		await tick();
		undoButton?.focus();
	}

	async function undo() {
		keepTrackedBrand(draft, brand.id);
		await tick();
		removeButton?.focus();
	}

	const removeClass =
		'text-destructive hover:text-destructive aria-disabled:cursor-not-allowed aria-disabled:opacity-50';
	const mark = 'rounded-full border px-2 py-0.5 text-xs whitespace-nowrap';
</script>

<section aria-labelledby="{id}-name" class="flex flex-col gap-4 rounded-lg border p-4">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div class="flex flex-wrap items-center gap-2">
			<h3 id="{id}-name" bind:this={heading} tabindex="-1" class="font-medium outline-none">
				{name.value || m.tracked_brand_unnamed()}
			</h3>
			{#if removed}
				<span class={[mark, 'font-medium']}>{m.tracked_brand_removed()}</span>
			{:else}
				<span class={[mark, own ? 'font-medium' : 'text-secondary-foreground']}>
					{own ? m.tracked_brand_own() : m.tracked_brand_competitor()}
				</span>
				{#if added}
					<span class={[mark, 'font-medium']}>{m.tracked_brand_new()}</span>
				{/if}
			{/if}
		</div>
		<div class="flex flex-wrap gap-2">
			{#if removed}
				<Button
					bind:ref={undoButton}
					variant="outline"
					size="sm"
					aria-label={m.undo_remove_tracked_brand({ brand: name.value })}
					onclick={undo}
				>
					{m.undo_remove()}
				</Button>
			{:else if own}
				<!-- Disabled, yet reached by the keyboard, so that its tooltip says why. -->
				<Tooltip.Root>
					<Tooltip.Trigger>
						{#snippet child({ props })}
							<Button
								{...props}
								variant="outline"
								size="sm"
								class={removeClass}
								aria-label={m.remove_tracked_brand({ brand: name.value })}
								aria-disabled="true"
								aria-describedby="{id}-own"
							>
								{m.remove()}
							</Button>
						{/snippet}
					</Tooltip.Trigger>
					<Tooltip.Content>{m.problem_own_brand_removed()}</Tooltip.Content>
				</Tooltip.Root>
				<span id="{id}-own" class="sr-only">{m.problem_own_brand_removed()}</span>
			{:else}
				<Button variant="outline" size="sm" onclick={makeOwn}>{m.make_own_brand()}</Button>
				<Button
					bind:ref={removeButton}
					variant="outline"
					size="sm"
					class={removeClass}
					aria-label={m.remove_tracked_brand({ brand: name.value })}
					onclick={remove}
				>
					{m.remove()}
				</Button>
			{/if}
		</div>
	</div>

	{#if !removed}
		<div class="grid gap-6 md:grid-cols-2">
			<DraftField label={m.name()} changed={name.changed} errors={name.errors} printed={name.value}>
				{#snippet control({ id, describedBy, invalid })}
					<Input
						{id}
						autocomplete="off"
						bind:value={() => name.value, (value: string) => (name.value = value)}
						aria-describedby={describedBy}
						aria-invalid={invalid}
					/>
				{/snippet}
			</DraftField>

			<DraftField
				label={m.name_variants()}
				changed={!added && nameVariantsChanged(draft, brand)}
				errors={nameVariantErrors}
				help={m.name_variants_help()}
				printed={formatList(nameVariants)}
			>
				{#snippet control({ id, describedBy, invalid })}
					{#if nameVariants.length > 0}
						<ul aria-label={m.name_variants()} class="flex flex-wrap gap-2">
							{#each nameVariants as variant (variant)}
								<li class="flex items-center gap-1 rounded-full border py-0.5 pr-1 pl-3 text-sm">
									{variant}
									<Button
										variant="ghost"
										size="icon-xs"
										class="rounded-full"
										aria-label={m.remove_name_variant({ nameVariant: variant })}
										onclick={() => removeNameVariant(variant)}
									>
										<X aria-hidden="true" />
									</Button>
								</li>
							{/each}
						</ul>
					{/if}
					<div class="flex gap-2">
						<Input
							{id}
							autocomplete="off"
							bind:ref={typing}
							bind:value={
								() => typed,
								(value: string) => {
									typed = value;
									given = null;
								}
							}
							onkeydown={(event: KeyboardEvent) => {
								if (event.key === 'Enter') {
									event.preventDefault();
									addNameVariant();
								}
							}}
							aria-describedby={describedBy}
							aria-invalid={invalid}
						/>
						<Button
							variant="outline"
							aria-label={m.add_name_variant({ brand: name.value })}
							onclick={addNameVariant}
						>
							{m.add()}
						</Button>
					</div>
				{/snippet}
			</DraftField>

			<div class="md:col-span-2">
				<BrandDomains {brand} brandName={name.value || m.tracked_brand_unnamed()} />
			</div>
		</div>
	{/if}
</section>
