<script lang="ts">
	import { untrack } from 'svelte';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import { formatDate, formatList } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { useDraft } from '#lib/settings/draft.svelte.ts';
	import type { OrganisationValues } from '#lib/settings/edits.ts';
	import { endingsChanged, endingsOf, setEndings } from '#lib/settings/endings.ts';
	import DraftField from './draft-field.svelte';
	import Section from './section.svelte';

	/**
	 * The Organisation section of Settings: the organisation's name, its time
	 * zone, the endings and the measurement start, which the draft changes,
	 * and its slug, which nothing changes.
	 */
	const draft = useDraft();
	const organisation = $derived(draft.held.organisation);

	/**
	 * A field of the organisation, under `organisation.<name>` in the draft.
	 * The endings are added and removed one by one instead.
	 */
	function field<K extends Exclude<keyof OrganisationValues, 'endings'>>(name: K) {
		return draft.field<OrganisationValues[K]>(`organisation.${name}`, {
			held: () => organisation[name],
			edit: (value) => ({ edit: 'organisation', set: { [name]: value } }),
			at: { item: 'organisation' },
			name
		});
	}

	const name = field('name');
	const timeZone = field('timeZone');
	const measurementStart = field('measurementStart');
	const endings = $derived(endingsOf(draft));
	/** The endings as a set: their order means nothing. */
	const asSet = (list: string[]) => list.toSorted().join();

	/** The time zones to choose from, with the one held, should the list lack it. */
	const timeZones = $derived.by(() => {
		const known = Intl.supportedValuesOf('timeZone');
		return known.includes(timeZone.value) ? known : [timeZone.value, ...known];
	});

	/**
	 * The endings as typed, each separated from the next by a comma or a
	 * space, which follow the draft when it changes them otherwise, as when it
	 * is thrown away.
	 */
	let endingsTyped = $state(endingsOf(draft).join(', '));
	const typedEndings = (text: string) => text.split(/[\s,]+/).filter((e) => e !== '');
	$effect(() => {
		const value = endings;
		if (asSet(untrack(() => typedEndings(endingsTyped))) !== asSet(value)) {
			endingsTyped = value.join(', ');
		}
	});
</script>

<Section title={m.organisation()} intro={m.organisation_intro()}>
	<div class="grid gap-6 md:grid-cols-2">
		<DraftField label={m.name()} changed={name.changed} errors={name.errors} printed={name.value}>
			{#snippet control({ id, describedBy, invalid })}
				<Input
					{id}
					autocomplete="organization"
					bind:value={() => name.value, (value: string) => (name.value = value)}
					aria-describedby={describedBy}
					aria-invalid={invalid}
				/>
			{/snippet}
		</DraftField>

		<div class="flex flex-col gap-2">
			<span class="text-sm leading-snug font-medium">{m.slug()}</span>
			<code class="w-fit rounded bg-muted px-1.5 py-0.5 text-sm">{organisation.slug}</code>
			<p class="text-sm text-muted-foreground">{m.slug_help()}</p>
		</div>

		<DraftField
			label={m.time_zone()}
			changed={timeZone.changed}
			errors={timeZone.errors}
			help={m.time_zone_help()}
			printed={timeZone.value}
		>
			{#snippet control({ id, describedBy, invalid })}
				<NativeSelect.Root
					{id}
					class="w-full"
					bind:value={() => timeZone.value, (value: string) => (timeZone.value = value)}
					aria-describedby={describedBy}
					aria-invalid={invalid}
				>
					{#each timeZones as zone (zone)}
						<NativeSelect.Option value={zone}>{zone}</NativeSelect.Option>
					{/each}
				</NativeSelect.Root>
			{/snippet}
		</DraftField>

		<DraftField
			label={m.endings()}
			changed={endingsChanged(draft)}
			errors={draft.errorsAt({ item: 'organisation' }, 'endings')}
			help={m.endings_help()}
			printed={endings.length > 0 ? formatList(endings) : m.endings_none()}
		>
			{#snippet control({ id, describedBy, invalid })}
				<Input
					{id}
					autocomplete="off"
					bind:value={
						() => endingsTyped,
						(typed) => {
							endingsTyped = typed;
							setEndings(draft, typedEndings(typed));
						}
					}
					aria-describedby={describedBy}
					aria-invalid={invalid}
				/>
			{/snippet}
		</DraftField>

		<DraftField
			label={m.measurement_start()}
			changed={measurementStart.changed}
			errors={measurementStart.errors}
			help={m.measurement_start_help()}
			printed={measurementStart.value
				? formatDate(measurementStart.value)
				: m.measurement_start_none()}
		>
			{#snippet control({ id, describedBy, invalid })}
				<Input
					{id}
					type="date"
					class="w-fit"
					bind:value={
						() => measurementStart.value ?? '',
						(value: string) => (measurementStart.value = value || null)
					}
					aria-describedby={describedBy}
					aria-invalid={invalid}
				/>
			{/snippet}
		</DraftField>
	</div>
</Section>
