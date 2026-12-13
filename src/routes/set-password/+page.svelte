<script lang="ts">
	import { onMount } from 'svelte';
	import { deserialize, enhance } from '$app/forms';
	import EntryPage from '#lib/components/entry/entry-page.svelte';
	import FormField from '#lib/components/entry/form-field.svelte';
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
	/** What the link leads to, once the server has said; undefined until then. */
	let opened = $state<PasswordLink>();

	onMount(async () => {
		token = location.hash.slice(1);
		if (!token) {
			opened = { status: 'invalid' };
			return;
		}
		const body = new FormData();
		body.set('token', token);
		const response = await fetch('?/open', {
			method: 'POST',
			body,
			headers: { 'x-sveltekit-action': 'true' }
		});
		const result = deserialize(await response.text());
		opened =
			result.type === 'success'
				? (result.data as { link: PasswordLink }).link
				: { status: 'invalid' };
	});

	const view = $derived.by(() => {
		if (form && 'invalidLink' in form) return 'invalid';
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
{:else if view === 'opening'}
	<EntryPage title={m.set_password_title()} organisation={data.organisation?.name}>
		<p role="status">{m.link_opening()}</p>
	</EntryPage>
{:else if opened?.status === 'valid'}
	<EntryPage title={m.set_password_title()} organisation={data.organisation?.name}>
		<p>{m.set_password_text({ email: opened.email, time: until })}</p>
		<form method="POST" action="?/choose" novalidate use:enhance>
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
