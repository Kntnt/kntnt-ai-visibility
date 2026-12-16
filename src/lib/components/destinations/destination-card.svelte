<script lang="ts">
	import { tick } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import {
		deliveryErrorText,
		type DestinationRefusal,
		type ShownSecret
	} from '#lib/destinations.ts';
	import { formatDate, formatDateTime, formatNumber } from '#lib/format.ts';
	import { isDetour, limitTime, outcomeOfAction, takeDetour } from '#lib/outcome.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { ListedDestination } from '#lib/server/destinations.ts';
	import {
		reloadAndSay,
		requestLimit,
		testDeliveryLimit,
		treatFailure,
		type Reload
	} from './requests.ts';
	import { TestDelivery, type Tested } from './test-delivery.svelte.ts';

	/**
	 * A destination's card in Destinations: its name, address and choices,
	 * whether it is switched on, how far it has got, whether it is failing,
	 * since when and why, whether its secret can be read, and who changed it
	 * last. Its controls, which never print, switch it off and on, send it a
	 * test delivery, show its secret, make it a new one, send everything
	 * again from a day, change it and remove it; the last four through the
	 * page's dialogs. Each says what happened: the test delivery in the line
	 * below the buttons, the others in a toast. Where the sign-in has ended,
	 * each is sent again once the user has signed in again.
	 */
	let {
		destination,
		keySecret,
		timeZone,
		canSendAgain,
		reload,
		onshown,
		onchange,
		onnewsecret,
		onsendagain,
		onremove
	}: {
		destination: ListedDestination;
		/** Whether a key secret is set, without which no secret can be made. */
		keySecret: boolean;
		/** The organisation's time zone, which times are given in. */
		timeZone: string;
		/** Whether there is anything to send again, which there isn't before the first answer. */
		canSendAgain: boolean;
		/** Loads the page again, where an action got no answer, or the destination is gone. */
		reload: Reload;
		onshown: (shown: ShownSecret) => void;
		onchange: () => void;
		onnewsecret: () => void;
		onsendagain: () => void;
		onremove: () => void;
	} = $props();

	const id = $props.id();

	const testDelivery = new TestDelivery();

	let switching = $state<HTMLFormElement>();
	/** Whether the switch shows it on: as the page shows it, or as asked for while the form is sent. */
	let switchedOn = $derived(destination.switchedOn);
	/** Whether the form that switches it asks for it on or off. */
	let switchTo = $state(false);

	async function switchOn(on: boolean) {
		switchedOn = on;
		switchTo = on;
		await tick();
		switching?.requestSubmit();
	}

	const switched: SubmitFunction = ({ controller }) => {
		const { name } = destination;
		const on = switchTo;
		const failed = on
			? m.destination_switch_on_failed({ name })
			: m.destination_switch_off_failed({ name });
		const lift = limitTime(controller, requestLimit);
		return async ({ result, formElement }) => {
			lift();
			const outcome = outcomeOfAction<{ switched: boolean }, DestinationRefusal>(result);
			// The switch shows what was asked for while it is asked for again.
			if (isDetour(outcome)) return takeDetour(outcome, () => formElement.requestSubmit());
			if (outcome.kind === 'success') {
				// Where the page can't be loaded again, it stays as it is.
				await reload();
				toast(on ? m.destination_now_on({ name }) : m.destination_now_off({ name }));
				return;
			}
			if (outcome.kind === 'no answer') {
				await reloadAndSay(reload, failed, ({ destinations }) => {
					const now = destinations.find((shown) => shown.id === destination.id);
					if (!now) return m.destination_gone();
					return now.switchedOn ? m.destination_now_on({ name }) : m.destination_now_off({ name });
				});
			} else await treatFailure(outcome, failed, reload);
			// The switch shows it as the page does, whatever it was asked for.
			switchedOn = destination.switchedOn;
		};
	};

	const sendingTest: SubmitFunction = ({ controller }) => {
		testDelivery.start();
		const lift = limitTime(controller, testDeliveryLimit);
		return async ({ result, formElement }) => {
			lift();
			const outcome = outcomeOfAction<Tested, DestinationRefusal>(result);
			testDelivery.end(outcome);
			// The line below the buttons says what came of it, unless the
			// destination is gone, or the user is taken elsewhere.
			if (outcome.kind === 'refusal' || isDetour(outcome)) {
				await treatFailure(outcome, m.test_delivery_failed(), reload, () =>
					formElement.requestSubmit()
				);
			}
		};
	};

	const showingSecret: SubmitFunction = ({ controller }) => {
		const failed = m.show_secret_failed({ name: destination.name });
		const lift = limitTime(controller, requestLimit);
		return async ({ result, formElement }) => {
			lift();
			const outcome = outcomeOfAction<{ shown: ShownSecret }, DestinationRefusal>(result);
			if (outcome.kind === 'success') onshown(outcome.data.shown);
			else await treatFailure(outcome, failed, reload, () => formElement.requestSubmit());
		};
	};

	/** What its secret's row says: that it is kept, or that it can't be read, and why. */
	const secretText = $derived(
		destination.secretReadable
			? m.destination_secret_kept()
			: keySecret
				? m.destination_secret_unreadable()
				: m.destination_secret_unreadable_no_secret()
	);
</script>

