<script lang="ts">
	import { enhance } from '$app/forms';
	import EntryPage from '#lib/components/entry/entry-page.svelte';
	import FormField from '#lib/components/entry/form-field.svelte';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<EntryPage title={m.sign_in()} organisation={data.organisation?.name}>
	<form method="POST" action="?/signIn" novalidate use:enhance>
		<input type="hidden" name="to" value={data.to} />
		<Field.Group>
			{#if form?.wrong || form?.tooMany}
				<!-- The destructive variant's paler text has too little contrast. -->
				<Alert.Root class="border-destructive/50">
					<Alert.Description class="text-destructive">
						{form.tooMany ? m.sign_in_too_many() : m.sign_in_wrong()}
					</Alert.Description>
				</Alert.Root>
			{/if}
			<FormField
				id="email"
				name="email"
				type="email"
				label={m.email()}
				autocomplete="username"
				value={form?.email ?? ''}
			/>
			<FormField
				id="password"
				name="password"
				type="password"
				label={m.password()}
				autocomplete="current-password"
			/>
			<Button type="submit" class="self-start">{m.sign_in()}</Button>
			<p class="text-sm text-muted-foreground">{m.sign_in_help()}</p>
		</Field.Group>
	</form>
</EntryPage>
