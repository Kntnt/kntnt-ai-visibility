<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { invalidate } from '$app/navigation';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Tooltip from '#lib/components/ui/tooltip/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { Status } from '#lib/server/status.ts';

	/**
	 * **Start a run**, which starts a run by hand, as `run` does, once a dialog
	 * has confirmed it with the number of calls, such as "3 questions × 2
	 * providers = 6 calls". The app puts the calls on the worker's queue, and
	 * the worker makes them. A toast says that the run started, and the page
	 * then shows it, and updates itself while it goes. With no active question
	 * or no provider switched on, the button is disabled, and says why.
	 */
	let { toAsk }: { toAsk: Status['runByHand'] } = $props();

	/** Why a run can't start, with what it would ask, if it can't. */
	function whyNot({ questions, providers }: Status['runByHand']): string | undefined {
		if (questions === 0 && providers === 0) return m.start_run_nothing_to_ask();
		if (questions === 0) return m.start_run_no_questions();
		if (providers === 0) return m.start_run_no_providers();
	}

	const reason = $derived(whyNot(toAsk));
	const reasonId = $props.id();

	/** Whether the dialog that confirms the run is open, and whether its form is being sent. */
	let confirming = $state(false);
	let sending = $state(false);

	const starting: SubmitFunction = () => {
		sending = true;
		return async ({ result, update }) => {
			sending = false;
			confirming = false;
			if (result.type === 'success') {
				const calls = Number(result.data?.calls);
				toast(m.run_started({ calls: m.start_run_calls({ count: calls }) }));
			} else if (result.type === 'failure') {
				// Refused, since the run would make no calls: the settings have
				// changed since the page was loaded. The page loads them again,
				// which a failure doesn't by itself, so that the button says why.
				const refused = result.data?.toAsk as Status['runByHand'] | undefined;
				toast((refused && whyNot(refused)) ?? m.start_run_nothing_to_ask());
				await invalidate('app:status');
			}
			await update();
		};
	};
</script>

{#if reason}
	<!-- Disabled, yet reached by the keyboard, so that its tooltip says why. -->
	<Tooltip.Root>
		<Tooltip.Trigger>
			{#snippet child({ props })}
				<Button
					{...props}
					class="aria-disabled:cursor-not-allowed aria-disabled:opacity-50 print:hidden"
					aria-disabled="true"
					aria-describedby={reasonId}
				>
					{m.start_run()}
				</Button>
			{/snippet}
		</Tooltip.Trigger>
		<Tooltip.Content>{reason}</Tooltip.Content>
	</Tooltip.Root>
	<span id={reasonId} class="sr-only">{reason}</span>
{:else}
	<Button class="print:hidden" onclick={() => (confirming = true)}>{m.start_run()}</Button>
{/if}

<Dialog.Root bind:open={confirming}>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title level={2} class="text-base">{m.start_run_title()}</Dialog.Title>
			<Dialog.Description class="text-secondary-foreground">
				{m.start_run_text()}
			</Dialog.Description>
		</Dialog.Header>
		<p class="font-medium">
			{m.start_run_sum({
				questions: m.start_run_questions({ count: toAsk.questions }),
				providers: m.start_run_providers({ count: toAsk.providers }),
				calls: m.start_run_calls({ count: toAsk.questions * toAsk.providers })
			})}
		</p>
		<form method="POST" action="?/start" use:enhance={starting}>
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button {...props} variant="outline">{m.cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit" disabled={sending}>{m.start_run()}</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
