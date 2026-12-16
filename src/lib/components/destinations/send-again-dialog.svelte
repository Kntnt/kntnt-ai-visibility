<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { enhance, type SubmitFunction } from '$app/forms';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { isDay } from '#lib/days.ts';
	import type { DestinationRefusal } from '#lib/destinations.ts';
	import { formatDate } from '#lib/format.ts';
	import {
		isDetour,
		limitTime,
		messageOf,
		outcomeOfAction,
		takeDetour,
		timeLimits
	} from '#lib/outcome.ts';
	import { field } from '#lib/forms.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { ListedDestination } from '#lib/server/destinations.ts';
	import { failureText, type Reload } from './requests.ts';

	/** What the action that sends everything again gives when it refuses the day. */
	interface Refused extends DestinationRefusal {
		sendingAgain?: { error: string };
	}

	/**
	 * The dialog that sends everything to a destination again from a day,
	 * which sets its progress back to the day: no earlier than the first day
	 * with an answer, and no later than its next day, so that nothing is
	 * skipped. It starts at the destination's first day. A day refused shows
	 * why at its field; a day taken says so in a toast. Where sending fails,
	 * the dialog stays open with the day typed, and says why below its title;
	 * where it got no answer, the page is loaded again, and the dialog closes
	 * if it shows everything sent again. Where the sign-in has ended, it is
	 * sent again, with the day typed, once the user has signed in again.
	 */
	let {
		open = $bindable(false),
		destination,
		firstAnswer,
		reload
	}: {
		open?: boolean;
		destination: ListedDestination | undefined;
		/** The first day with an answer, the earliest day to send again from. */
		firstAnswer: string | null;
		/** Loads the page again, where sending got no answer, or the destination is gone. */
		reload: Reload;
	} = $props();

	const id = $props.id();

	/** Why the day sent was refused, which its field shows. */
	let error = $state<string>();
	/** Why sending failed, below the dialog's title, until it is sent again. */
	let failure = $state<{ title: string; text: string }>();
	/** Whether the form is being sent. */
	let sending = $state(false);

	$effect(() => {
		if (!open) return;
		error = undefined;
		failure = undefined;
	});

	/** The earliest and the latest day to send again from, and the day the field starts at. */
	const earliest = $derived(destination && (firstAnswer ?? destination.nextDay));
	const latest = $derived(destination?.nextDay);
	const initial = $derived.by(() => {
		if (!destination || !earliest || !latest) return '';
		const { firstDay } = destination;
		return firstDay < earliest ? earliest : firstDay > latest ? latest : firstDay;
	});

	const submit: SubmitFunction = ({ controller, formData }) => {
		failure = undefined;
		sending = true;
		const { id: sentTo, name } = destination!;
		const from = field(formData, 'day').trim();
		const failed = m.send_again_failed({ name });
		const lift = limitTime(controller, timeLimits.destinations);
		return async ({ result, formElement }) => {
			lift();
			sending = false;
			const outcome = outcomeOfAction<{ sentAgain: string }, Refused>(result);
			switch (outcome.kind) {
				case 'success':
					open = false;
					// Where the page can't be loaded again, it stays as it is.
					await reload();
					toast(m.sent_again({ name, day: formatDate(outcome.data.sentAgain) }));
					return;
				case 'refusal':
					if (outcome.data.sendingAgain) error = outcome.data.sendingAgain.error;
					else if (outcome.data.gone) await gone();
					else failure = { title: failed, text: failureText(outcome) };
					return;
				case 'no answer':
					return unanswered(sentTo, name, from);
				default:
					if (isDetour(outcome)) {
						return takeDetour(outcome, () => formElement.requestSubmit());
					}
					failure = { title: failed, text: messageOf(outcome) };
			}
		};
	};

	/**
	 * Where sending got no answer, loads the page again: if it shows the
	 * destination's next day to deliver no later than the day sent, so that
	 * it gets everything again from it, the dialog closes and says so;
	 * otherwise it stays open, and says what the page shows, or, where the
	 * page can't be loaded either, that the tool did not answer.
	 */
	async function unanswered(sentTo: string, name: string, from: string): Promise<void> {
		const page = await reload();
		const now = page?.destinations.find(({ id }) => id === sentTo);
		if (!page || !isDay(from)) {
			failure = { title: m.send_again_failed({ name }), text: messageOf({ kind: 'no answer' }) };
		} else if (!now) {
			open = false;
			toast(m.destination_gone());
		} else if (now.nextDay <= from) {
			open = false;
			toast(m.destinations_reloaded(), {
				description: m.sent_again({ name, day: formatDate(from) })
			});
		} else {
			failure = {
				title: m.destinations_reloaded(),
				text: m.send_again_no_answer({
					name,
					next: formatDate(now.nextDay),
					day: formatDate(from)
				})
			};
		}
	}

	async function gone() {
		open = false;
		await reload();
		toast(m.destination_gone());
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-lg">
		{#if destination && earliest && latest}
			<Dialog.Header>
				<Dialog.Title level={2} class="text-base">
					{m.send_again_title({ name: destination.name })}
				</Dialog.Title>
				<Dialog.Description class="text-secondary-foreground">
					{m.send_again_text()}
				</Dialog.Description>
			</Dialog.Header>
			<form
				method="POST"
				action="?/sendAgain"
				novalidate
				use:enhance={submit}
				class="flex flex-col gap-6"
			>
				<input type="hidden" name="destination" value={destination.id} />
				{#if failure}
					<!-- The destructive variant's paler text has too little contrast. -->
					<Alert.Root class="border-destructive/50">
						<Alert.Title class="text-destructive">{failure.title}</Alert.Title>
						<Alert.Description class="text-destructive">{failure.text}</Alert.Description>
					</Alert.Root>
				{/if}
				<Field.Field data-invalid={error ? true : undefined}>
					<Field.Label for="{id}-day">{m.send_again_day()}</Field.Label>
					<Input
						id="{id}-day"
						name="day"
						type="date"
						class="w-fit"
						min={earliest}
						max={latest}
						value={initial}
						aria-invalid={error ? true : undefined}
						aria-describedby={error ? `${id}-help ${id}-error` : `${id}-help`}
					/>
					<Field.Description id="{id}-help" class="text-secondary-foreground">
						{m.send_again_day_help({ first: formatDate(earliest), next: formatDate(latest) })}
					</Field.Description>
					{#if error}
						<Field.Error id="{id}-error">{error}</Field.Error>
					{/if}
				</Field.Field>
				<Dialog.Footer>
					<Dialog.Close>
						{#snippet child({ props })}
							<Button {...props} variant="outline">{m.cancel()}</Button>
						{/snippet}
					</Dialog.Close>
					<Button type="submit" disabled={sending}>{m.send_again_submit()}</Button>
				</Dialog.Footer>
			</form>
		{/if}
	</Dialog.Content>
</Dialog.Root>
