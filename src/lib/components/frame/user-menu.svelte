<script lang="ts">
	import * as Avatar from '#lib/components/ui/avatar/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { guideAddress, guides } from '#lib/guides.ts';
	import { languages } from '#lib/language.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale, locales, setLocale, toLocale } from '#lib/paraglide/runtime.js';
	import type { Role } from '#lib/server/installation.ts';
	import ChangePasswordDialog from './change-password-dialog.svelte';

	/**
	 * The user menu, under the user's initials: who they are, with their role;
	 * the language, which changes the page at once, and is kept in a cookie for
	 * the next visit; Help, which opens the guide to using the release that
	 * runs, whose version it is given, in a tab of its own; Change password,
	 * which opens a dialog; and Sign out. It is never printed, open or not.
	 */
	let { user, version }: { user: { name: string; email: string; role: Role }; version: string } =
		$props();

	/** The first letters of the first and the last word of the name, such as AL for Ada Lovelace. */
	const initials = $derived.by(() => {
		const words = user.name.split(/\s+/).filter(Boolean);
		const first = (word: string | undefined) => (word ? Array.from(word)[0] : '');
		return (first(words[0]) + (words.length > 1 ? first(words.at(-1)) : '')).toUpperCase();
	});
	const roles: Record<Role, () => string> = {
		administrator: m.role_administrator,
		integrator: m.role_integrator,
		observer: m.role_observer
	};

	/** Keeps the language chosen in the cookie, and loads the page again in it. */
	function chooseLanguage(value: string) {
		const language = toLocale(value);
		if (language) void setLocale(language);
	}

	let changingPassword = $state(false);
	let signOut: HTMLFormElement;
</script>

<DropdownMenu.Root>
	<DropdownMenu.Trigger>
		{#snippet child({ props })}
			<Button {...props} variant="ghost" size="icon" class="rounded-full">
				<Avatar.Root>
					<Avatar.Fallback aria-hidden="true" class="text-foreground">{initials}</Avatar.Fallback>
				</Avatar.Root>
				<span class="sr-only">{user.name}</span>
			</Button>
		{/snippet}
	</DropdownMenu.Trigger>
	<DropdownMenu.Content align="end" class="w-64 print:hidden">
		<DropdownMenu.Label class="flex flex-col gap-0.5 text-foreground">
			<span class="text-sm">{user.name}</span>
			<span class="font-normal text-muted-foreground">{user.email}</span>
			<span class="font-normal text-muted-foreground">{roles[user.role]()}</span>
		</DropdownMenu.Label>
		<DropdownMenu.Separator />
		<DropdownMenu.RadioGroup value={getLocale()} onValueChange={chooseLanguage}>
			<DropdownMenu.GroupHeading>{m.language()}</DropdownMenu.GroupHeading>
			{#each locales as language (language)}
				<DropdownMenu.RadioItem value={language} lang={languages[language].tag}>
					{languages[language].name}
				</DropdownMenu.RadioItem>
			{/each}
		</DropdownMenu.RadioGroup>
		<DropdownMenu.Separator />
		<DropdownMenu.Item>
			{#snippet child({ props })}
				<!-- eslint-disable svelte/no-navigation-without-resolve -- the guide, outside the tool -->
				<a
					{...props}
					href={guideAddress(guides.using, version)}
					target="_blank"
					rel="noopener noreferrer"
				>
					{m.help()}
				</a>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
			{/snippet}
		</DropdownMenu.Item>
		<DropdownMenu.Separator />
		<DropdownMenu.Item onSelect={() => (changingPassword = true)}>
			{m.change_password()}
		</DropdownMenu.Item>
		<DropdownMenu.Item onSelect={() => signOut.requestSubmit()}>{m.sign_out()}</DropdownMenu.Item>
	</DropdownMenu.Content>
</DropdownMenu.Root>

<ChangePasswordDialog bind:open={changingPassword} email={user.email} />

<form bind:this={signOut} method="POST" action="/sign-in?/signOut" hidden></form>
