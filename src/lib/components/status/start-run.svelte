<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Tooltip from '#lib/components/ui/tooltip/index.js';
	import {
		isDetour,
		limitTime,
		outcomeOfAction,
		takeDetour,
		timeLimits,
		treat
	} from '#lib/outcome.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { Status } from '#lib/server/status.ts';

	/**
	 * **Start a run**, which starts a run by hand, as `run` does, once a dialog
	 * has confirmed it with the number of calls, such as "3 questions × 2
	 * providers = 6 calls". The app puts the calls on the worker's queue, and
	 * the worker makes them. A toast says that the run started, and the page
	 * then shows it, and updates itself while it goes. With no active question
	 * or no provider switched on, the button is disabled, and says why. A run
	 * that fails to start says so in a toast, with the reference of an
	 * unexpected error, and the page stays as it is. Where the sign-in has
	 * ended, the dialog stays, and starts the run once the administrator has
	 * signed in again.
	 */
	let {
		toAsk,
		onasked
	}: {
		toAsk: Status['runByHand'];
		/** Updates the page once the run has been asked for, whatever came of it, so that it shows the run, or why none can start. */
		onasked: () => Promise<void>;
	} = $props();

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

	const starting: SubmitFunction = ({ controller }) => {
		sending = true;
		const lift = limitTime(controller, timeLimits.startRun);
		return async ({ result, formElement }) => {
			lift();
			sending = false;
			const outcome = outcomeOfAction<{ calls: number }, { toAsk: Status['runByHand'] }>(result);
			if (outcome.kind === 'sign-in ended') {
				return takeDetour(outcome, () => formElement.requestSubmit());
			}
			confirming = false;
			switch (outcome.kind) {
				case 'success':
					toast(m.run_started({ calls: m.start_run_calls({ count: outcome.data.calls }) }));
					break;
				case 'refusal':
					// Refused, since the run would make no calls: the settings have
					// changed since the page was loaded. The page updates itself, so
					// that the button says why.
					toast(whyNot(outcome.data.toAsk) ?? m.start_run_nothing_to_ask());
					break;
				case 'no answer':
					toast(m.start_run_no_answer());
					break;
				default:
					await treat(outcome, m.start_run_failed());
					// Where the user was taken elsewhere, the page has nothing to update.
					if (isDetour(outcome)) return;
			}
			await onasked();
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
