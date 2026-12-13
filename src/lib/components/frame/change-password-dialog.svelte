<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { applyAction, enhance, type SubmitFunction } from '$app/forms';
	import FormField from '#lib/components/entry/form-field.svelte';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { shortestPassword } from '#lib/passwords.ts';

	/**
	 * The dialog in which a user changes their own password, which Change
	 * password in the user menu opens: the current password, and the new one.
	 * Changing it signs them out everywhere else, but not here, and says so in
	 * a toast.
	 */
	let { open = $bindable(false), email }: { open?: boolean; email: string } = $props();

	/** What the server said was wrong, until the dialog closes. */
	let errors = $state<{ current?: string; new?: string }>({});
	let tooMany = $state(false);

	function clear() {
		errors = {};
		tooMany = false;
	}

	const changing: SubmitFunction = () => {
		return async ({ result }) => {
			if (result.type === 'success') {
				open = false;
				clear();
				toast(m.password_changed());
			} else if (result.type === 'failure') {
				errors = (result.data?.errors as typeof errors | undefined) ?? {};
				tooMany = Boolean(result.data?.tooMany);
			} else {
				await applyAction(result);
			}
		};
	};
</script>

<Dialog.Root
	bind:open
	onOpenChange={(opened: boolean) => {
		if (!opened) clear();
	}}
>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title level={2} class="text-base">{m.change_password()}</Dialog.Title>
			<Dialog.Description class="text-secondary-foreground">
				{m.change_password_text()}
			</Dialog.Description>
		</Dialog.Header>
		<form method="POST" action="/sign-in?/changePassword" novalidate use:enhance={changing}>
			<!-- For a password manager, which keeps the password under the email. -->
			<input type="hidden" name="email" autocomplete="username" value={email} />
			<Field.Group>
				{#if tooMany}
					<!-- The destructive variant's paler text has too little contrast. -->
					<Alert.Root class="border-destructive/50">
						<Alert.Description class="text-destructive">
							{m.change_password_too_many()}
						</Alert.Description>
					</Alert.Root>
				{/if}
				<FormField
					id="current-password"
					name="current"
					type="password"
					label={m.current_password()}
					autocomplete="current-password"
					error={errors.current}
				/>
				<FormField
					id="new-password"
					name="new"
					type="password"
					label={m.new_password()}
					autocomplete="new-password"
					help={m.password_help({ length: shortestPassword })}
					error={errors.new}
				/>
				<Dialog.Footer>
					<Dialog.Close>
						{#snippet child({ props })}
							<Button {...props} variant="outline">{m.cancel()}</Button>
						{/snippet}
					</Dialog.Close>
					<Button type="submit">{m.change_password()}</Button>
				</Dialog.Footer>
			</Field.Group>
		</form>
	</Dialog.Content>
</Dialog.Root>
