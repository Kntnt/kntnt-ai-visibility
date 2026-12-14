<script lang="ts">
	import { Input } from '#lib/components/ui/input/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { useDraft } from '#lib/settings/draft.svelte.ts';
	import { callsAMonthInWords } from '#lib/settings/words.ts';
	import type { ScheduleValues } from '../../../worker/settings/edits.ts';
	import DraftField from './draft-field.svelte';
	import Section from './section.svelte';

	/**
	 * The Schedule section of Settings: how many times a week the questions
	 * are asked, and at what time of day, which the draft changes, and the
	 * calls a month that the settings in the draft make. Until a schedule is
	 * saved, both its fields are empty, and are set together.
	 */
	const draft = useDraft();
	const schedule = $derived(draft.held.schedule);

	/** A field of the schedule, under `schedule.<name>` in the draft. */
	function field<K extends keyof ScheduleValues>(name: K, none: ScheduleValues[K]) {
		return draft.field<ScheduleValues[K]>(`schedule.${name}`, {
			held: () => schedule?.[name] ?? none,
			edit: (value) => ({
				edit: 'schedule',
				set: { [name]: value } as Partial<ScheduleValues>
			}),
			at: { item: 'schedule' },
			name
		});
	}

	const timesAWeek = field('timesAWeek', 0);
	const timeOfDay = field('timeOfDay', '');

	/** The calls a month that saving the draft would make. */
	const calls = $derived.by(() => {
		const { questions, providers, schedule } = draft.after;
		return callsAMonthInWords({
			activeQuestions: questions.filter((q) => q.status === 'active').length,
			providersSwitchedOn: providers.filter((p) => p.switchedOn).length,
			timesAWeek: schedule?.timesAWeek ?? 0
		});
	});
</script>

<Section title={m.schedule()} intro={m.schedule_intro()}>
	<div class="grid gap-6 md:grid-cols-2">
		<DraftField
			label={m.times_a_week()}
			changed={timesAWeek.changed}
			errors={timesAWeek.errors}
			printed={timesAWeek.value === 0 ? m.not_set() : String(timesAWeek.value)}
		>
			{#snippet control({ id, describedBy, invalid })}
				<NativeSelect.Root
					{id}
					class="w-fit min-w-24"
					value={String(timesAWeek.value)}
					onchange={(event) => (timesAWeek.value = Number(event.currentTarget.value))}
					aria-describedby={describedBy}
					aria-invalid={invalid}
				>
					{#if timesAWeek.value === 0}
						<NativeSelect.Option value="0">{m.choose()}</NativeSelect.Option>
					{/if}
					{#each [1, 2, 3, 4, 5, 6, 7] as times (times)}
						<NativeSelect.Option value={String(times)}>{times}</NativeSelect.Option>
					{/each}
				</NativeSelect.Root>
			{/snippet}
		</DraftField>

		<DraftField
			label={m.time_of_day()}
			changed={timeOfDay.changed}
			errors={timeOfDay.errors}
			help={m.time_of_day_help({ timeZone: draft.after.organisation.timeZone })}
			printed={timeOfDay.value || m.not_set()}
		>
			{#snippet control({ id, describedBy, invalid })}
				<Input
					{id}
					type="time"
					class="w-fit"
					value={timeOfDay.value}
					oninput={(event) => (timeOfDay.value = event.currentTarget.value)}
					aria-describedby={describedBy}
					aria-invalid={invalid}
				/>
			{/snippet}
		</DraftField>
	</div>
	<p class="font-medium">{calls}</p>
</Section>
