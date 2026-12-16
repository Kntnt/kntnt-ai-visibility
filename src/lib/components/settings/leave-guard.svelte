<script lang="ts">
	import { beforeNavigate, goto } from '$app/navigation';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { Draft } from '#lib/settings/draft.svelte.ts';
	import { signingInAgain } from '#lib/sign-in-again.svelte.ts';

	/**
	 * Asks before Settings is left while the draft holds changes, which are
	 * lost with it: a dialog of its own when a link or the browser's back
	 * button leaves it, and the browser's own question when the tab is
	 * reloaded or closed, or another site opened. It asks only when the
	 * administrator leaves themselves: a request that finds the sign-in ended
	 * leaves nothing, and the page that another user's sign-in reloads has
	 * asked already.
	 */
	let { draft }: { draft: Draft } = $props();

	/** Where Settings was being left for, while the dialog asks, and how: back or forward in the history, to another page of the tool, or to a page outside it. */
	let leaving = $state<{ url: URL; delta: number | undefined; outside: boolean }>();
	let asking = $state(false);
	/** Whether the administrator has said to leave, so that the navigation asks nothing more. */
	let leave = false;

	beforeNavigate((navigation) => {
		if (leave || signingInAgain.reloading || draft.count === 0) return;
		// The browser asks for itself when the tab is reloaded or closed.
		if (navigation.type === 'leave' || !navigation.to) {
			navigation.cancel();
			return;
		}
		navigation.cancel();
		// To Settings itself, as by its tab, the page and its draft stay as
		// they are, and nothing loads: while a navigation runs, SvelteKit asks
		// nobody before the next, so back, a reload or closing the tab would
		// then lose the draft unasked.
		if (navigation.to.url.pathname === navigation.from?.url.pathname) return;
		leaving = {
			url: navigation.to.url,
			delta: navigation.type === 'popstate' ? navigation.delta : undefined,
			outside: navigation.willUnload
		};
		asking = true;
	});

	/** Leaves Settings for where it was being left for, throwing the draft away. */
	async function leaveAnyway() {
		if (!leaving) return;
		const { url, delta, outside } = leaving;
		leave = true;
		asking = false;
		if (delta !== undefined) history.go(delta);
		else if (outside) location.assign(url);
		else {
			try {
				// eslint-disable-next-line svelte/no-navigation-without-resolve -- the address is SvelteKit's own, of the navigation asked for.
				await goto(url);
			} finally {
				leave = false;
			}
		}
	}
</script>

<Dialog.Root bind:open={asking}>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title level={2} class="text-base">{m.leave_title()}</Dialog.Title>
			<Dialog.Description class="text-secondary-foreground">
				{m.leave_text({ count: draft.count })}
			</Dialog.Description>
		</Dialog.Header>
		<Dialog.Footer>
			<Dialog.Close>
				{#snippet child({ props })}
					<Button {...props} variant="outline">{m.stay()}</Button>
				{/snippet}
			</Dialog.Close>
			<Button onclick={leaveAnyway}>{m.leave()}</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
