<script lang="ts">
	import { Input } from '#lib/components/ui/input/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import { formatCountry, formatDateTime, formatNumber } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { useDraft } from '#lib/settings/draft.svelte.ts';
	import type { KeyStatus } from '../../../worker/keys.ts';
	import type { Declaration } from '../../../worker/providers.ts';
	import { lastFour } from '#lib/api-keys.ts';
	import { countryCodes } from '#lib/countries.ts';
	import type { ProviderValues } from '#lib/settings/edits.ts';
	import type { ProviderStatus } from '../../../worker/settings/provider-status.ts';
	import DraftField from './draft-field.svelte';

	/**
	 * A provider's card in Settings, built from what its adapter declares, and
	 * from nothing particular to one provider: whether it is switched on, the
	 * model, the effort from the provider's own, the country, where the
	 * provider takes one, web search and the longest answer, which the draft
	 * changes. It says when a test call last tested the provider, and which
	 * model the provider last reported. A provider switched off is shown dimmed.
	 *
	 * Its API key can be entered, where no key comes from `.env` and a key
	 * secret is set; the key is never shown, only its last four characters and
	 * when it was saved. A stored key that can't be read is asked for again.
	 */
	let {
		provider,
		name,
		declared,
		status,
		key,
		keySecret
	}: {
		/** The settings' name for the provider, such as `claude`. */
		provider: string;
		/** The name the interface gives it, such as Claude. */
		name: string;
		declared: Declaration;
		/** What it says beside its settings, or nothing for a provider new in the draft. */
		status: ProviderStatus | undefined;
		/** Where its API key comes from. */
		key: KeyStatus;
		/** Whether a key secret is set, without which no key can be entered. */
		keySecret: boolean;
	} = $props();

	const draft = useDraft();
	const id = $props.id();

	/** Its settings as held, or as a new card has them, for a provider the draft adds. */
	const held = $derived(draft.held.providers.find((p) => p.provider === provider));
	const values = $derived<ProviderValues>(held ?? declared.defaults);

	/** A field of the provider, under `provider:<provider>.<name>` in the draft. */
	function field<K extends keyof ProviderValues>(name: K) {
		return draft.field<ProviderValues[K]>(`provider:${provider}.${name}`, {
			held: () => values[name],
			edit: (value) => ({ edit: 'provider', provider, set: { [name]: value } }),
			at: { item: 'provider', provider },
			name
		});
	}

	const switchedOn = field('switchedOn');
	const model = field('model');
	const effort = field('effort');
	const country = field('country');
	const webSearch = field('webSearch');
	const longestAnswer = field('longestAnswer');

	/** The API key entered, under `provider:<provider>.apiKey` in the draft, where none is held. */
	function keyField() {
		return draft.field<string>(`provider:${provider}.apiKey`, {
			held: () => '',
			edit: (entered) => ({ edit: 'api-key', provider, key: entered }),
			at: { item: 'provider', provider },
			name: 'apiKey'
		});
	}

	const apiKey = keyField();

	/** When the stored key was saved, in the organisation's time zone. */
	const savedAt = $derived(
		key.from === 'settings'
			? formatDateTime(key.savedAt, draft.held.organisation.timeZone)
			: undefined
	);

	/** What the key's field says of the key held, or of how to set the key secret. */
	const keyHelp = $derived.by(() => {
		if (key.from === 'env') return m.provider_key_from_env();
		if (!keySecret) return m.provider_key_no_secret();
		if (key.from === 'none') return m.provider_key_none();
		if (key.readable) return m.provider_key_saved({ lastFour: key.lastFour, time: savedAt! });
		return undefined;
	});

	/** A stored key that can't be read, which is asked for again, beside the rules the key entered breaks. */
	const keyErrors = $derived.by(() => {
		if (key.from !== 'settings' || key.readable || apiKey.changed) return apiKey.errors;
		const unreadable = keySecret
			? m.provider_key_unreadable({ lastFour: key.lastFour, time: savedAt! })
			: m.provider_key_unreadable_no_secret({ lastFour: key.lastFour, time: savedAt! });
		return [unreadable, ...apiKey.errors];
	});

	/** The key on paper: never the key, only where it comes from and its last four characters. */
	const keyPrinted = $derived.by(() => {
		if (apiKey.changed) return m.provider_key_printed_saved({ lastFour: lastFour(apiKey.value) });
		if (key.from === 'env') return m.provider_key_printed_env();
		if (key.from === 'none') return m.provider_key_printed_none();
		return key.readable
			? m.provider_key_printed_saved({ lastFour: key.lastFour })
			: m.provider_key_printed_unreadable({ lastFour: key.lastFour });
	});

	/** The provider's efforts, with the one held, should they lack it. */
	const efforts = $derived(
		declared.efforts.includes(effort.value) ? declared.efforts : [effort.value, ...declared.efforts]
	);

	/** The countries, by their names in the reader's language. */
	const countries = $derived(
		countryCodes
			.map((code) => ({ code, name: formatCountry(code) }))
			.toSorted((a, b) => a.name.localeCompare(b.name))
	);

	const { least, most } = $derived(declared.longestAnswer);

	/** The rules its settings break, as the provider's own adapter words them, at no one field. */
	const problems = $derived(draft.errorsAt({ item: 'provider', provider }));

	const onOff = (on: boolean) => (on ? m.provider_on() : m.provider_off());
</script>

<div
	role="group"
	aria-labelledby="{id}-name"
	class={[
		'flex flex-col gap-4 rounded-lg border p-4',
		// Dimmed, on a surface light enough for muted text's contrast of 4.5:1.
		!switchedOn.value && 'border-dashed bg-muted/50'
	]}
