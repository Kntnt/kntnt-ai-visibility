<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import type { DestinationRefusal, ShownSecret } from '#lib/destinations.ts';
	import { isDetour, limitTime, outcomeOfAction, takeDetour, timeLimits } from '#lib/outcome.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { reloadAndSay, treatFailure, type Reload } from './requests.ts';

	/**
	 * The dialog that asks before a destination is removed, or given a new
	 * secret, which stops the old one at once. Removing it says so in a toast;
	 * a new secret is shown, through `onsecret`. Where either fails, a toast
	 * says why. A new secret that got no answer says that the tool can't tell
	 * whether one was made, and to show the secret to see which is in force;
	 * a removal that got no answer loads the page again, and says whether it
	 * shows the destination removed. Where the sign-in has ended, the dialog
	 * stays, and is sent again once the user has signed in again.
	 */
	let {
		open = $bindable(false),
		asking,
		destination,
		reload,
		onsecret
	}: {
		open?: boolean;
		asking: 'remove' | 'new secret';
		destination: { id: string; name: string } | undefined;
		/** Loads the page again, where the action got no answer, or the destination is gone. */
		reload: Reload;
		onsecret: (shown: ShownSecret) => void;
	} = $props();

	/** Whether the form is being sent. */
	let sending = $state(false);

	const confirming: SubmitFunction = ({ controller }) => {
		sending = true;
		const { id, name } = destination ?? { id: '', name: '' };
		const removing = asking === 'remove';
		const failed = removing ? m.destination_remove_failed({ name }) : m.new_secret_failed({ name });
		const lift = limitTime(controller, timeLimits.destinations);
		return async ({ result, formElement }) => {
			lift();
			sending = false;
			const outcome = outcomeOfAction<{ shown?: ShownSecret }, DestinationRefusal>(result);
			// Where the user is taken elsewhere, as to sign in again, the dialog stays.
			if (isDetour(outcome)) return takeDetour(outcome, () => formElement.requestSubmit());
			open = false;
			if (outcome.kind === 'success') {
				// The page's data is loaded again, but a new secret is kept out
				// of its form, which would hold it after the dialog has closed;
				// where it can't be, the page stays as it is.
				await reload();
				const { shown } = outcome.data;
				if (shown) onsecret(shown);
				else toast(m.destination_removed({ name }));
			} else if (outcome.kind === 'no answer' && removing) {
				await reloadAndSay(reload, failed, ({ destinations }) =>
					destinations.some((shown) => shown.id === id)
						? m.destination_still_connected({ name })
						: m.destination_removed({ name })
				);
			} else if (outcome.kind === 'no answer') {
				await reload();
				toast(m.new_secret_no_answer({ name }), { description: m.new_secret_no_answer_help() });
			} else await treatFailure(outcome, failed, reload);
		};
	};
</script>

<Dialog.Root bind:open>
	<Dialog.Content>
		{#if destination}
			<Dialog.Header>
				<Dialog.Title level={2} class="text-base">
					{asking === 'remove'
						? m.remove_destination_title({ name: destination.name })
						: m.new_secret_title({ name: destination.name })}
				</Dialog.Title>
				<Dialog.Description class="text-secondary-foreground">
					{asking === 'remove' ? m.remove_destination_text() : m.new_secret_text()}
				</Dialog.Description>
			</Dialog.Header>
			<form
				method="POST"
				action={asking === 'remove' ? '?/remove' : '?/newSecret'}
				use:enhance={confirming}
			>
				<input type="hidden" name="destination" value={destination.id} />
				<input type="hidden" name="name" value={destination.name} />
				<Dialog.Footer>
					<Dialog.Close>
						{#snippet child({ props })}
							<Button {...props} variant="outline">{m.cancel()}</Button>
						{/snippet}
					</Dialog.Close>
					<Button type="submit" disabled={sending}>
						{asking === 'remove' ? m.remove() : m.new_secret()}
					</Button>
				</Dialog.Footer>
			</form>
		{/if}
	</Dialog.Content>
</Dialog.Root>
