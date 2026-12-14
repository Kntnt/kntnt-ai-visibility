<script lang="ts">
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import { Command as CommandPrimitive } from 'bits-ui';
	import { tick } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Command from '#lib/components/ui/command/index.js';
	import * as Popover from '#lib/components/ui/popover/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import type { FilterOptions, GroupsChosen, OverviewChoice } from '#lib/overview/address.ts';
	import type { Group } from '#lib/server/metrics.ts';
	import { isChosen, startOf, toggledGroups } from '#lib/overview/filters.ts';
	import { showOverview } from '#lib/overview/show.ts';
	import { m } from '#lib/paraglide/messages.js';
	import QuestionStatus from './question-status.svelte';
	import { switchItem } from './switch.ts';

	/**
	 * The questions whose answers count, chosen in a menu with two modes,
	 * which exclude each other. By groups has a set of checkboxes per
	 * grouping, each group with the number of its questions: within a
	 * grouping, a question in any group ticked counts; across groupings, it
	 * must be in all of them. One question is a search over the questions'
	 * texts and groups, whose list shows each question's groups and marks a
	 * paused or archived one. The button reads "Questions: All", says how many
	 * groups are ticked, or gives the start of the question chosen.
	 */
	let { choice, options }: { choice: OverviewChoice; options: FilterOptions } = $props();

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

	/** Ticks or unticks the group, and shows the Overview of the groups then ticked, and of no one question. */
	function toggle(group: Group) {
		ticked = toggledGroups(ticked, group, options);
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

	/**
	 * The question in the list that the arrow keys or the pointer have
	 * reached, and Enter chooses, by its id; the command component keeps it.
	 */
	let active = $state('');

	/** Chooses the one question, which leaves out the groups, and closes the menu. */
	function choose(questionId: string) {
		open = false;
		void showOverview({ ...choice, question: questionId, groups: [] });
	}

	/** Shows the mode, with the search field ready in One question. A mode is never unchosen. */
	async function showMode(shown: string) {
		if (shown !== 'groups' && shown !== 'one') return;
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
		active = choice.question ?? '';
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
		<ToggleGroup.Root
			type="single"
			variant="outline"
			aria-label={m.questions_mode()}
			class="self-start"
			bind:value={() => mode, showMode}
		>
			<ToggleGroup.Item value="groups" class={switchItem}>
				{m.questions_by_groups()}
			</ToggleGroup.Item>
			<ToggleGroup.Item value="one" class={switchItem}>{m.questions_one()}</ToggleGroup.Item>
		</ToggleGroup.Root>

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
									checked={isChosen(ticked, { grouping, group })}
									onchange={() => toggle({ grouping, group })}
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
			<Command.Root
				shouldFilter={false}
				label={m.question_search()}
				bind:value={active}
				class="gap-1 bg-transparent p-0"
			>
				<Command.Input bind:value={search} placeholder={m.question_search()} />
				<Command.List
					aria-label={m.questions()}
					class="-mx-1 max-h-80"
					hidden={matching.length === 0}
				>
					<!-- The viewport lets the search field name the list and the question reached. -->
					<CommandPrimitive.Viewport>
						{#each matching as question (question.id)}
							{@const isChosen = question.id === choice.question}
							<Command.Item
								value={question.id}
								data-checked={isChosen}
								class="items-start rounded-md px-2.5 py-2 text-base"
								onSelect={() => choose(question.id)}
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
									<span class="sr-only">, {m.question_chosen()}</span>
								{/if}
							</Command.Item>
						{/each}
					</CommandPrimitive.Viewport>
				</Command.List>
				<Command.Empty class="px-1 py-0 text-left text-base text-muted-foreground">
					{m.question_no_match()}
				</Command.Empty>
			</Command.Root>
		{/if}
	</Popover.Content>
</Popover.Root>
