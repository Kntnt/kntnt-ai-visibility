<script lang="ts">
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as RadioGroup from '#lib/components/ui/radio-group/index.js';
	import { formatDate } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { FirstDays } from '#lib/server/destinations.ts';
	import type { DestinationErrors, DestinationForm } from '#lib/destinations.ts';

	/**
	 * The fields of the form that adds or changes a destination: its name and
	 * address; when it is added, its first day; whether it gets the answers;
	 * and whether it gets revisions or keeps what was delivered, each choice
	 * explained. Each field shows its error, as the server found it.
	 */
	let {
		values,
		errors,
		firstDays
	}: {
		values: DestinationForm;
		errors: DestinationErrors;
		/** The days a new destination's first day can be; none when a destination is changed, whose first day stays. */
		firstDays?: FirstDays;
	} = $props();

	const id = $props.id();

	let firstDay = $derived<string>(values.firstDay);
	let revisions = $derived<string>(values.revisions);

	/** The earliest day of one's choice: the first day with an answer, or today where there is none. */
	const earliest = $derived(firstDays && (firstDays.firstAnswer ?? firstDays.today));

	const describedBy = (...ids: (string | false | undefined)[]) =>
		ids.filter(Boolean).join(' ') || undefined;
</script>

<Field.Group>
	<Field.Field data-invalid={errors.name ? true : undefined}>
		<Field.Label for="{id}-name">{m.name()}</Field.Label>
		<Input
			id="{id}-name"
			name="name"
			autocomplete="off"
			value={values.name}
			aria-invalid={errors.name ? true : undefined}
			aria-describedby={describedBy(errors.name && `${id}-name-error`)}
		/>
		{#if errors.name}
			<Field.Error id="{id}-name-error">{errors.name}</Field.Error>
		{/if}
	</Field.Field>

	<Field.Field data-invalid={errors.address ? true : undefined}>
		<Field.Label for="{id}-address">{m.destination_address()}</Field.Label>
		<Input
			id="{id}-address"
			name="address"
			type="url"
			autocomplete="off"
			spellcheck="false"
			value={values.address}
			aria-invalid={errors.address ? true : undefined}
			aria-describedby={describedBy(`${id}-address-help`, errors.address && `${id}-address-error`)}
		/>
		<Field.Description id="{id}-address-help" class="text-secondary-foreground">
			{m.destination_address_help()}
		</Field.Description>
		{#if errors.address}
			<Field.Error id="{id}-address-error">{errors.address}</Field.Error>
		{/if}
	</Field.Field>

	{#if firstDays}
		<Field.Set>
			<Field.Legend variant="label">{m.destination_first_day()}</Field.Legend>
			<Field.Description class="text-secondary-foreground">
				{m.destination_first_day_help()}
			</Field.Description>
			<RadioGroup.Root name="firstDay" bind:value={firstDay}>
				<Field.Field orientation="horizontal">
					<RadioGroup.Item value="today" id="{id}-today" />
					<Field.Label for="{id}-today" class="font-normal">
						{m.first_day_today({ day: formatDate(firstDays.today) })}
					</Field.Label>
				</Field.Field>
				<Field.Field orientation="horizontal">
					<RadioGroup.Item
						value="first-answer"
						id="{id}-first-answer"
						disabled={firstDays.firstAnswer === null}
					/>
					<Field.Label for="{id}-first-answer" class="font-normal">
						{firstDays.firstAnswer === null
							? m.first_day_no_answer()
							: m.first_day_first_answer({ day: formatDate(firstDays.firstAnswer) })}
					</Field.Label>
				</Field.Field>
				<Field.Field orientation="horizontal">
					<RadioGroup.Item value="chosen" id="{id}-chosen" />
					<Field.Label for="{id}-chosen" class="font-normal">{m.first_day_chosen()}</Field.Label>
				</Field.Field>
			</RadioGroup.Root>
			{#if firstDay === 'chosen'}
				<Field.Field data-invalid={errors.day ? true : undefined} class="ps-7">
					<Field.Label for="{id}-day">{m.first_day_the_day()}</Field.Label>
					<Input
						id="{id}-day"
						name="day"
						type="date"
						class="w-fit"
						min={earliest}
						value={values.day}
						aria-invalid={errors.day ? true : undefined}
						aria-describedby={describedBy(errors.day && `${id}-day-error`)}
					/>
					{#if errors.day}
						<Field.Error id="{id}-day-error">{errors.day}</Field.Error>
					{/if}
				</Field.Field>
			{/if}
		</Field.Set>
	{/if}

	<Field.Field orientation="horizontal">
		<Checkbox
			id="{id}-answers"
			name="answers"
			value="on"
			checked={values.answers}
			aria-describedby="{id}-answers-help"
		/>
		<Field.Content>
			<Field.Label for="{id}-answers">{m.destination_gets_answers()}</Field.Label>
			<Field.Description id="{id}-answers-help" class="text-secondary-foreground">
				{m.destination_gets_answers_help()}
			</Field.Description>
		</Field.Content>
	</Field.Field>

	<Field.Set>
		<Field.Legend variant="label">{m.destination_revisions()}</Field.Legend>
		<RadioGroup.Root name="revisions" bind:value={revisions}>
			<Field.Field orientation="horizontal">
				<RadioGroup.Item value="send" id="{id}-send" aria-describedby="{id}-send-help" />
				<Field.Content>
					<Field.Label for="{id}-send">{m.send_revisions()}</Field.Label>
					<Field.Description id="{id}-send-help" class="text-secondary-foreground">
						{m.send_revisions_help()}
					</Field.Description>
				</Field.Content>
			</Field.Field>
			<Field.Field orientation="horizontal">
				<RadioGroup.Item value="keep" id="{id}-keep" aria-describedby="{id}-keep-help" />
				<Field.Content>
					<Field.Label for="{id}-keep">{m.keep_delivered()}</Field.Label>
					<Field.Description id="{id}-keep-help" class="text-secondary-foreground">
						{m.keep_delivered_help()}
					</Field.Description>
				</Field.Content>
			</Field.Field>
		</RadioGroup.Root>
	</Field.Set>
</Field.Group>
