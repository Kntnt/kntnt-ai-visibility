<script lang="ts">
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import { toast } from 'svelte-sonner';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import type { FilterOptions, OverviewChoice } from '#lib/overview/address.ts';
	import { providerName } from '#lib/overview/filters.ts';
	import { showOverview } from '#lib/overview/show.ts';
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * The providers whose answers count, chosen in a menu with a checkbox per
	 * provider, beside the model it is set to now, and "Select all". Its
	 * button reads "Providers: All" or names those chosen. At least one stays
	 * chosen: unticking the last leaves it ticked, with a toast.
	 */
	let { choice, options }: { choice: OverviewChoice; options: FilterOptions } = $props();

	const all = $derived(options.providers.map((p) => p.provider));

	// The providers ticked, which show those chosen, but change as soon as one
	// is ticked or unticked, before the page has followed.
	let ticked = $derived(choice.providers.length === 0 ? all : choice.providers);

	/** Shows the Overview of the providers, in the order of the settings, all of them as none. */
	function choose(providers: string[]) {
		ticked = all.filter((p) => providers.includes(p));
		void showOverview({
			...choice,
			providers: ticked.length === all.length ? [] : ticked
		});
	}

	/** Ticks or unticks the provider, in place of the menu's own toggling, but never the last one ticked. */
	function toggle(provider: string, event: Event) {
		event.preventDefault();
		if (!ticked.includes(provider)) choose([...ticked, provider]);
		else if (ticked.length > 1) choose(ticked.filter((p) => p !== provider));
		else toast(m.last_provider_stays());
	}
</script>

<DropdownMenu.Root>
	<DropdownMenu.Trigger>
		{#snippet child({ props })}
			<Button {...props} id="overview-providers" variant="outline">
				{ticked.length === all.length
					? m.providers_all()
					: m.providers_chosen({
							providers: ticked.map((provider) => providerName(provider, options)).join(', ')
						})}
				<ChevronDownIcon aria-hidden="true" class="text-muted-foreground" />
			</Button>
		{/snippet}
	</DropdownMenu.Trigger>
	<DropdownMenu.Content class="w-max max-w-[calc(100vw-2rem)] min-w-56" aria-label={m.providers()}>
		{#each options.providers as { provider, name, model } (provider)}
			<DropdownMenu.CheckboxItem
				checked={ticked.includes(provider)}
				onSelect={(event: Event) => toggle(provider, event)}
			>
				<span class="flex flex-col">
					<span>{name}</span>
					<span class="font-mono text-xs text-muted-foreground">{model}</span>
				</span>
			</DropdownMenu.CheckboxItem>
		{/each}
		<DropdownMenu.Separator />
		<DropdownMenu.Item closeOnSelect={false} onSelect={() => choose(all)}>
			{m.select_all()}
		</DropdownMenu.Item>
		<p class="max-w-64 px-2 py-1.5 text-xs text-muted-foreground">{m.providers_models_now()}</p>
	</DropdownMenu.Content>
</DropdownMenu.Root>
