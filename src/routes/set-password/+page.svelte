<script lang="ts">
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import EntryPage from '#lib/components/entry/entry-page.svelte';
	import FormField from '#lib/components/entry/form-field.svelte';
	import LinkFailed from '#lib/components/entry/link-failed.svelte';
	import { OpenedLink, sendingLinkForm } from '#lib/components/entry/link-page.svelte.ts';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { formatDateTime } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { shortestPassword } from '#lib/passwords.ts';
	import type { PasswordLink } from '#lib/server/users.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	/** The token of the link, which only the browser sees, in its fragment. */
	let token = $state('');
	const opening = new OpenedLink<PasswordLink>();
	/** What the link leads to, once the server has said, and an address with no link as one that is invalid. */
	const opened = $derived<PasswordLink | undefined>(opening.link);

	onMount(async () => {
		token = location.hash.slice(1);
		if (token) await opening.open(token);
		else opening.link = { status: 'invalid' };
	});

	/** Sets the password, or says why it could not in a toast, and keeps what was typed. */
	const choosing = sendingLinkForm(m.set_password_failed);

	const view = $derived.by(() => {
		if (form && 'invalidLink' in form) return 'invalid';
		if (opening.failure) return 'failed';
		return opened?.status ?? 'opening';
	});
	/** Until when the link works, in the browser's time zone. */
	const until = $derived(
		opened?.status === 'valid'
			? formatDateTime(new Date(opened.expiresAt), Intl.DateTimeFormat().resolvedOptions().timeZone)
			: ''
	);
	const errors = $derived<{ password?: string; again?: string }>(
		(form && 'errors' in form && form.errors) || {}
	);
</script>

{#if view === 'invalid'}
	<EntryPage title={m.link_invalid_title()} organisation={data.organisation?.name}>
		<p>{m.password_link_invalid_text()}</p>
	</EntryPage>
{:else if view === 'failed' && opening.failure}
	<LinkFailed
		failure={opening.failure}
		organisation={data.organisation?.name}
		ontryagain={() => opening.open(token)}
	/>
{:else if view === 'opening'}
	<EntryPage title={m.set_password_title()} organisation={data.organisation?.name}>
		<p role="status">{m.link_opening()}</p>
	</EntryPage>
{:else if opened?.status === 'valid'}
	<EntryPage title={m.set_password_title()} organisation={data.organisation?.name}>
		<p>{m.set_password_text({ email: opened.email, time: until })}</p>
		<form method="POST" action="?/choose" novalidate use:enhance={choosing}>
			<input type="hidden" name="token" value={token} />
			<!-- For a password manager, which keeps the password under the email. -->
			<input type="hidden" name="email" autocomplete="username" value={opened.email} />
			<Field.Group>
				<FormField
					id="password"
					name="password"
					type="password"
					label={m.password()}
					autocomplete="new-password"
					help={m.password_help({ length: shortestPassword })}
					error={errors.password}
				/>
				<FormField
					id="again"
					name="again"
					type="password"
					label={m.password_again()}
					autocomplete="new-password"
					error={errors.again}
				/>
				<Button type="submit" class="self-start">{m.set_password_button()}</Button>
			</Field.Group>
		</form>
	</EntryPage>
{/if}
