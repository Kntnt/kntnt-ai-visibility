<script lang="ts">
	import CheckIcon from '@lucide/svelte/icons/check';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import SearchIcon from '@lucide/svelte/icons/search';
	import { tick } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Popover from '#lib/components/ui/popover/index.js';
	import type { FilterOptions, GroupsChosen, OverviewChoice } from '#lib/overview/address.ts';
	import { startOf, toggledGroups } from '#lib/overview/filters.ts';
	import { showOverview } from '#lib/overview/show.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import QuestionStatus from './question-status.svelte';

	/**
	 * The questions whose answers count, chosen in a menu with two modes,
	 * which exclude each other. By groups has a set of checkboxes per
	 * grouping, each group with the number of its questions: within a
	 * grouping, a question in any group ticked counts; across groupings, it
	 * must be in all of them. One question is a search over the questions'
	 * texts and groups, whose list shows each question's groups and marks a
	 * paused or deleted one. The button reads "Questions: All", says how many
	 * groups are ticked, or gives the start of the question chosen.
	 */
	let { choice, options }: { choice: OverviewChoice; options: FilterOptions } = $props();

	const id = $props.id();

	/** How long the start of the question chosen on the button is, at most. */
	const questionOnButton = 34;

	let open = $state(false);

	/** The mode the menu shows, which changes no filter until something is chosen in it. */
	let mode: 'groups' | 'one' = $derived(
		choice.question !== undefined || options.groupings.length === 0 ? 'one' : 'groups'
	);

	// The groups ticked, which show those chosen, but change as soon as one
	// is ticked or unticked, before the page has followed.
	let ticked: GroupsChosen[] = $derived(choice.groups);

	const count = $derived(ticked.reduce((n, g) => n + g.groups.length, 0));
	const chosen = $derived(options.questions.find((q) => q.id === choice.question));

	const isTicked = (grouping: string, group: string) =>
		ticked.some((g) => g.grouping === grouping && g.groups.includes(group));

	/** Ticks or unticks the group, and shows the Overview of the groups then ticked, and of no one question. */
	function toggle(grouping: string, group: string) {
		ticked = toggledGroups(ticked, grouping, group, options);
		void showOverview({ ...choice, question: undefined, groups: ticked });
	}

	let search = $state('');
	let content: HTMLElement | null = $state(null);

	/** The questions whose text or groups hold what is searched for, ignoring case, in the order of the settings. */
	const matching = $derived.by(() => {
		const sought = search.trim().toLocaleLowerCase();
		return options.questions.filter(
			({ text, groups }) =>
				sought === '' ||
				[text, ...groups.map((g) => g.group)].some((t) => t.toLocaleLowerCase().includes(sought))
		);
	});

	/** The question in the list that the arrow keys have reached, and Enter chooses, if any. */
	let active: string | undefined = $state();

	const optionId = (questionId: string) => `${id}-question-${questionId}`;

	/** Chooses the one question, which leaves out the groups, and closes the menu. */
	function choose(questionId: string) {
		open = false;
		void showOverview({ ...choice, question: questionId, groups: [] });
	}

	/** Moves through the list with the arrow keys, and chooses the question reached with Enter. */
	async function onSearchKey(event: KeyboardEvent) {
		const at = matching.findIndex((q) => q.id === active);
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			if (matching.length === 0) return;
			const step = event.key === 'ArrowDown' ? 1 : -1;
			const next = at === -1 ? (step === 1 ? 0 : matching.length - 1) : at + step;
			active = matching[Math.max(0, Math.min(matching.length - 1, next))].id;
			await tick();
			document.getElementById(optionId(active))?.scrollIntoView({ block: 'nearest' });
		} else if (event.key === 'Enter' && active !== undefined && at !== -1) {
			event.preventDefault();
			choose(active);
		}
	}

	/** Shows the mode, with the search field ready in One question. */
	async function showMode(shown: typeof mode) {
		mode = shown;
		if (shown === 'one') {
			await tick();
			content?.querySelector('input')?.focus();
		}
	}

	/**
	 * On opening, the search starts afresh, and the focus goes to the first
	 * field of the mode shown: the search field, or the first checkbox.
	 */
	function onOpenAutoFocus(event: Event) {
		search = '';
		active = choice.question;
		const field = content?.querySelector('input');
		if (field) {
			event.preventDefault();
			field.focus();
		}
	}
</script>

