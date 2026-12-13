<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * The dialog that asks before a user is removed, which Remove in their row
	 * of the users' table opens. Removing them says so in a toast, or why it was
	 * refused, as for the organisation's last administrator. An administrator
	 * who removes themselves goes to sign-in.
	 */
	let {
		open = $bindable(false),
		user
	}: {
		open?: boolean;
		user: { id: string; name: string } | undefined;
	} = $props();

	const removing: SubmitFunction = () => {
		const name = user?.name ?? '';
		return async ({ result, update }) => {
			open = false;
			if (result.type === 'success') {
				toast(m.user_removed({ name }));
			} else if (result.type === 'failure') {
				toast(result.data?.lastAdministrator ? m.last_administrator() : m.user_gone());
			}
			await update();
		};
	};
</script>

<Dialog.Root bind:open>
	<Dialog.Content>
		{#if user}
			<Dialog.Header>
				<Dialog.Title level={2} class="text-base">
					{m.remove_user_title({ name: user.name })}
				</Dialog.Title>
				<Dialog.Description class="text-secondary-foreground">
					{m.remove_user_text()}
				</Dialog.Description>
			</Dialog.Header>
			<form method="POST" action="?/remove" use:enhance={removing}>
				<input type="hidden" name="user" value={user.id} />
				<Dialog.Footer>
					<Dialog.Close>
						{#snippet child({ props })}
							<Button {...props} variant="outline">{m.cancel()}</Button>
						{/snippet}
					</Dialog.Close>
					<Button type="submit">{m.remove()}</Button>
				</Dialog.Footer>
			</form>
		{/if}
	</Dialog.Content>
</Dialog.Root>
