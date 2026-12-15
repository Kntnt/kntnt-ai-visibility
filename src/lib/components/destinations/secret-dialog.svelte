<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import type { ShownSecret } from '#lib/destinations.ts';
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * The dialog that shows a destination's secret, for the receiver: when
	 * asked for, when a new one is made, and when the destination is added.
	 * Copy secret puts it on the clipboard. The page forgets the secret once
	 * the dialog has closed, and a dialog is never printed.
	 */
	let {
		open = $bindable(false),
		shown = $bindable()
	}: {
		open?: boolean;
		shown: ShownSecret | undefined;
	} = $props();

	async function copy(secret: string) {
		try {
			await navigator.clipboard.writeText(secret);
			toast(m.secret_copied());
		} catch {
			toast(m.secret_copy_refused());
		}
	}

	const titles = {
		shown: m.secret_title,
		new: m.new_secret_made_title,
		added: m.destination_added_title
	};
</script>

<Dialog.Root bind:open onOpenChangeComplete={(opened) => !opened && (shown = undefined)}>
	<Dialog.Content>
		{#if shown}
			{@const { secret } = shown}
			<Dialog.Header>
				<Dialog.Title level={2} class="text-base">
					{titles[shown.kind]({ name: shown.name })}
				</Dialog.Title>
				<Dialog.Description class="text-secondary-foreground">
					{shown.kind === 'added' ? m.destination_added_text() : m.secret_text()}
				</Dialog.Description>
			</Dialog.Header>
			<div class="flex flex-col gap-3 rounded-lg border border-ring bg-muted/50 p-3">
				<code
					data-testid="secret"
					class="block rounded-md bg-background p-2 text-xs break-all select-all"
				>
					{secret}
				</code>
				<Button variant="outline" size="sm" class="self-start" onclick={() => copy(secret)}>
					{m.copy_secret()}
				</Button>
			</div>
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button {...props}>{m.done()}</Button>
					{/snippet}
				</Dialog.Close>
			</Dialog.Footer>
		{/if}
	</Dialog.Content>
</Dialog.Root>