<Popover.Root bind:open>
	<Popover.Trigger>
		{#snippet child({ props })}
			<Button {...props} variant="outline" class="max-w-full">
				<span class="truncate">
					{#if chosen !== undefined}
						{m.chip_question({ question: startOf(chosen.text, questionOnButton) })}
					{:else if count > 0}
						{m.questions_groups({ count })}
					{:else}
						{m.questions_all()}
					{/if}
				</span>
				<ChevronDownIcon aria-hidden="true" class="text-muted-foreground" />
			</Button>
		{/snippet}
	</Popover.Trigger>
	<Popover.Content
		bind:ref={content}
		align="start"
		aria-label={m.questions()}
		class="w-[min(35rem,calc(100vw-2rem))] gap-3 p-3"
		{onOpenAutoFocus}
	>
		<div
			role="group"
			aria-label={m.questions_mode()}
			class="inline-flex self-start overflow-hidden rounded-lg border border-input"
		>
			{#each [{ value: 'groups', label: m.questions_by_groups() }, { value: 'one', label: m.questions_one() }] as const as option (option.value)}
				<button
					type="button"
					aria-pressed={mode === option.value}
					class={cn(
						'h-8 cursor-pointer px-3 text-sm whitespace-nowrap not-first:border-l not-first:border-input',
						mode === option.value
							? 'bg-primary text-primary-foreground'
							: 'text-secondary-foreground hover:text-foreground'
					)}
					onclick={() => showMode(option.value)}
				>
					{option.label}
				</button>
			{/each}
		</div>

		{#if mode === 'groups'}
			{#if options.groupings.length === 0}
				<p class="text-muted-foreground">{m.no_groupings()}</p>
			{:else}
				{#each options.groupings as { grouping, groups } (grouping)}
					<fieldset class="flex flex-col gap-0.5">
						<legend class="mb-1 text-xs font-medium text-muted-foreground">{grouping}</legend>
						{#each groups as { group, questions } (group)}
							<label
								class="flex cursor-pointer items-center gap-2 rounded-sm px-1.5 py-1 hover:bg-muted"
							>
								<input
									type="checkbox"
									class="size-4 accent-primary"
									checked={isTicked(grouping, group)}
									onchange={() => toggle(grouping, group)}
								/>
								<span>{group}</span>
								<span class="text-xs text-muted-foreground">
									{m.group_questions({ count: questions })}
								</span>
							</label>
						{/each}
					</fieldset>
				{/each}
				<p class="max-w-80 border-t pt-2 text-xs text-muted-foreground">{m.groups_hint()}</p>
			{/if}
		{:else}
			<div class="relative">
				<SearchIcon
					aria-hidden="true"
					class="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
				/>
				<input
					bind:value={search}
					type="search"
					role="combobox"
					aria-expanded="true"
					aria-controls="{id}-questions"
					aria-autocomplete="list"
					aria-activedescendant={active === undefined || !matching.some((q) => q.id === active)
						? undefined
						: optionId(active)}
					aria-label={m.question_search()}
					placeholder={m.question_search()}
					autocomplete="off"
					class="h-9 w-full rounded-md border border-input bg-transparent pr-2.5 pl-8 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
					oninput={() => (active = matching[0]?.id)}
					onkeydown={onSearchKey}
				/>
			</div>
			<ul
				id="{id}-questions"
				role="listbox"
				aria-label={m.questions()}
				class="-mx-1 flex max-h-80 flex-col gap-0.5 overflow-y-auto"
				hidden={matching.length === 0}
			>
				{#each matching as question (question.id)}
					{@const isChosen = question.id === choice.question}
					<li
						id={optionId(question.id)}
						role="option"
						tabindex="-1"
						aria-selected={question.id === active}
						class={cn(
							'flex cursor-pointer items-start gap-2 rounded-md px-2.5 py-2',
							question.id === active ? 'bg-muted' : 'hover:bg-muted'
						)}
						onmousedown={(event) => event.preventDefault()}
						onclick={() => choose(question.id)}
						onkeydown={(event) => {
							if (event.key === 'Enter' || event.key === ' ') {
								event.preventDefault();
								choose(question.id);
							}
						}}
						onpointermove={() => (active = question.id)}
					>
						<span class="min-w-0 flex-1">
							<span class="block leading-snug">{question.text}</span>
							{#if question.groups.length > 0 || question.status !== 'active'}
								<span class="mt-1 flex flex-wrap gap-1">
									{#each question.groups as { grouping, group } (grouping)}
										<span
											class="rounded-full border border-input px-2 text-xs leading-5 whitespace-nowrap text-secondary-foreground"
										>
											{group}
										</span>
									{/each}
									<QuestionStatus status={question.status} />
								</span>
							{/if}
						</span>
						{#if isChosen}
							<CheckIcon aria-hidden="true" class="mt-0.5 size-4 shrink-0 text-ring" />
							<span class="sr-only">, {m.question_chosen()}</span>
						{/if}
					</li>
				{/each}
			</ul>
			{#if matching.length === 0}
				<p class="px-1 text-muted-foreground">{m.question_no_match()}</p>
			{/if}
		{/if}
	</Popover.Content>
</Popover.Root>
