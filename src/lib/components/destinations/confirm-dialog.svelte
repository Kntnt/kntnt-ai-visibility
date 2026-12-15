<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import type { ShownSecret } from '#lib/destinations.ts';
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * The dialog that asks before a destination is removed, or given a new
	 * secret, which stops the old one at once. Removing it says so in a toast;
	 * a new secret is shown, through `onsecret`.
	 */
	let {
		open = $bindable(false),
		asking,
		destination,
		onsecret
	}: {
		open?: boolean;
		asking: 'remove' | 'new secret';
		destination: { id: string; name: string } | undefined;
		onsecret: (shown: ShownSecret) => void;
	} = $props();

	const confirming: SubmitFunction = () => {
		const name = destination?.name ?? '';
		return async ({ result, update }) => {
			open = false;
			// The page's data is loaded again, but a new secret is kept out
			// of its form, which would hold it after the dialog has closed.
			if (result.type === 'success') await invalidateAll();
			else await update();
			if (result.type === 'failure') toast(m.destination_gone());
			else if (result.type === 'success' && result.data?.shown) {
				onsecret(result.data.shown as ShownSecret);
			} else if (result.type === 'success') toast(m.destination_removed({ name }));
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
					<Button type="submit">{asking === 'remove' ? m.remove() : m.new_secret()}</Button>
				</Dialog.Footer>
			</form>
		{/if}
	</Dialog.Content>
</Dialog.Root>
