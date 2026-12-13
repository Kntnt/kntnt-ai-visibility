<script lang="ts">
	import MonitorIcon from '@lucide/svelte/icons/monitor';
	import MoonIcon from '@lucide/svelte/icons/moon';
	import SunIcon from '@lucide/svelte/icons/sun';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { chosenTheme, themes, type Theme } from '#lib/theme.ts';
	import { getThemeChoice } from './theme.svelte.ts';

	/**
	 * The theme button, whose icon shows the theme chosen: a sun for Light, a
	 * moon for Dark and a screen for Auto. Its menu chooses another, which
	 * this browser remembers.
	 */
	const choice = getThemeChoice();

	const icons = { light: SunIcon, dark: MoonIcon, auto: MonitorIcon };
	const names: Record<Theme, () => string> = {
		light: m.theme_light,
		dark: m.theme_dark,
		auto: m.theme_auto
	};
	const Icon = $derived(icons[choice.current]);
</script>

<DropdownMenu.Root>
	<DropdownMenu.Trigger>
		{#snippet child({ props })}
			<Button
				{...props}
				variant="outline"
				size="icon"
				class="rounded-full"
				aria-label={m.theme_button({ theme: names[choice.current]() })}
			>
				<Icon aria-hidden="true" />
			</Button>
		{/snippet}
	</DropdownMenu.Trigger>
	<DropdownMenu.Content align="end" class="w-64" aria-label={m.theme()}>
		<DropdownMenu.RadioGroup
			value={choice.current}
			onValueChange={(theme: string) => choice.choose(chosenTheme(theme))}
		>
			{#each themes as theme (theme)}
				{@const ItemIcon = icons[theme]}
				<DropdownMenu.RadioItem value={theme} closeOnSelect>
					<ItemIcon aria-hidden="true" />
					<span>
						{names[theme]()}
						{#if theme === 'auto'}
							<span class="text-secondary-foreground">{m.theme_auto_help()}</span>
						{/if}
					</span>
				</DropdownMenu.RadioItem>
			{/each}
		</DropdownMenu.RadioGroup>
		<DropdownMenu.Separator />
		<p class="px-2 py-1.5 text-xs text-muted-foreground">{m.theme_remembered()}</p>
	</DropdownMenu.Content>
</DropdownMenu.Root>
