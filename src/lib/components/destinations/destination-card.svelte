<script lang="ts">
	import { tick } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import { deliveryErrorText, testDeliveryText, type ShownSecret } from '#lib/destinations.ts';
	import { formatDate, formatDateTime, formatNumber } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { ListedDestination } from '#lib/server/destinations.ts';
	import type { SendOutcome } from '../../../worker/destinations/send.ts';

	/** What the action that sends a test delivery gives. */
	interface Tested {
		tested: { sent: SendOutcome };
	}

	/**
	 * A destination's card in Destinations: its name, address and choices,
	 * whether it is switched on, how far it has got, whether it is failing,
	 * since when and why, whether its secret can be read, and who changed it
	 * last. Its controls, which never print, switch it off and on, send it a
	 * test delivery, show its secret, make it a new one, send everything
	 * again from a day, change it and remove it; the last four through the
	 * page's dialogs.
	 */
	let {
		destination,
		keySecret,
		timeZone,
		canSendAgain,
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
		onshown: (shown: ShownSecret) => void;
		onchange: () => void;
		onnewsecret: () => void;
		onsendagain: () => void;
		onremove: () => void;
	} = $props();

	const id = $props.id();

	/** What its latest test delivery came to, and whether one is being sent. */
	let tested = $state<SendOutcome>();
	let testing = $state(false);

	let switching = $state<HTMLFormElement>();
	/** Whether the form that switches it asks for it on or off. */
	let switchTo = $state(false);

	async function switchOn(on: boolean) {
		switchTo = on;
		await tick();
		switching?.requestSubmit();
	}

	const switched: SubmitFunction = () => {
		const { name } = destination;
		return async ({ result, update }) => {
			await update();
			if (result.type === 'success') {
				toast(
					result.data?.switched ? m.destination_now_on({ name }) : m.destination_now_off({ name })
				);
			} else if (result.type === 'failure') toast(m.destination_gone());
		};
	};

	const sendingTest: SubmitFunction = () => {
		testing = true;
		tested = undefined;
		return ({ result }) => {
			testing = false;
			if (result.type === 'success') tested = (result.data as Tested | undefined)?.tested.sent;
			else if (result.type === 'failure') toast(m.destination_gone());
		};
	};

	const showingSecret: SubmitFunction = () => {
		return async ({ result, update }) => {
			if (result.type === 'success' && result.data?.shown) {
				onshown(result.data.shown as ShownSecret);
			} else if (result.type === 'failure') {
				await update();
				if (result.data?.gone) toast(m.destination_gone());
			}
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
					checked={destination.switchedOn}
					onCheckedChange={switchOn}
					aria-label={`${m.destination_switched_on()}: ${destination.name}`}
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
					disabled={testing}
					aria-label={m.send_test_delivery_to({ name: destination.name })}
				>
					{testing ? m.test_delivery_sending() : m.send_test_delivery()}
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
		<p role="status" class="text-sm print:hidden">{tested ? testDeliveryText(tested) : ''}</p>
	</section>
</Card.Root>
