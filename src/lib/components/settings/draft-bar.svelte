<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { isDetour, takeDetour } from '#lib/outcome.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { Draft } from '#lib/settings/draft.svelte.ts';
	import { reviewDraft } from '#lib/settings/requests.ts';
	import { signingInAgain } from '#lib/sign-in-again.svelte.ts';
	import ReviewDialog from './review-dialog.svelte';

	/**
	 * The bar of Settings' draft, at the foot of the window while the draft
	 * holds changes: how many are not saved, with Review and save, which opens
	 * the review, and Discard, which throws them away once a dialog has asked.
	 * As the draft changes, the server checks it, so that each section can
	 * show the rules its fields break before the review. A check that fails
	 * says nothing, since the review says what went wrong when it is opened,
	 * unless the sign-in has ended. The check pauses while the user signs in
	 * again, and checks the draft as it is once they have.
	 */
	let { draft, providers }: { draft: Draft; providers: Record<string, string> } = $props();

	let reviewing = $state(false);
	let discarding = $state(false);

	/** How long the draft is left unchanged before it is checked, in milliseconds. */
	const checkAfter = 400;
	let latest = 0;

	$effect(() => {
		const edits = $state.snapshot(draft.edits);
		const check = ++latest;
		if (draft.count === 0) {
			draft.errors = [];
			return;
		}
		// Checked again once the dialog has closed, which runs this again.
		if (signingInAgain.open) return;
		const checkDraft = async () => {
			const outcome = await reviewDraft(edits);
			if (check !== latest) return;
			if (outcome.kind === 'success') draft.errors = outcome.data.review.errors;
			else if (isDetour(outcome)) await takeDetour(outcome);
		};
		const timer = setTimeout(() => void checkDraft(), checkAfter);
		return () => clearTimeout(timer);
	});
</script>

{#if draft.count > 0}
	<section
		aria-label={m.draft_bar()}
		class="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 px-4 py-3 shadow-[0_-4px_12px_rgb(0_0_0/0.06)] backdrop-blur print:hidden"
	>
		<div class="mx-auto flex max-w-[1320px] flex-wrap items-center justify-between gap-3">
			<p role="status" class="font-medium">{m.draft_unsaved({ count: draft.count })}</p>
			<div class="flex flex-wrap gap-2">
				<Button variant="outline" onclick={() => (discarding = true)}>{m.discard()}</Button>
				<Button onclick={() => (reviewing = true)}>{m.review_and_save()}</Button>
			</div>
		</div>
	</section>
{/if}

<ReviewDialog bind:open={reviewing} {draft} {providers} />

<Dialog.Root bind:open={discarding}>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title level={2} class="text-base">{m.discard_title()}</Dialog.Title>
			<Dialog.Description class="text-secondary-foreground">
				{m.discard_text({ count: draft.count })}
			</Dialog.Description>
		</Dialog.Header>
		<Dialog.Footer>
			<Dialog.Close>
				{#snippet child({ props })}
					<Button {...props} variant="outline">{m.keep_changes()}</Button>
				{/snippet}
			</Dialog.Close>
			<Button
				onclick={() => {
					draft.discard();
					discarding = false;
				}}
			>
				{m.discard()}
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
