<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import {
		newDestination,
		type DestinationErrors,
		type DestinationForm,
		type DestinationRefusal,
		type ShownSecret
	} from '#lib/destinations.ts';
	import {
		isDetour,
		limitTime,
		messageOf,
		outcomeOfAction,
		sendToAction,
		takeDetour
	} from '#lib/outcome.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { DestinationsPage, FirstDays, ListedDestination } from '#lib/server/destinations.ts';
	import DestinationFields from './destination-fields.svelte';
	import {
		failureText,
		fieldOf,
		requestLimit,
		testDeliveryLimit,
		type Reload
	} from './requests.ts';
	import { TestDelivery, type Tested } from './test-delivery.svelte.ts';

	/** What the actions that add and change a destination give when they refuse it. */
	interface Refused extends DestinationRefusal {
		adding?: { values: DestinationForm; errors: DestinationErrors };
		changing?: { values: DestinationForm; errors: DestinationErrors };
	}

	/** What the actions that add and change a destination give when they take it. */
	interface Saved {
		shown?: ShownSecret;
		saved?: string;
	}

	/**
	 * The dialog that adds a destination, with its first day, or changes one,
	 * which keeps its progress. Saving checks the address, and shows each error
	 * at its field. A destination added shows its secret, through `onadded`.
	 * A destination being changed can be sent a test delivery first, to the
	 * address as entered, with its secret as saved; saving needs no test that
	 * succeeds. Where saving fails, the dialog stays open with what was typed,
	 * and says why below its title; where it got no answer, the page is
	 * loaded again, and the dialog closes if it shows the destination saved.
	 * Where the sign-in has ended, it stays open with what was typed, and the
	 * form, or its test delivery, is sent again once the user has signed in
	 * again.
	 */
	let {
		open = $bindable(false),
		destination,
		destinations,
		firstDays,
		reload,
		onadded
	}: {
		open?: boolean;
		/** The destination to change, or none to add one. */
		destination?: ListedDestination;
		/** The destinations that the page shows, among which one added is new. */
		destinations: ListedDestination[];
		firstDays: FirstDays;
		/** Loads the page again, where saving got no answer, or the destination is gone. */
		reload: Reload;
		onadded: (shown: ShownSecret) => void;
	} = $props();

	/** The form as it was sent and refused, with its errors, which the fields show again. */
	let refused = $state<{ values: DestinationForm; errors: DestinationErrors }>();
	/** Why saving failed, below the dialog's title, until it is sent again. */
	let failure = $state<{ title: string; text: string }>();
	/** Whether the form is being sent. */
	let sending = $state(false);
	const testDelivery = new TestDelivery();

	$effect(() => {
		if (!open) return;
		refused = undefined;
		failure = undefined;
		testDelivery.clear();
	});

	const held = $derived<DestinationForm>(
		destination
			? {
					...newDestination,
					name: destination.name,
					address: destination.address,
					answers: destination.getsAnswers,
					revisions: destination.getsRevisions ? 'send' : 'keep'
				}
			: newDestination
	);

	const submit: SubmitFunction = ({ controller, formData }) => {
		failure = undefined;
		sending = true;
		const failed = destination ? m.destination_save_failed() : m.destination_add_failed();
		const sent = sentOf(formData);
		const known = new Set(destinations.map(({ id }) => id));
		const lift = limitTime(controller, requestLimit);
		return async ({ result, formElement }) => {
			lift();
			sending = false;
			const outcome = outcomeOfAction<Saved, Refused>(result);
			switch (outcome.kind) {
				case 'success': {
					open = false;
					// The page's data is loaded again, but the secret of a destination
					// added is kept out of its form, which would hold it after its
					// dialog has closed.
					await invalidateAll();
					const { shown, saved = '' } = outcome.data;
					if (shown) onadded(shown);
					else toast(m.destination_saved({ name: saved }));
					return;
				}
				case 'refusal': {
					const form = outcome.data.adding ?? outcome.data.changing;
					if (form) refused = form;
					else if (outcome.data.gone) await gone();
					else failure = { title: failed, text: failureText(outcome) };
					return;
				}
				case 'no answer':
					return unanswered(sent, known, failed);
				default:
					if (isDetour(outcome)) {
						return takeDetour(outcome, () => formElement.requestSubmit());
					}
					failure = { title: failed, text: messageOf(outcome) };
			}
		};
	};

	/** What the form sent saves, as the action reads it, so that the page can tell whether it was saved. */
	function sentOf(form: FormData) {
		return {
			name: fieldOf(form, 'name'),
			address: fieldOf(form, 'address'),
			getsAnswers: fieldOf(form, 'answers') === 'on',
			getsRevisions: fieldOf(form, 'revisions') !== 'keep'
		};
	}

	/**
	 * Where saving got no answer, loads the page again: if it shows the
	 * destination added, or changed as it was sent, the dialog closes and
	 * says so; if it shows it gone, it says that; otherwise it stays open
	 * with what was typed, and says that it isn't added or saved, or, where
	 * the page can't be loaded either, that the tool did not answer.
	 */
	async function unanswered(
		sent: ReturnType<typeof sentOf>,
		known: Set<string>,
		failed: string
	): Promise<void> {
		const page = await reload();
		if (!page) {
			failure = { title: failed, text: messageOf({ kind: 'no answer' }) };
			return;
		}
		if (destination) {
			const now = page.destinations.find(({ id }) => id === destination.id);
			if (!now) return closeAndSay(m.destination_gone());
			if (savedAsSent(now, sent)) {
				return closeAndSay(m.destinations_reloaded(), m.destination_saved({ name: now.name }));
			}
			failure = { title: failed, text: m.destination_not_saved() };
			return;
		}
		const added = addedIn(page, known, sent.name);
		if (added) {
			return closeAndSay(
				m.destinations_reloaded(),
				m.destination_added_without_answer({ name: added.name })
			);
		}
		failure = { title: failed, text: m.destination_not_added() };
	}

	/** Whether a destination is saved as the form sent it. */
	function savedAsSent(now: ListedDestination, sent: ReturnType<typeof sentOf>): boolean {
		return (
			now.name === sent.name &&
			now.address === sent.address &&
			now.getsAnswers === sent.getsAnswers &&
			now.getsRevisions === sent.getsRevisions
		);
	}

	/** The destination of the name, in any case, that the page shows and didn't before. */
	function addedIn(page: DestinationsPage, known: Set<string>, name: string) {
		const named = name.toLowerCase();
		return page.destinations.find(
			(shown) => !known.has(shown.id) && shown.name.toLowerCase() === named
		);
	}

	function closeAndSay(title: string, description?: string) {
		open = false;
		toast(title, { description });
	}

	async function gone() {
		open = false;
		await reload();
		toast(m.destination_gone());
	}

	/**
	 * Sends the test delivery, with the form as entered, outside the form's
	 * own submission, so that Enter in a field always saves.
	 */
	async function sendTest(event: MouseEvent) {
		const form = (event.currentTarget as HTMLButtonElement).form;
		if (form) await sendTestWith(form);
	}

	/** Sends the test delivery, with the form as it is entered now. */
	async function sendTestWith(form: HTMLFormElement) {
		testDelivery.start();
		const outcome = await sendToAction<Tested, DestinationRefusal>(
			'?/test',
			new FormData(form),
			testDeliveryLimit
		);
		testDelivery.end(outcome);
		if (outcome.kind === 'refusal' && outcome.data.gone) await gone();
		else if (isDetour(outcome)) await takeDetour(outcome, () => sendTestWith(form));
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="max-h-[90vh] overflow-y-auto sm:max-w-xl">
		<Dialog.Header>
			<Dialog.Title level={2} class="text-base">
				{destination ? m.change_destination_named({ name: destination.name }) : m.add_destination()}
			</Dialog.Title>
		</Dialog.Header>
		<form
			method="POST"
			action={destination ? '?/change' : '?/add'}
			novalidate
			use:enhance={submit}
			class="flex flex-col gap-6"
		>
			{#if destination}
				<input type="hidden" name="destination" value={destination.id} />
			{/if}
			{#if failure}
				<!-- The destructive variant's paler text has too little contrast. -->
				<Alert.Root class="border-destructive/50">
					<Alert.Title class="text-destructive">{failure.title}</Alert.Title>
					<Alert.Description class="text-destructive">{failure.text}</Alert.Description>
				</Alert.Root>
			{/if}
			<DestinationFields
				values={refused?.values ?? held}
				errors={refused?.errors ?? {}}
				firstDays={destination ? undefined : firstDays}
			/>
			{#if destination}
				<div class="flex flex-col gap-2">
					<Button
						type="button"
						variant="outline"
						class="self-start"
						disabled={testDelivery.sending}
						onclick={sendTest}
					>
						{testDelivery.label}
					</Button>
					<p role="status" class="text-sm text-secondary-foreground">{testDelivery.text}</p>
				</div>
			{/if}
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button {...props} variant="outline">{m.cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit" disabled={sending}>
					{destination ? m.save_destination() : m.add_destination()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