>
	<div class="flex flex-col gap-1">
		<div class="flex flex-wrap items-center gap-2">
			<h3 id="{id}-name" class="font-medium">{name}</h3>
			{#if !held}
				<span class="rounded-full bg-own-row px-2 text-xs font-medium whitespace-nowrap text-up">
					{m.provider_added()}
				</span>
			{/if}
			{#if !switchedOn.value}
				<span class="rounded-full border px-2 text-xs whitespace-nowrap">
					{m.provider_switched_off()}
				</span>
			{/if}
		</div>
		{#if status?.tested}
			<p class="text-sm text-secondary-foreground">
				{m.provider_tested({
					time: formatDateTime(status.tested.at, draft.held.organisation.timeZone),
					model: status.tested.modelThatAnswered
				})}
			</p>
		{/if}
	</div>

	<div class="grid gap-6 md:grid-cols-2">
		<DraftField
			label={m.provider_switched_on()}
			changed={switchedOn.changed}
			errors={switchedOn.errors}
			printed={onOff(switchedOn.value)}
		>
			{#snippet control({ id, describedBy, invalid })}
				<Switch
					{id}
					bind:checked={() => switchedOn.value, (on: boolean) => (switchedOn.value = on)}
					aria-describedby={describedBy}
					aria-invalid={invalid}
				/>
			{/snippet}
		</DraftField>

		<DraftField
			label={m.provider_model()}
			changed={model.changed}
			errors={model.errors}
			help={status?.reportedModel
				? m.provider_reported_model({ provider: name, model: status.reportedModel })
				: undefined}
			printed={model.value}
		>
			{#snippet control({ id, describedBy, invalid })}
				<Input
					{id}
					autocomplete="off"
					spellcheck="false"
					bind:value={() => model.value, (value: string) => (model.value = value)}
					aria-describedby={describedBy}
					aria-invalid={invalid}
				/>
			{/snippet}
		</DraftField>

		<DraftField
			label={m.provider_api_key()}
			changed={apiKey.changed}
			errors={keyErrors}
			help={keyHelp}
			printed={keyPrinted}
		>
			{#snippet control({ id, describedBy, invalid })}
				<Input
					{id}
					type="password"
					autocomplete="off"
					spellcheck="false"
					disabled={key.from === 'env' || !keySecret}
					bind:value={() => apiKey.value, (value: string) => (apiKey.value = value)}
					aria-describedby={describedBy}
					aria-invalid={invalid}
				/>
			{/snippet}
		</DraftField>

		<DraftField
			label={m.provider_effort()}
			changed={effort.changed}
			errors={effort.errors}
			printed={effort.value}
		>
			{#snippet control({ id, describedBy, invalid })}
				<NativeSelect.Root
					{id}
					class="w-fit min-w-32"
					bind:value={() => effort.value, (value: string) => (effort.value = value)}
					aria-describedby={describedBy}
					aria-invalid={invalid}
				>
					{#each efforts as option (option)}
						<NativeSelect.Option value={option}>{option}</NativeSelect.Option>
					{/each}
				</NativeSelect.Root>
			{/snippet}
		</DraftField>

		{#if declared.takesCountry}
			<DraftField
				label={m.provider_country()}
				changed={country.changed}
				errors={country.errors}
				help={m.provider_country_help()}
				printed={country.value ? formatCountry(country.value) : m.provider_no_country()}
			>
				{#snippet control({ id, describedBy, invalid })}
					<NativeSelect.Root
						{id}
						class="w-full"
						bind:value={
							() => country.value ?? '', (value: string) => (country.value = value || null)
						}
						aria-describedby={describedBy}
						aria-invalid={invalid}
					>
						<NativeSelect.Option value="">{m.provider_no_country()}</NativeSelect.Option>
						{#each countries as { code, name } (code)}
							<NativeSelect.Option value={code}>{name}</NativeSelect.Option>
						{/each}
					</NativeSelect.Root>
				{/snippet}
			</DraftField>
		{/if}

		<DraftField
			label={m.provider_web_search()}
			changed={webSearch.changed}
			errors={webSearch.errors}
			printed={onOff(webSearch.value)}
		>
			{#snippet control({ id, describedBy, invalid })}
				<Switch
					{id}
					bind:checked={() => webSearch.value, (on: boolean) => (webSearch.value = on)}
					aria-describedby={describedBy}
					aria-invalid={invalid}
				/>
			{/snippet}
		</DraftField>

		<DraftField
			label={m.provider_longest_answer()}
			changed={longestAnswer.changed}
			errors={longestAnswer.errors}
			help={most === null
				? m.provider_longest_answer_at_least({ least: formatNumber(least) })
				: m.provider_longest_answer_within({
						least: formatNumber(least),
						most: formatNumber(most)
					})}
			printed={formatNumber(longestAnswer.value)}
		>
			{#snippet control({ id, describedBy, invalid })}
				<Input
					{id}
					type="number"
					inputmode="numeric"
					class="w-fit"
					min={least}
					max={most ?? undefined}
					step="1"
					bind:value={
						() => longestAnswer.value, (value: number | null) => (longestAnswer.value = value ?? 0)
					}
					aria-describedby={describedBy}
					aria-invalid={invalid}
				/>
			{/snippet}
		</DraftField>
	</div>

	{#if problems.length > 0}
		<div class="text-sm text-destructive">
			{#each problems as problem (problem)}
				<p>{problem}</p>
			{/each}
		</div>
	{/if}
</div>
