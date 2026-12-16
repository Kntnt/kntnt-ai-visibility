<script lang="ts">
	import { onMount } from 'svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { resolve } from '$app/paths';
	import Command from '#lib/components/entry/command.svelte';
	import EntryPage from '#lib/components/entry/entry-page.svelte';
	import FormField from '#lib/components/entry/form-field.svelte';
	import LinkFailed from '#lib/components/entry/link-failed.svelte';
	import NotSetUp from '#lib/components/entry/not-set-up.svelte';
	import { openLink } from '#lib/components/entry/open-link.ts';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import { outcomeOfAction, treat, type Failure } from '#lib/outcome.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { shortestPassword } from '#lib/passwords.ts';
	import type { SetUpLink } from '#lib/server/set-up.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	/** The token of the link, which only the browser sees, in its fragment. */
	let token = $state('');
	/** What the link leads to, once the server has said; undefined until then. */
	let opened = $state<SetUpLink | 'no link'>();
	/** Why the server could not say what the link leads to, if it could not. */
	let failure = $state<Failure>();
	/** Every time zone, the browser's among them, which is chosen at first. */
	let timeZones = $state<string[]>([]);
	let timeZone = $state('');

	onMount(async () => {
		const own = Intl.DateTimeFormat().resolvedOptions().timeZone;
		const known = Intl.supportedValuesOf('timeZone');
		timeZones = known.includes(own) ? known : [own, ...known];
		timeZone = own;

		token = location.hash.slice(1);
		if (!token) {
			opened = 'no link';
			return;
		}
		await open();
	});

	/** Asks the server what the link leads to, showing that it is opening it until it has said, or why it could not. */
	async function open() {
		failure = undefined;
		const opening = await openLink<SetUpLink>(token);
		if (opening && 'link' in opening) opened = opening.link;
		else if (opening) failure = opening.failure;
	}

	/**
	 * Sets the tool up, as SvelteKit's enhanced form does, or, where that
	 * fails, says why in a toast, and keeps what was typed.
	 */
	const settingUp: SubmitFunction = () => {
		return async ({ result, update }) => {
			const outcome = outcomeOfAction(result);
			switch (outcome.kind) {
				case 'success':
				case 'refusal':
				case 'redirect':
					return update();
				default:
					return treat(outcome, m.set_up_failed());
			}
		};
	};

	/** What the page shows of its link, in an installation that isn't set up yet. */
	const view = $derived.by(() => {
		if (form && 'invalidLink' in form) return 'invalid';
		if (failure) return 'failed';
		if (opened === undefined) return 'opening';
		if (opened === 'no link') return 'no link';
		return opened.status;
	});
	const asksForOrganisation = $derived(
		(opened !== undefined && opened !== 'no link' && opened.status === 'valid'
			? !opened.organisation
			: false) ||
			(form !== null && 'organisationNeeded' in form)
	);
	const values = $derived(form?.values);
	const errors = $derived<Record<string, string | undefined>>(form?.errors ?? {});
</script>

{#if data.setUp}
	<EntryPage title={m.link_used_title()}>
		<p>{m.link_used_text()}</p>
		<Button href={resolve('/sign-in')} class="self-start">{m.sign_in()}</Button>
	</EntryPage>
{:else if view === 'no link'}
	<NotSetUp version={data.version} />
{:else if view === 'invalid'}
	<EntryPage title={m.link_invalid_title()}>
		<p>{m.link_invalid_text()}</p>
		<Command command={m.link_command()} />
	</EntryPage>
{:else if view === 'failed' && failure}
	<LinkFailed {failure} ontryagain={open} />
{:else if view === 'opening'}
	<EntryPage title={m.set_up_title()}>
		<p role="status">{m.link_opening()}</p>
	</EntryPage>
{:else}
	<EntryPage title={m.set_up_title()}>
		<p>{m.set_up_text()}</p>
		<form method="POST" action="?/setUp" novalidate use:enhance={settingUp}>
			<input type="hidden" name="token" value={token} />
			<Field.Group>
				<FormField
					id="name"
					name="name"
					label={m.your_name()}
					autocomplete="name"
					value={values?.name ?? ''}
					error={errors.name}
				/>
				<FormField
					id="email"
					name="email"
					type="email"
					label={m.your_email()}
					autocomplete="email"
					value={values?.email ?? ''}
					error={errors.email}
				/>
				<FormField
					id="password"
					name="password"
					type="password"
					label={m.password()}
					autocomplete="new-password"
					help={m.password_help({ length: shortestPassword })}
					error={errors.password}
				/>
				{#if asksForOrganisation}
					<FormField
						id="organisation"
						name="organisation"
						label={m.organisation()}
						autocomplete="organization"
						help={m.organisation_help()}
						value={values?.organisation ?? ''}
						error={errors.organisation}
					/>
					<Field.Field data-invalid={errors.timeZone ? true : undefined}>
						<Field.Label for="time-zone">{m.time_zone()}</Field.Label>
						<NativeSelect.Root
							id="time-zone"
							name="timeZone"
							class="w-full"
							bind:value={timeZone}
							aria-invalid={errors.timeZone ? true : undefined}
							aria-describedby={errors.timeZone
								? 'time-zone-help time-zone-error'
								: 'time-zone-help'}
						>
							{#each timeZones as zone (zone)}
								<NativeSelect.Option value={zone}>{zone}</NativeSelect.Option>
							{/each}
						</NativeSelect.Root>
						<Field.Description id="time-zone-help">{m.time_zone_help()}</Field.Description>
						{#if errors.timeZone}
							<Field.Error id="time-zone-error">{errors.timeZone}</Field.Error>
						{/if}
					</Field.Field>
				{/if}
				<Button type="submit" class="self-start">{m.set_up_button()}</Button>
			</Field.Group>
		</form>
	</EntryPage>
{/if}
