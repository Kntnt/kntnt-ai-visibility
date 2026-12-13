<script lang="ts">
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { isDay } from '#lib/days.ts';
	import { formatDateRange } from '#lib/format.ts';
	import {
		chosenDays,
		periodLimits,
		presetPeriod,
		presets,
		type OverviewChoice,
		type Preset,
		type Today
	} from '#lib/overview/address.ts';
	import { showOverview } from '#lib/overview/show.ts';
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * The period, by its first and last day, from the first day with a counted
	 * answer up to yesterday, and a menu of presets, each with its days. The
	 * menu's button names the preset the period is, or says it is custom.
	 */
	let { choice, today }: { choice: OverviewChoice; today: Today } = $props();

	const names: Record<Preset, () => string> = {
		'28': m.preset_28,
		'90': m.preset_90,
		tq: m.preset_tq,
		lq: m.preset_lq,
		ytd: m.preset_ytd,
		'12m': m.preset_12m
	};

	const id = $props.id();
	const limits = $derived(periodLimits(today));

	// The days in the fields, which show the period, but hold what the user
	// types until it is chosen.
	let first = $derived(choice.period.first);
	let last = $derived(choice.period.last);

	// Whether a day has been typed and not yet chosen. A browser changes the
	// value of a date field at every key typed, so a day typed is chosen only
	// by Enter or by leaving the field, while one picked in the browser's
	// calendar is chosen at once.
	let typing = false;

	/** Shows the days in the fields, once each is moved inside the days a period can hold and a reversed range is swapped. */
	function chooseDays() {
		typing = false;
		if (!isDay(first) || !isDay(last)) {
			[first, last] = [choice.period.first, choice.period.last];
			return;
		}
		if (first === choice.period.first && last === choice.period.last) return;
		const chosen = chosenDays({ first, last }, today);
		[first, last] = [chosen.period.first, chosen.period.last];
		void showOverview({ ...choice, ...chosen });
	}

	/** Keys that change a date field's day. */
	const changing = /^(\d|ArrowUp|ArrowDown|PageUp|PageDown|Backspace|Delete)$/;

	function onkeydown(event: KeyboardEvent) {
		if (event.key === 'Enter') chooseDays();
		else if (!event.altKey && changing.test(event.key)) typing = true;
	}

	function onchange() {
		if (!typing) chooseDays();
	}

	/** Shows the period of a preset. */
	function choosePreset(preset: string) {
		const chosen = presets.find((p) => p === preset);
		if (chosen)
			void showOverview({ ...choice, preset: chosen, period: presetPeriod(chosen, today) });
	}
</script>

<div role="group" aria-labelledby="{id}-period" class="flex flex-wrap items-center gap-2">
	<span id="{id}-period" class="text-sm text-muted-foreground">{m.period()}</span>
	<div class="flex items-center gap-2">
		<Input
			type="date"
			class="w-auto"
			aria-label={m.first_day()}
			min={limits.first}
			max={limits.last}
			bind:value={first}
			{onkeydown}
			{onchange}
			onblur={chooseDays}
		/>
		<span aria-hidden="true" class="text-secondary-foreground">–</span>
		<Input
			type="date"
			class="w-auto"
			aria-label={m.last_day()}
			min={limits.first}
			max={limits.last}
			bind:value={last}
			{onkeydown}
			{onchange}
			onblur={chooseDays}
		/>
	</div>
	<DropdownMenu.Root>
		<DropdownMenu.Trigger>
			{#snippet child({ props })}
				<Button {...props} variant="outline">
					{choice.preset === null ? m.preset_custom() : names[choice.preset]()}
					<ChevronDownIcon aria-hidden="true" class="text-muted-foreground" />
				</Button>
			{/snippet}
		</DropdownMenu.Trigger>
		<DropdownMenu.Content class="w-max max-w-[calc(100vw-2rem)]" aria-label={m.period_presets()}>
			<DropdownMenu.RadioGroup value={choice.preset ?? ''} onValueChange={choosePreset}>
				{#each presets as preset (preset)}
					{@const days = presetPeriod(preset, today)}
					<DropdownMenu.RadioItem value={preset} closeOnSelect>
						<span>{names[preset]()}</span>
						<span class="ml-auto pl-6 text-secondary-foreground tabular-nums">
							{formatDateRange(days.first, days.last)}
						</span>
					</DropdownMenu.RadioItem>
				{/each}
			</DropdownMenu.RadioGroup>
			<DropdownMenu.Separator />
			<p class="max-w-72 px-2 py-1.5 text-xs text-muted-foreground">{m.period_presets_help()}</p>
		</DropdownMenu.Content>
	</DropdownMenu.Root>
</div>
