<script lang="ts">
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import { onDestroy, untrack } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { failureInWords } from '#lib/call-failures.ts';
	import { changeInWords } from '#lib/change-records.ts';
	import { formatNumber } from '#lib/format.ts';
	import { isDetour, messageOf, reloadData, takeDetour } from '#lib/outcome.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { Draft } from '#lib/settings/draft.svelte.ts';
	import { findOutWhetherSaved, reviewDraft, saveDraft } from '#lib/settings/requests.ts';
	import { callsAMonthChanged, notMadeInWords, unrecordedInWords } from '#lib/settings/words.ts';
	import type { Edit } from '#lib/settings/edits.ts';
	import type { HitsWorkedOutAgain, Review } from '../../../worker/settings/review-and-save.ts';
	import type { FailedTestCall } from '../../../worker/settings/test-calls.ts';

	/**
	 * The review of the draft, which Review and save opens: what saving it will
	 * do, worked out by the server against the settings as they are when it
	 * opens. That is the change records it makes, in the reader's language;
	 * what it changes that makes none; what is slow or costly; the calls a
	 * month before and after, where they change; the edits it leaves out, since
	 * they can no longer be made; and the rules the draft breaks, which refuse
	 * the save. One button saves the draft, with the signed-in administrator as
	 * who made the changes. While it saves, the dialog says what is happening,
	 * and then what was saved, with the hits of each tracked brand before and
	 * after, where they were worked out again. Where the settings have changed
	 * since the review opened, nothing is saved, and the review as it is now
	 * is shown, to confirm again. Where a test call fails, nothing is saved,
	 * and the review shows each provider's error and whether trying again may
	 * help.
	 *
	 * A failure says what it is in the dialog, with the reference of an
	 * unexpected error, and the draft stays; it says that nothing was saved
	 * only where that is known. Where the sign-in has ended, the review, the
	 * save or the finding out is made again once the user has signed in
	 * again; and where the user who did may no longer change the settings,
	 * the dialog says so, and the draft stays on the page. Where a save gets no answer, the dialog says
	 * that it can't yet tell whether the settings were saved, and asks the
	 * tool until it answers: once no save is under way, the settings were
	 * saved, and the draft is cleared, if none of its changes are left to
	 * make; otherwise nothing was saved, and the review as it is now is shown.
	 */
	let {
		open = $bindable(false),
		draft,
		providers
	}: {
		open?: boolean;
		draft: Draft;
		/** The name the interface gives each provider the tool can ask, by the settings' name for it. */
		providers: Record<string, string>;
	} = $props();

	type Step =
		| { step: 'reviewing' }
		| {
				step: 'reviewed';
				review: Review;
				/** Why the review is shown again: the settings changed meanwhile, or a save with no answer wasn't made. */
				because?: 'changed' | 'not saved';
				failed?: FailedTestCall[];
		  }
		| { step: 'saving'; review: Review }
		| { step: 'finding out' }
		| { step: 'saved'; review: Review; hits: HitsWorkedOutAgain | null }
		| { step: 'found saved' }
		/** What went wrong, in lines. */
		| { step: 'failed'; said: string[] };

	let step = $state<Step>({ step: 'reviewing' });

	/** The edits reviewed, which a save sends as they were. */
	let edits: Edit[] = [];

	$effect(() => {
		if (open) untrack(() => void start());
	});

	/**
	 * The latest request asked for, so that what one asked for before gives,
	 * as a review closed meanwhile, shows nothing, and the dialog stops asking
	 * once it is gone.
	 */
	let latest = 0;
	onDestroy(() => latest++);

	/** How long the dialog waits before it asks again whether a save was made, in milliseconds, unless the browser is back online first. */
	const askAgainAfter = 3_000;

	/**
	 * Reviews the draft as it is. Made again, as once the user has signed in
	 * again, it reviews the draft as it is then.
	 */
	async function start(): Promise<void> {
		const asked = ++latest;
		edits = $state.snapshot(draft.edits);
		step = { step: 'reviewing' };
		const outcome = await reviewDraft(edits);
		if (asked !== latest) return;
		switch (outcome.kind) {
			case 'success':
				draft.errors = outcome.data.review.errors;
				step = { step: 'reviewed', review: outcome.data.review };
				break;
			case 'refusal':
				// The edits couldn't be read, which only a fault in the tool causes.
				step = failed(m.review_not_reviewed(), { kind: 'unexpected error' });
				break;
			case 'access refused':
				step = notAllowed(m.review_not_reviewed());
				break;
			default:
				if (isDetour(outcome)) return takeDetour(outcome, start);
				step = failed(m.review_not_reviewed(), outcome);
		}
	}

	/**
	 * Saves the draft, as the review confirmed. Made again with the same
	 * review, as once the user has signed in again, it sends the same edits.
	 * Where the sign-in had ended, the server refused the save before it
	 * saved anything, so it can be made again.
	 */
	async function confirm(review: Review): Promise<void> {
		const asked = ++latest;
		step = { step: 'saving', review };
		const outcome = await saveDraft(edits, review.fingerprint);
		if (asked !== latest) return;
		switch (outcome.kind) {
			case 'success': {
				const { saved } = outcome.data;
				if (saved.saved) {
					step = { step: 'saved', review: saved.review, hits: saved.hits };
					draft.discard();
				} else {
					draft.errors = saved.review.errors;
					step = {
						step: 'reviewed',
						review: saved.review,
						because: saved.because === 'changed' ? 'changed' : undefined,
						failed: saved.because === 'test-calls' ? saved.failed : undefined
					};
				}
				// The page shows the settings as they now are, where the draft holds no change.
				await reloadData();
				break;
			}
			case 'refusal':
				// The edits couldn't be read, which only a fault in the tool causes.
				step = failed(m.review_nothing_saved(), { kind: 'unexpected error' });
				break;
			case 'access refused':
				step = notAllowed(m.review_nothing_saved());
				break;
			case 'unexpected error':
				// The tool failed, but where, the page can't tell.
				step = failed(undefined, outcome);
				break;
			case 'no answer':
				await findOut();
				break;
			default:
				step = { step: 'reviewed', review };
				await takeDetour(outcome, () => confirm(review));
		}
	}

	/**
	 * Finds out whether the draft was saved, after a save that got no answer,
	 * asking the tool until it answers, a few seconds apart, or at once when
	 * the browser is back online. Made again, as once the user has signed in
	 * again, it asks again.
	 */
	async function findOut(): Promise<void> {
		const asked = ++latest;
		step = { step: 'finding out' };
		for (;;) {
			const outcome = await findOutWhetherSaved(edits);
			if (asked !== latest) return;
			switch (outcome.kind) {
				case 'success': {
					const found = outcome.data;
					// A save is still under way, which the tool waits for before it can tell.
					if ('underWay' in found) continue;
					if (found.saved) {
						step = { step: 'found saved' };
						draft.discard();
					} else {
						draft.errors = found.review.errors;
						step = { step: 'reviewed', review: found.review, because: 'not saved' };
					}
					await reloadData();
					return;
				}
				case 'no answer':
					await pause();
					if (asked !== latest) return;
					continue;
				case 'refusal':
					step = failed(m.review_cant_tell(), { kind: 'unexpected error' });
					return;
				case 'access refused':
				case 'unexpected error':
					step = failed(m.review_cant_tell(), outcome);
					return;
				default:
					return takeDetour(outcome, findOut);
			}
		}
	}

	/** What the dialog says of a failure: what came of it, where that is known, and what every page says of the failure, if any. */
	function failed(
		what: string | undefined,
		failure?: Parameters<typeof messageOf>[0]
	): Extract<Step, { step: 'failed' }> {
		return {
			step: 'failed',
			said: [...(what ? [what] : []), ...(failure ? [messageOf(failure)] : [])]
		};
	}

	/**
	 * What the dialog says where the user's role no longer lets them change
	 * the settings, as when they signed in again after it was changed: what
	 * came of it, and that the draft stays on the page, to copy from.
	 */
	function notAllowed(what: string): Extract<Step, { step: 'failed' }> {
		return { step: 'failed', said: [what, m.review_not_allowed()] };
	}

	/** Waits a few seconds before the tool is asked again, or until the browser is back online. */
	function pause(): Promise<void> {
		return new Promise((resolve) => {
			const done = () => {
				clearTimeout(timer);
				removeEventListener('online', done);
				resolve();
			};
			const timer = setTimeout(done, askAgainAfter);
			addEventListener('online', done);
		});
	}

	/** What is slow or costly, in words, without an ending. */
	function slow(review: Review): string[] {
		return [
			...review.testCalls.map(({ provider }) =>
				m.review_test_call({ provider: providers[provider] ?? provider })
			),
			...(review.recalculation
				? [m.review_recalculation({ count: review.recalculation.answers })]
				: [])
		];
	}

	/**
	 * A test call that failed, in words: the provider's error, as it gave it,
	 * or the tool's own failure, in the reader's language, and whether trying
	 * again may help.
	 */
	function testCallFailedInWords({ provider, error, own, retryable }: FailedTestCall): string {
		const said = m.review_test_call_failed({
			provider: providers[provider] ?? provider,
			error: own ? failureInWords(own) : error
		});
		const again = retryable ? m.review_test_call_may_help() : m.review_test_call_will_not_help();
		return `${said} ${again}`;
	}

	/** Whether a save is under way, or the dialog finding out whether one was made: until it knows, it stays open. */
	const saving = $derived(step.step === 'saving' || step.step === 'finding out');
	const id = $props.id();
