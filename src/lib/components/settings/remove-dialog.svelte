<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import {
		isDetour,
		limitTime,
		outcomeOfAction,
		takeDetour,
		timeLimits,
		treat
	} from '#lib/outcome.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { noAnswerToUsersForm, showDone } from '#lib/settings/users-forms.ts';

	/**
	 * The dialog that asks before a user is removed, which Remove in their row
	 * of the users' table opens. Removing them says so in a toast, or why it was
	 * refused, as for the organisation's last administrator, or failed. An
	 * administrator who removes themselves goes to sign-in. Where the sign-in
	 * has ended, the dialog stays open, and removes the user once the
	 * administrator has signed in again.
	 */
	let {
		open = $bindable(false),
		user
	}: {
		open?: boolean;
		user: { id: string; name: string } | undefined;
	} = $props();

	const removing: SubmitFunction = ({ controller }) => {
		const name = user?.name ?? '';
		const lift = limitTime(controller, timeLimits.usersForm);
		return async ({ result, update, formElement }) => {
			lift();
			const outcome = outcomeOfAction<{ removed: true }, { lastAdministrator?: true }>(result);
			if (isDetour(outcome)) return takeDetour(outcome, () => formElement.requestSubmit());
			open = false;
			switch (outcome.kind) {
				case 'success':
					toast(m.user_removed({ name }));
					await showDone(update);
					break;
				case 'refusal':
					toast(outcome.data.lastAdministrator ? m.last_administrator() : m.user_gone());
					await update();
					break;
				case 'no answer':
					await noAnswerToUsersForm(m.remove_user_no_answer({ name }));
					break;
				default:
					await treat(outcome, m.remove_user_failed({ name }));
			}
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
