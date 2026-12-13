<script lang="ts">
	import { applyAction, deserialize } from '$app/forms';
	import { tick, untrack } from 'svelte';
	import XIcon from '@lucide/svelte/icons/x';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import { formatNumber } from '#lib/format.ts';
	import type { OverviewQuery } from '#lib/overview/address.ts';
	import {
		answersAction,
		answersForm,
		answersPerPage,
		type AnswerShown,
		type AnswersShown,
		type OpenedFigure
	} from '#lib/overview/answers.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { Metric } from '#lib/server/metrics.ts';
	import AnswerItem from './answer-item.svelte';

	/**
	 * The side sheet of the answers behind a figure: a modal dialog from the
	 * right, over the dimmed page, that says what picked the answers, and
	 * lists them newest first, a page at a time, each opening in place. The focus
	 * moves to its close button, and back to what opened it when it closes.
	 * It shows while `opened` holds a figure, and closing it clears it.
	 */
	let {
		opened = $bindable(),
		query,
		timeZone
	}: {
		opened: OpenedFigure | undefined;
		/** The query string of the period and filters that the figure is worked out for. */
		query: OverviewQuery;
		/** The organisation's time zone, which the times of the answers are written in. */
		timeZone: string;
	} = $props();

	/** The figure shown, which stays while the sheet closes, with the answers loaded so far. */
	let shown: { figure: OpenedFigure; count: number; answers: AnswerShown[] } | undefined =
		$state.raw();
	let loading = $state(false);
	let failed = $state(false);
	/** The latest request, so that the answers of an earlier figure never show for a later one. */
	let latest = 0;
	let closeButton: HTMLButtonElement | null = $state(null);
	let list: HTMLOListElement | null = $state(null);

	$effect(() => {
		const figure = opened;
		if (figure === undefined) return;
		untrack(() => {
			shown = { figure, count: figure.count, answers: [] };
			void load(1);
		});
	});

	const titles: Record<Metric, (inputs: { brand: string }) => string> = {
		exposure: m.sheet_title_exposure,
		mention: m.sheet_title_mention,
		citation: m.sheet_title_citation
	};
	const metricNames: Record<Metric, () => string> = {
		exposure: m.exposure_rate,
		mention: m.mention_rate,
		citation: m.citation_rate
	};

	/** Loads a page of the answers, and adds them to those shown, leaving out any shown already. */
	async function load(page: number): Promise<boolean> {
		const request = ++latest;
		const { figure } = shown!;
		loading = true;
		failed = false;
		try {
			const response = await fetch(answersAction(query), {
				method: 'POST',
				body: answersForm(figure, page),
				headers: { accept: 'application/json', 'x-sveltekit-action': 'true' }
			});
			// As an object type, which an action's data must be, rather than an interface.
			const result = deserialize<Pick<AnswersShown, keyof AnswersShown>, undefined>(
				await response.text()
			);
			if (request !== latest) return false;
			if (result.type === 'success' && result.data) {
				const known = new Set(shown!.answers.map((a) => a.id));
				shown = {
					figure,
					count: result.data.count,
					answers: [...shown!.answers, ...result.data.answers.filter((a) => !known.has(a.id))]
				};
				return true;
			}
			// A session that has ended sends the page to sign-in.
			if (result.type === 'redirect') await applyAction(result);
			else failed = true;
		} catch {
			if (request === latest) failed = true;
		} finally {
			if (request === latest) loading = false;
		}
		return false;
	}

	/** Loads the next page, and moves the focus to the first answer of it. */
	async function showMore() {
		const before = shown!.answers.length;
		if (!(await load(Math.floor(before / answersPerPage) + 1))) return;
		await tick();
		list?.querySelectorAll<HTMLElement>(':scope > li > details > summary')[before]?.focus();
	}

	const remaining = $derived(shown ? shown.count - shown.answers.length : 0);
</script>

<Sheet.Root
	open={opened !== undefined}
	onOpenChange={(open) => {
		if (!open) opened = undefined;
	}}
>
	<Sheet.Content
		side="right"
		showCloseButton={false}
		class="gap-0 overflow-y-auto bg-background p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-[780px]"
		onOpenAutoFocus={(event: Event) => {
			event.preventDefault();
			closeButton?.focus();
		}}
		onCloseAutoFocus={(event: Event) => {
			event.preventDefault();
			shown?.figure.opener.focus();
		}}
	>
		{#if shown}
			{@const { figure } = shown}
			<header class="sticky top-0 z-10 border-b bg-background px-5 pt-4 pb-3 sm:px-6">
				<div class="flex items-start justify-between gap-3">
					<div class="flex min-w-0 flex-col gap-1">
						<Sheet.Description class="text-sm text-secondary-foreground">
							{m.sheet_line({
								metric: metricNames[figure.metric](),
								answers: m.answers({ count: shown.count })
							})}
						</Sheet.Description>
						<Sheet.Title level={2} class="text-xl font-semibold tracking-tight">
							{figure.figure === 'basis'
								? m.sheet_title_basis()
								: titles[figure.metric]({ brand: figure.brand })}
						</Sheet.Title>
					</div>
					<Sheet.Close>
						{#snippet child({ props })}
							<Button
								{...props}
								bind:ref={closeButton}
								variant="ghost"
								size="icon-sm"
								class="shrink-0"
							>
								<XIcon aria-hidden="true" />
								<span class="sr-only">{m.close()}</span>
							</Button>
						{/snippet}
					</Sheet.Close>
				</div>
				<ul aria-label={m.sheet_picked()} class="mt-2.5 flex flex-wrap gap-1.5">
					{#each figure.pills as pill, i (i)}
						<li
							class="rounded-full border border-input px-2.5 py-0.5 text-xs text-secondary-foreground"
						>
							{pill}
						</li>
					{/each}
				</ul>
			</header>

			<div class="px-5 py-4 sm:px-6">
				<ol bind:this={list} aria-label={m.sheet_answers()} class="flex flex-col gap-2">
					{#each shown.answers as answer (answer.id)}
						<AnswerItem {answer} {timeZone} />
					{/each}
				</ol>
				{#if failed}
					<p role="alert" class="mt-3 flex flex-wrap items-center gap-3 text-sm">
						{m.sheet_failed()}
						<Button
							variant="outline"
							size="sm"
							onclick={() => load(Math.floor(shown!.answers.length / answersPerPage) + 1)}
						>
							{m.try_again()}
						</Button>
					</p>
				{:else if loading}
					<p role="status" class="mt-3 text-sm text-muted-foreground">{m.sheet_loading()}</p>
				{:else if remaining > 0}
					<Button variant="outline" class="mt-3" onclick={showMore}>
						{m.show_more({
							count: formatNumber(Math.min(answersPerPage, remaining)),
							remaining: formatNumber(remaining)
						})}
					</Button>
				{/if}
			</div>
		{/if}
	</Sheet.Content>
</Sheet.Root>
