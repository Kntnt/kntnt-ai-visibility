<script lang="ts">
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
	const nameVariants = $derived(brand.nameVariants);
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
			changed={false}
			errors={[]}
			help={m.name_variants_help()}
			printed={formatList(nameVariants)}
		>
			{#snippet control({ id, describedBy, invalid })}
				<ul aria-label={m.name_variants()} class="flex flex-wrap gap-2">
					{#each nameVariants as variant, i (i)}
						<li class="flex items-center gap-1 rounded-full border py-0.5 pr-1 pl-3 text-sm">
							{variant}
						</li>
					{/each}
				</ul>
				<Input {id} autocomplete="off" aria-describedby={describedBy} aria-invalid={invalid} />
			{/snippet}
		</DraftField>

		<div class="md:col-span-2">
			<BrandDomains domains={brand.domains} />
		</div>
	</div>
</section>
