<script lang="ts">
	import { onMount } from 'svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import FormField from '#lib/components/entry/form-field.svelte';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { limitTime, messageOf, outcomeOfAction } from '#lib/outcome.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { signingInAgain } from '#lib/sign-in-again.svelte.ts';

	/**
	 * The dialog in which a user whose sign-in has ended signs in again, which
	 * a request that found it ended opens, through `#lib/outcome.ts`, over the
	 * page as it is: the draft, a dialog's fields and the section shown stay.
	 * It signs in through sign-in's own action, and so through Better Auth's
	 * handler, with its limit on attempts and its one message for a wrong
	 * email or password. Only signing in closes it.
	 *
	 * Once the user whose page it is has signed in again, it closes, and the
	 * requests that found the sign-in ended are made again. Where another user
	 * signs in, it asks before it reloads the page, since what was typed is
	 * the first user's, and is never sent in another's name; or the first
	 * user signs in again.
	 */
	let { user }: { user: { name: string; email: string } } = $props();

	/** How long signing in may take before it has no answer, in milliseconds. */
	const signInLimit = 30_000;

	/** What the dialog shows: the form, or the question that another user's sign-in asks. */
	let step = $state<'form' | 'another user'>('form');
	/** What sign-in refused, or what failed, until the form is sent again. */
	let refused = $state<'wrong' | 'too many'>();
	let failure = $state<string>();
	/** Whether the form is being sent. */
	let sending = $state(false);

	onMount(() => {
		signingInAgain.shown = true;
		return () => {
			signingInAgain.shown = false;
		};
	});

	$effect(() => {
		if (!signingInAgain.open) return;
		step = 'form';
		refused = undefined;
		failure = undefined;
	});

	const signingIn: SubmitFunction = ({ controller, formData }) => {
		const email = formData.get('email');
		const same = typeof email === 'string' && sameEmail(email, user.email);
		refused = undefined;
		failure = undefined;
		sending = true;
		const lift = limitTime(controller, signInLimit);
		return ({ result }) => {
			lift();
			sending = false;
			const outcome = outcomeOfAction<unknown, { wrong?: true; tooMany?: true }>(result);
			switch (outcome.kind) {
				// Signed in, which sign-in's action follows by sending the user on.
				case 'redirect':
				case 'success':
					if (same) signingInAgain.signedIn();
					else step = 'another user';
					break;
				case 'refusal':
					refused = outcome.data.tooMany ? 'too many' : 'wrong';
					break;
				// Sign-in needs no session, so its refusal of one is a fault of the tool's.
				case 'sign-in ended':
					failure = messageOf({ kind: 'unexpected error' });
					break;
				default:
					failure = messageOf(outcome);
			}
		};
	};

	/** Whether two emails are one user's, as Better Auth, which keeps them in lower case, finds them. */
	function sameEmail(given: string, theirs: string): boolean {
		return given.trim().toLowerCase() === theirs.toLowerCase();
	}
</script>

<Dialog.Root open={signingInAgain.open}>
	<Dialog.Content
		showCloseButton={false}
		escapeKeydownBehavior="ignore"
		interactOutsideBehavior="ignore"
		onOpenAutoFocus={(event: Event) => {
			// The email is the user's own, so the password comes first.
			event.preventDefault();
			document.getElementById('sign-in-again-password')?.focus();
		}}
	>
		{#if step === 'form'}
			<Dialog.Header>
				<Dialog.Title level={2} class="text-base">{m.sign_in_ended_title()}</Dialog.Title>
				<Dialog.Description class="text-secondary-foreground">
					{m.sign_in_ended_text()}
				</Dialog.Description>
			</Dialog.Header>
			<form method="POST" action="/sign-in?/signIn" novalidate use:enhance={signingIn}>
				<Field.Group>
					{#if refused || failure}
						<!-- The destructive variant's paler text has too little contrast. -->
						<Alert.Root class="border-destructive/50">
							<Alert.Description class="text-destructive">
								{failure ?? (refused === 'too many' ? m.sign_in_too_many() : m.sign_in_wrong())}
							</Alert.Description>
						</Alert.Root>
					{/if}
					<FormField
						id="sign-in-again-email"
						name="email"
						type="email"
						label={m.email()}
						autocomplete="username"
						value={user.email}
					/>
					<FormField
						id="sign-in-again-password"
						name="password"
						type="password"
						label={m.password()}
						autocomplete="current-password"
					/>
					<Dialog.Footer>
						<Button type="submit" disabled={sending}>{m.sign_in()}</Button>
					</Dialog.Footer>
				</Field.Group>
			</form>
		{:else}
			<Dialog.Header>
				<Dialog.Title level={2} class="text-base">{m.sign_in_ended_another_title()}</Dialog.Title>
				<Dialog.Description class="text-secondary-foreground">
					{m.sign_in_ended_another_text({ name: user.name })}
				</Dialog.Description>
			</Dialog.Header>
			<Dialog.Footer>
				<Button variant="outline" onclick={() => (step = 'form')}>
					{m.sign_in_as({ name: user.name })}
				</Button>
				<Button onclick={() => signingInAgain.reload()}>{m.reload_page()}</Button>
			</Dialog.Footer>
		{/if}
	</Dialog.Content>
</Dialog.Root>
