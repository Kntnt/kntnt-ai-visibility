<script lang="ts">
	import X from '@lucide/svelte/icons/x';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Tooltip from '#lib/components/ui/tooltip/index.js';
	import { formatList } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { useDraft } from '#lib/settings/draft.svelte.ts';
	import type { HeldTrackedBrand } from '../../../worker/settings/edits.ts';
	import BrandDomains from './brand-domains.svelte';
	import DraftField from './draft-field.svelte';

	/**
	 * A tracked brand in the Tracked brands section, as the draft holds it:
	 * its name, its name variants and its domains, with whether it is the own
	 * brand or a competitor.
	 */
	let { brand, own }: { brand: HeldTrackedBrand; own: boolean } = $props();

	const draft = useDraft();
	const id = $props.id();

	const name = $derived(
		draft.field<string>(`tracked-brand:${brand.id}.name`, {
			held: () => brand.name,
			edit: (value) => ({ edit: 'tracked-brand', id: brand.id, set: { name: value } }),
			at: { item: 'tracked-brand', id: brand.id },
			name: 'name'
		})
	);
	/** The name variants as a set: their order means nothing. */
	const asSet = (list: string[]) => JSON.stringify(list.toSorted());
	const nameVariants = $derived(
		draft.field<string[]>(`tracked-brand:${brand.id}.nameVariants`, {
			held: () => brand.nameVariants,
			edit: (value) => ({ edit: 'tracked-brand', id: brand.id, set: { nameVariants: value } }),
			at: { item: 'tracked-brand', id: brand.id },
			name: 'nameVariants',
			same: (a, b) => asSet(a) === asSet(b)
		})
	);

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
	const removeButton =
		'text-destructive hover:text-destructive aria-disabled:cursor-not-allowed aria-disabled:opacity-50';
</script>

<section aria-labelledby="{id}-name" class="flex flex-col gap-4 rounded-lg border p-4">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div class="flex flex-wrap items-center gap-2">
			<h3 id="{id}-name" class="font-medium">{name.value || m.tracked_brand_unnamed()}</h3>
			<span
				class={[
					'rounded-full border px-2 py-0.5 text-xs whitespace-nowrap',
					own ? 'font-medium' : 'text-secondary-foreground'
				]}
			>
				{own ? m.tracked_brand_own() : m.tracked_brand_competitor()}
			</span>
		</div>
		<div class="flex flex-wrap gap-2">
			{#if own}
				<!-- Disabled, yet reached by the keyboard, so that its tooltip says why. -->
				<Tooltip.Root>
					<Tooltip.Trigger>
						{#snippet child({ props })}
							<Button
								{...props}
								variant="outline"
								size="sm"
								class={removeButton}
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
				<Button variant="outline" size="sm">{m.make_own_brand()}</Button>
				<Button
					variant="outline"
					size="sm"
					class={removeButton}
					aria-label={m.remove_tracked_brand({ brand: name.value })}
				>
					{m.remove()}
				</Button>
			{/if}
		</div>
	</div>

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
</section>
