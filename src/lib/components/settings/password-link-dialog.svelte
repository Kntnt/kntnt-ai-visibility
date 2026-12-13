<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * The dialog that shows a password link for the administrator to pass on,
	 * since the tool sends no email: for a user just added, or a new link for
	 * one who was there, whose old password then stops working once they use
	 * it. Copy link puts it on the clipboard.
	 */
	let {
		open = $bindable(false),
		given
	}: {
		open?: boolean;
		given: { kind: 'added' | 'new'; name: string; address: string } | undefined;
	} = $props();

	async function copy(address: string) {
		try {
			await navigator.clipboard.writeText(address);
			toast(m.link_copied());
		} catch {
			toast(m.copy_refused());
		}
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content>
		{#if given}
			<Dialog.Header>
				<Dialog.Title level={2} class="text-base">
					{given.kind === 'added'
						? m.user_added_title({ name: given.name })
						: m.new_link_title({ name: given.name })}
				</Dialog.Title>
				<Dialog.Description class="text-secondary-foreground">
					{m.link_dialog_text({ name: given.name })}
					{#if given.kind === 'new'}
						{m.new_link_dialog_text()}
					{/if}
				</Dialog.Description>
			</Dialog.Header>
			<div class="flex flex-col gap-3 rounded-lg border border-ring bg-muted/50 p-3">
				<code
					data-testid="password-link"
					class="block rounded-md bg-background p-2 text-xs break-all select-all"
				>
					{given.address}
				</code>
				<Button variant="outline" size="sm" class="self-start" onclick={() => copy(given.address)}>
					{m.copy_link()}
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