</script>

<Dialog.Root
	bind:open={
		() => open,
		(opening) => {
			// A save under way runs to its end, so the dialog stays open until it
			// has, and until it knows whether one with no answer was made.
			if (!saving) open = opening;
		}
	}
>
	<Dialog.Content
		class="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl"
		showCloseButton={!saving}
	>
		<Dialog.Header>
			<Dialog.Title level={2} class="text-base">{m.review_and_save()}</Dialog.Title>
			<Dialog.Description class="text-secondary-foreground">
				{m.review_text()}
			</Dialog.Description>
		</Dialog.Header>

		<div class="flex flex-col gap-5" aria-live="polite">
			{#if step.step === 'reviewing'}
				<p class="flex items-center gap-2">
					<LoaderCircle class="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
					{m.review_working_out()}
				</p>
			{:else if step.step === 'failed'}
				<div class="flex flex-col gap-1 rounded-md border border-destructive px-3 py-2">
					{#each step.said as line (line)}
						<p class="text-destructive">{line}</p>
					{/each}
				</div>
			{:else if step.step === 'finding out'}
				<p class="flex items-center gap-2">
					<LoaderCircle
						class="size-4 shrink-0 animate-spin motion-reduce:animate-none"
						aria-hidden="true"
					/>
					{m.review_finding_out()}
				</p>
			{:else if step.step === 'found saved'}
				<p class="font-medium">{m.review_found_saved()}</p>
			{:else if step.step === 'saving'}
				<ul class="flex flex-col gap-1">
					{#each [m.review_saving(), ...slow(step.review)] as line (line)}
						<li class="flex items-center gap-2">
							<LoaderCircle
								class="size-4 animate-spin motion-reduce:animate-none"
								aria-hidden="true"
							/>
							{line}…
						</li>
					{/each}
				</ul>
			{:else if step.step === 'saved'}
				<p class="font-medium">{m.review_saved()}</p>
				{@render records(step.review, m.review_records_made())}
				{#if step.hits}
					{@render hits(step.hits)}
				{/if}
			{:else}
				{@const review = step.review}
				{#if step.because}
					<p class="rounded-md border border-input bg-muted px-3 py-2">
						{step.because === 'changed' ? m.review_changed() : m.review_not_saved()}
					</p>
				{/if}
				{#if step.failed}
					<section
						aria-labelledby="{id}-failed"
						class="flex flex-col gap-1 rounded-md border border-destructive px-3 py-2"
					>
						<h3 id="{id}-failed" class="font-medium text-destructive">
							{m.review_test_calls_failed()}
						</h3>
						<ul class="list-disc pl-5">
							{#each step.failed as failed (failed.provider)}
								<li>{testCallFailedInWords(failed)}</li>
							{/each}
						</ul>
					</section>
				{/if}
				{@render records(review, m.review_records())}
				{#if review.unrecorded.length > 0}
					<section aria-labelledby="{id}-unrecorded" class="flex flex-col gap-1">
						<h3 id="{id}-unrecorded" class="font-medium">{m.review_unrecorded()}</h3>
						<ul class="list-disc pl-5">
							{#each review.unrecorded as change, i (i)}
								<li>{unrecordedInWords(change, providers)}</li>
							{/each}
						</ul>
					</section>
				{/if}
				{#if slow(review).length > 0}
					<section aria-labelledby="{id}-slow" class="flex flex-col gap-1">
						<h3 id="{id}-slow" class="font-medium">{m.review_slow()}</h3>
						<ul class="list-disc pl-5">
							{#each slow(review) as line (line)}
								<li>{line}</li>
							{/each}
						</ul>
					</section>
				{/if}
				{#if review.callsAMonth.before.calls !== review.callsAMonth.after.calls}
					<p>
						{callsAMonthChanged(review.callsAMonth.before.calls, review.callsAMonth.after.calls)}
					</p>
				{/if}
				{#if review.notMade.length > 0}
					<section aria-labelledby="{id}-not-made" class="flex flex-col gap-1">
						<h3 id="{id}-not-made" class="font-medium">{m.review_not_made()}</h3>
						<ul class="list-disc pl-5">
							{#each review.notMade as notMade, i (i)}
								<li>{notMadeInWords(notMade, draft.held)}</li>
							{/each}
						</ul>
					</section>
				{/if}
				{#if review.errors.length > 0}
					<p class="rounded-md border border-destructive px-3 py-2 text-destructive">
						{m.review_errors({ count: review.errors.length })}
					</p>
				{/if}
			{/if}
		</div>

		<Dialog.Footer>
			{#if step.step === 'saved' || step.step === 'found saved' || step.step === 'failed'}
				<Dialog.Close>
					{#snippet child({ props })}
						<Button {...props}>{m.close()}</Button>
					{/snippet}
				</Dialog.Close>
			{:else}
				<Dialog.Close disabled={saving}>
					{#snippet child({ props })}
						<Button {...props} variant="outline">{m.cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button
					disabled={step.step !== 'reviewed' || step.review.errors.length > 0}
					onclick={() => step.step === 'reviewed' && confirm(step.review)}
				>
					{m.save()}
				</Button>
			{/if}
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>

{#snippet records(review: Review, title: string)}
	<section aria-labelledby="{id}-records" class="flex flex-col gap-1">
		<h3 id="{id}-records" class="font-medium">{title}</h3>
		{#if review.records.length > 0}
			<ul class="list-disc pl-5">
				{#each review.records as record, i (i)}
					<li>{changeInWords(record)}</li>
				{/each}
			</ul>
		{:else}
			<p class="text-secondary-foreground">{m.review_no_records()}</p>
		{/if}
	</section>
{/snippet}

{#snippet hits({ answers, trackedBrands }: HitsWorkedOutAgain)}
	<section aria-labelledby="{id}-hits" class="flex flex-col gap-2">
		<h3 id="{id}-hits" class="font-medium">{m.review_hits({ count: answers })}</h3>
		<Table.Root class="tabular-nums">
			<Table.Caption class="sr-only">{m.review_hits_caption()}</Table.Caption>
			<Table.Header>
				<Table.Row>
					<Table.Head rowspan={2} scope="col">{m.tracked_brand()}</Table.Head>
					<Table.Head colspan={2} scope="colgroup" class="text-center">
						{m.review_hits_mentioning()}
					</Table.Head>
					<Table.Head colspan={2} scope="colgroup" class="text-center">
						{m.review_hits_citing()}
					</Table.Head>
				</Table.Row>
				<Table.Row>
					<Table.Head scope="col" class="text-right">{m.before()}</Table.Head>
					<Table.Head scope="col" class="text-right">{m.after()}</Table.Head>
					<Table.Head scope="col" class="text-right">{m.before()}</Table.Head>
					<Table.Head scope="col" class="text-right">{m.after()}</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each trackedBrands as brand (brand.id)}
					<Table.Row>
						<Table.Head scope="row" class="font-normal">{brand.name}</Table.Head>
						<Table.Cell class="text-right">
							{brand.before ? formatNumber(brand.before.mentioning) : '–'}
						</Table.Cell>
						<Table.Cell class="text-right">{formatNumber(brand.after.mentioning)}</Table.Cell>
						<Table.Cell class="text-right">
							{brand.before ? formatNumber(brand.before.citing) : '–'}
						</Table.Cell>
						<Table.Cell class="text-right">{formatNumber(brand.after.citing)}</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	</section>
{/snippet}
