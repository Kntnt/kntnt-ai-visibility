<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { deserialize, enhance, type SubmitFunction } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import {
		newDestination,
		testDeliveryText,
		type DestinationErrors,
		type DestinationForm,
		type ShownSecret
	} from '#lib/destinations.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { FirstDays, ListedDestination } from '#lib/server/destinations.ts';
	import type { SendOutcome } from '../../../worker/destinations/send.ts';
	import DestinationFields from './destination-fields.svelte';

	/** What the actions that add and change a destination give when they refuse it. */
	interface Refused {
		adding?: { values: DestinationForm; errors: DestinationErrors };
		changing?: { values: DestinationForm; errors: DestinationErrors };
		gone?: boolean;
	}

	/**
	 * The dialog that adds a destination, with its first day, or changes one,
	 * which keeps its progress. Saving checks the address, and shows each error
	 * at its field. A destination added shows its secret, through `onadded`.
	 * A destination being changed can be sent a test delivery first, to the
	 * address as entered, with its secret as saved; saving needs no test that
	 * succeeds.
	 */
	let {
		open = $bindable(false),
		destination,
		firstDays,
		onadded
	}: {
		open?: boolean;
		/** The destination to change, or none to add one. */
		destination?: ListedDestination;
		firstDays: FirstDays;
		onadded: (shown: ShownSecret) => void;
	} = $props();

	/** The form as it was sent and refused, with its errors, which the fields show again. */
	let refused = $state<{ values: DestinationForm; errors: DestinationErrors }>();
	/** What the latest test delivery came to, and whether one is being sent. */
	let tested = $state<SendOutcome>();
	let testing = $state(false);

	$effect(() => {
		if (!open) return;
		refused = undefined;
		tested = undefined;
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

	const submit: SubmitFunction = () => {
		return async ({ result, update }) => {
			if (result.type === 'failure') {
				const data = result.data as Refused | undefined;
				const form = data?.adding ?? data?.changing;
				if (form) refused = form;
				else if (data?.gone) gone();
				return;
			}
			if (result.type !== 'success') return update();
			open = false;
			// The page's data is loaded again, but the secret of a destination
			// added is kept out of its form, which would hold it after its
			// dialog has closed.
			await invalidateAll();
			if (result.data?.shown) onadded(result.data.shown as ShownSecret);
			else toast(m.destination_saved({ name: String(result.data?.saved ?? '') }));
		};
	};

	function gone() {
		open = false;
		toast(m.destination_gone());
	}

	/**
	 * Sends the test delivery, with the form as entered, outside the form's
	 * own submission, so that Enter in a field always saves.
	 */
	async function test(event: MouseEvent) {
		const form = (event.currentTarget as HTMLButtonElement).form;
		if (!form) return;
		testing = true;
		tested = undefined;
		try {
			const response = await fetch('?/test', {
				method: 'POST',
				body: new FormData(form),
				headers: { 'x-sveltekit-action': 'true' }
			});
			const result = deserialize<{ tested: { sent: SendOutcome } }, { gone?: boolean }>(
				await response.text()
			);
			if (result.type === 'success') tested = result.data?.tested.sent;
			else if (result.type === 'failure' && result.data?.gone) gone();
		} finally {
			testing = false;
		}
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
						disabled={testing}
						onclick={test}
					>
						{testing ? m.test_delivery_sending() : m.send_test_delivery()}
					</Button>
					<p role="status" class="text-sm text-secondary-foreground">
						{tested ? testDeliveryText(tested) : ''}
					</p>
				</div>
			{/if}
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button {...props} variant="outline">{m.cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit">{destination ? m.save_destination() : m.add_destination()}</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
