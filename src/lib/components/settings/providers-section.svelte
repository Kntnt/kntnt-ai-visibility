<script lang="ts">
	import PlusIcon from '@lucide/svelte/icons/plus';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { useDraft } from '#lib/settings/draft.svelte.ts';
	import type { Declaration } from '../../../worker/providers.ts';
	import type { ProviderStatus } from '../../../worker/settings/provider-status.ts';
	import ProviderCard from './provider-card.svelte';
	import Section from './section.svelte';

	/**
	 * The Providers section of Settings: a card for each provider added, in
	 * the order of the settings, and Add provider, which offers the providers
	 * the tool can ask that are not added yet. A provider is never removed, only
	 * switched off.
	 */
	let {
		names,
		declared,
		status
	}: {
		/** The name the interface gives each provider the tool can ask, by the settings' name for it. */
		names: Record<string, string>;
		/** What each provider's adapter declares, by the settings' name for it. */
		declared: Record<string, Declaration>;
		/** What each provider added says beside its settings. */
		status: Record<string, ProviderStatus>;
	} = $props();

	const draft = useDraft();

	/** The providers added, those the draft adds among them, which the tool can ask. */
	const added = $derived(
		draft.after.providers.map((p) => p.provider).filter((provider) => provider in declared)
	);
	const addable = $derived(Object.keys(declared).filter((provider) => !added.includes(provider)));

	/** Adds the provider to the draft, with the settings its adapter gives a new card. */
	function add(provider: string) {
		draft.set(`provider:${provider}`, {
			edit: 'add-provider',
			provider,
			values: { ...declared[provider].defaults }
		});
	}
</script>

<Section title={m.providers()} intro={m.providers_intro()}>
	{#each added as provider (provider)}
		<ProviderCard
			{provider}
			name={names[provider] ?? provider}
			declared={declared[provider]}
			status={status[provider]}
		/>
	{/each}
	{#if addable.length > 0}
		<DropdownMenu.Root>
			<DropdownMenu.Trigger>
				{#snippet child({ props })}
					<Button {...props} variant="outline" class="w-fit print:hidden">
						<PlusIcon aria-hidden="true" />
						{m.add_provider()}
					</Button>
				{/snippet}
			</DropdownMenu.Trigger>
			<DropdownMenu.Content align="start" aria-label={m.add_provider()}>
				{#each addable as provider (provider)}
					<DropdownMenu.Item onSelect={() => add(provider)}>
						{names[provider] ?? provider}
					</DropdownMenu.Item>
				{/each}
			</DropdownMenu.Content>
		</DropdownMenu.Root>
	{/if}
</Section>
