<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { domainName } from '#lib/domain-patterns.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { useDraft } from '#lib/settings/draft.svelte.ts';
	import { addDomain, addedDomains } from '#lib/settings/domains.ts';
	import type { HeldTrackedBrand } from '../../../worker/settings/edits.ts';
	import BrandDomain from './brand-domain.svelte';

	/**
	 * A tracked brand's domains, in its card in the Tracked brands section, as
	 * the draft holds them: those held, in their order, and those added in the
	 * draft after them, each with the pattern that decides which links to it
	 * count as citations. A new one is added by its name, which must be a
	 * domain alone that the brand does not have.
	 */
	let {
		brand,
		brandName
	}: {
		brand: HeldTrackedBrand;
		/** The brand's name in the draft. */
		brandName: string;
	} = $props();

	const draft = useDraft();
	const id = $props.id();

	/** The domains that the draft adds to the brand, in the order added. */
	const added = $derived(addedDomains(draft, brand.id));

	/** The names of the brand's domains, as saving the draft would leave them. */
	const names = $derived(
		draft.after.trackedBrands.find((b) => b.id === brand.id)?.domains.map((d) => d.name) ?? []
	);

	/** The domain being typed, which Enter or Add adds. */
	let typed = $state('');
	let problem = $state<string>();
	let naming = $state<HTMLInputElement | null>(null);

	function add() {
		const name = typed.trim().toLowerCase();
		if (name === '') problem = m.problem_empty();
		else if (!domainName.test(name)) problem = m.problem_domain();
		else if (names.includes(name)) problem = m.problem_name_taken({ name });
		else {
			addDomain(draft, brand.id, name);
			typed = '';
			problem = undefined;
		}
	}

	const describedBy = $derived([`${id}-help`, problem && `${id}-error`].filter(Boolean).join(' '));
</script>

<div class="flex flex-col gap-3">
	<span id="{id}-label" class="text-sm leading-snug font-medium">{m.domains()}</span>
	{#if brand.domains.length + added.length > 0}
		<ul aria-labelledby="{id}-label" class="flex flex-col gap-3">
			{#each brand.domains as domain (domain.id)}
				<li><BrandDomain brand={brand.id} {brandName} {domain} /></li>
			{/each}
			{#each added as domain (domain.id)}
				<li>
					<BrandDomain brand={brand.id} {brandName} {domain} onremove={() => naming?.focus()} />
				</li>
			{/each}
		</ul>
	{:else}
		<p class="text-sm text-muted-foreground">{m.domains_none()}</p>
	{/if}

	<Field.Field class="print:hidden" data-invalid={problem ? true : undefined}>
		<Field.Label for="{id}-new">{m.new_domain()}</Field.Label>
		<div class="flex gap-2">
			<Input
				id="{id}-new"
				class="max-w-sm"
				autocomplete="off"
				spellcheck="false"
				bind:ref={naming}
				bind:value={
					() => typed,
					(value: string) => {
						typed = value;
						problem = undefined;
					}
				}
				onkeydown={(event: KeyboardEvent) => {
					if (event.key === 'Enter') {
						event.preventDefault();
						add();
					}
				}}
				aria-invalid={problem ? true : undefined}
				aria-describedby={describedBy}
			/>
			<Button variant="outline" aria-label={m.add_domain({ brand: brandName })} onclick={add}>
				{m.add()}
			</Button>
		</div>
		<Field.Description id="{id}-help">{m.new_domain_help()}</Field.Description>
		{#if problem}
			<Field.Error id="{id}-error">{problem}</Field.Error>
		{/if}
	</Field.Field>
</div>