<Card.Root class={[!destination.switchedOn && 'border-dashed bg-muted/50']}>
	<section aria-labelledby="{id}-name" class="flex flex-col gap-4 px-6">
		<div class="flex flex-wrap items-center justify-between gap-3">
			<div class="flex flex-wrap items-center gap-2">
				<h2 id="{id}-name" class="text-base font-medium">{destination.name}</h2>
				{#if destination.switchedOn}
					<Badge variant="outline" class="hidden font-normal print:inline-flex">
						{m.destination_switched_on()}
					</Badge>
				{:else}
					<Badge variant="outline" class="font-normal">{m.destination_switched_off()}</Badge>
				{/if}
				{#if destination.failingSince !== null}
					<Badge variant="outline" class="border-destructive font-normal text-destructive">
						{m.destination_failing()}
					</Badge>
				{/if}
			</div>
			<form
				bind:this={switching}
				method="POST"
				action="?/switch"
				use:enhance={switched}
				class="flex items-center gap-2 print:hidden"
			>
				<input type="hidden" name="destination" value={destination.id} />
				<input type="hidden" name="on" value={String(switchTo)} />
				<Switch
					id="{id}-on"
					checked={switchedOn}
					onCheckedChange={switchOn}
					aria-label={m.destination_switched_on_named({ name: destination.name })}
				/>
				<Label for="{id}-on" class="font-normal">{m.destination_switched_on()}</Label>
			</form>
		</div>

		<dl class="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
			<dt class="text-secondary-foreground">{m.destination_address()}</dt>
			<dd class="break-all">{destination.address}</dd>
			<dt class="text-secondary-foreground">{m.destination_first_day()}</dt>
			<dd>{formatDate(destination.firstDay)}</dd>
			<dt class="text-secondary-foreground">{m.destination_answers()}</dt>
			<dd>
				{destination.getsAnswers
					? m.destination_answers_delivered()
					: m.destination_answers_left_out()}
			</dd>
			<dt class="text-secondary-foreground">{m.destination_revisions()}</dt>
			<dd>{destination.getsRevisions ? m.send_revisions() : m.keep_delivered()}</dd>
			<dt class="text-secondary-foreground">{m.destination_last_day()}</dt>
			<dd>
				{destination.lastDay === null
					? m.destination_last_day_none()
					: formatDate(destination.lastDay)}
			</dd>
			<dt class="text-secondary-foreground">{m.destination_days_waiting()}</dt>
			<dd>{formatNumber(destination.daysWaiting)}</dd>
			<dt class="text-secondary-foreground">{m.destination_last_delivered()}</dt>
			<dd>
				{destination.lastDeliveredAt === null
					? m.destination_last_delivered_never()
					: formatDateTime(destination.lastDeliveredAt, timeZone)}
			</dd>
			{#if destination.failingSince !== null}
				<dt class="text-secondary-foreground">{m.destination_failing_since()}</dt>
				<dd class="text-destructive">{formatDateTime(destination.failingSince, timeZone)}</dd>
				{#if destination.latestError !== null}
					<dt class="text-secondary-foreground">{m.destination_latest_error()}</dt>
					<dd class="break-words">{deliveryErrorText(destination.latestError)}</dd>
				{/if}
			{/if}
			<dt class="text-secondary-foreground">{m.destination_secret()}</dt>
			<dd class={[!destination.secretReadable && 'text-destructive']}>{secretText}</dd>
		</dl>

		<p class="text-sm text-secondary-foreground">
			{m.destination_changed_by({
				time: formatDateTime(destination.changedAt, timeZone),
				name: destination.changedBy
			})}
		</p>

		<div class="flex flex-wrap gap-2 print:hidden">
			<form method="POST" action="?/test" use:enhance={sendingTest}>
				<input type="hidden" name="destination" value={destination.id} />
				<Button
					type="submit"
					variant="outline"
					size="sm"
					disabled={testDelivery.sending}
					aria-label={m.send_test_delivery_to({ name: destination.name })}
				>
					{testDelivery.label}
				</Button>
			</form>
			<form method="POST" action="?/secret" use:enhance={showingSecret}>
				<input type="hidden" name="destination" value={destination.id} />
				<input type="hidden" name="name" value={destination.name} />
				<Button
					type="submit"
					variant="outline"
					size="sm"
					disabled={!destination.secretReadable}
					aria-label={m.show_secret_of({ name: destination.name })}
				>
					{m.show_secret()}
				</Button>
			</form>
			<Button
				variant="outline"
				size="sm"
				disabled={!keySecret}
				aria-label={m.new_secret_for({ name: destination.name })}
				onclick={onnewsecret}
			>
				{m.new_secret()}
			</Button>
			<Button
				variant="outline"
				size="sm"
				disabled={!canSendAgain}
				aria-label={m.send_again_to({ name: destination.name })}
				onclick={onsendagain}
			>
				{m.send_again()}
			</Button>
			<Button
				variant="outline"
				size="sm"
				aria-label={m.change_destination_named({ name: destination.name })}
				onclick={onchange}
			>
				{m.change_destination()}
			</Button>
			<Button
				variant="outline"
				size="sm"
				class="text-destructive hover:text-destructive"
				aria-label={m.remove_named({ name: destination.name })}
				onclick={onremove}
			>
				{m.remove()}
			</Button>
		</div>
		<p role="status" class="text-sm print:hidden">{testDelivery.text}</p>
	</section>
</Card.Root>
