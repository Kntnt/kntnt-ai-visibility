<script module lang="ts">
	/**
	 * The key in the draft of a tracked brand: that of adding it, for one
	 * added, and the start of those of its fields and its removal.
	 */
	export const brandKey = (id: string) => `tracked-brand:${id}`;

	/** The key in the draft of making a competitor the own brand. */
	export const ownBrandKey = 'own-brand';
</script>

<script lang="ts">
	import X from '@lucide/svelte/icons/x';
	import { tick } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Tooltip from '#lib/components/ui/tooltip/index.js';
	import { formatList } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { useDraft, type DraftField as Field } from '#lib/settings/draft.svelte.ts';
	import type { Edit, HeldTrackedBrand } from '../../../worker/settings/edits.ts';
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
		added = false,
		onremove
	}: {
		brand: HeldTrackedBrand;
		own: boolean;
		/** Whether it is added in the draft. */
		added?: boolean;
		/** Called once a brand added in the draft is removed, and its card with it. */
		onremove?: () => void;
	} = $props();

	type Adding = Extract<Edit, { edit: 'add-tracked-brand' }>;
	type Fields = Pick<HeldTrackedBrand, 'name' | 'nameVariants'>;

	const draft = useDraft();
	const id = $props.id();
	const key = $derived(brandKey(brand.id));
	const removeKey = $derived(`${key}.remove`);
	const removed = $derived(draft.has(removeKey));

	/**
	 * A field of the brand: of a brand held, under `tracked-brand:<id>.<name>`
	 * in the draft; of one added, in the edit that adds it, so that it is
	 * never a change of its own.
	 */
	function fieldOf<K extends keyof Fields>(
		field: K,
		same?: (a: Fields[K], b: Fields[K]) => boolean
	): Field<Fields[K]> {
		const at = { item: 'tracked-brand', id: brand.id } as const;
		if (!added) {
			return draft.field<Fields[K]>(`${key}.${field}`, {
				held: () => brand[field],
				edit: (value) => ({ edit: 'tracked-brand', id: brand.id, set: { [field]: value } }),
				at,
				name: field,
				same
			});
		}
		return {
			get value() {
				return brand[field];
			},
			set value(value: Fields[K]) {
				const adding = draft.value<Adding>(key);
				if (adding) draft.set(key, { ...adding, [field]: value });
			},
			changed: false,
			get errors() {
				return draft.errorsAt(at, field);
			}
		};
	}

	const name = $derived(fieldOf('name'));
	/** The name variants as a set: their order means nothing. */
	const asSet = (list: string[]) => JSON.stringify(list.toSorted());
	const nameVariants = $derived(fieldOf('nameVariants', (a, b) => asSet(a) === asSet(b)));

	/** The name variant being typed, which Enter or Add adds. */
	let typed = $state('');
	let typing = $state<HTMLInputElement | null>(null);

	function addNameVariant() {
		const variant = typed.trim();
		if (variant === '') return;
		nameVariants.value = [...nameVariants.value, variant];
		typed = '';
	}

	/** Removes the name variant at a place, and moves the focus, which its button had, to the field. */
	function removeNameVariant(at: number) {
		nameVariants.value = nameVariants.value.filter((_, i) => i !== at);
		typing?.focus();
	}

	/** The brand that is the own brand unless the draft makes another so: the one held, or else the first added. */
	const ownUnlessMade = $derived(
		draft.held.trackedBrands.find((b) => b.own)?.id ??
			draft.edits.find((e) => e.edit === 'add-tracked-brand')?.id
	);

	let heading = $state<HTMLElement | null>(null);

	/**
	 * Makes the brand the own brand, and the own brand a competitor, and
	 * moves the focus, which its button had, to its heading.
	 */
	async function makeOwnBrand() {
		if (ownUnlessMade === brand.id) draft.unset(ownBrandKey);
		else draft.set(ownBrandKey, { edit: 'make-own-brand', id: brand.id });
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
		draft.unsetAll(key);
		if (draft.value<{ id: string }>(ownBrandKey)?.id === brand.id) draft.unset(ownBrandKey);
		if (added) {
			onremove?.();
			return;
		}
		draft.set(removeKey, { edit: 'remove-tracked-brand', id: brand.id });
		await tick();
		undoButton?.focus();
	}

	async function undo() {
		draft.unset(removeKey);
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
				<Button variant="outline" size="sm" onclick={makeOwnBrand}>{m.make_own_brand()}</Button>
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
				changed={nameVariants.changed}
				errors={nameVariants.errors}
				help={m.name_variants_help()}
				printed={formatList(nameVariants.value)}
			>
				{#snippet control({ id, describedBy, invalid })}
					{#if nameVariants.value.length > 0}
						<ul aria-label={m.name_variants()} class="flex flex-wrap gap-2">
							<!-- By place, since a name variant may be given twice, which the check then reports. -->
							{#each nameVariants.value as variant, i (i)}
								<li class="flex items-center gap-1 rounded-full border py-0.5 pr-1 pl-3 text-sm">
									{variant}
									<Button
										variant="ghost"
										size="icon-xs"
										class="rounded-full"
										aria-label={m.remove_name_variant({ nameVariant: variant })}
										onclick={() => removeNameVariant(i)}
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
							bind:value={typed}
							onkeydown={(event) => {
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
				<BrandDomains domains={brand.domains} />
			</div>
		</div>
	{/if}
</section>
