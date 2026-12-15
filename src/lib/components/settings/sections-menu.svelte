<script lang="ts">
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import { m } from '#lib/paraglide/messages.js';
	import { sections, type Section } from '#lib/settings/sections.ts';

	/**
	 * The menu of Settings' sections, by their headings, at the side of the
	 * section shown, or above it on a narrow screen: a link to each, to its
	 * fragment of the address, the one shown marked as current. A link to a
	 * fragment is no navigation, so choosing a section loads nothing and asks
	 * nothing, and the draft stays. A section that holds changes not saved is
	 * marked with a dot, and one with an error at a field with a sign, which
	 * describe its link. On paper, where every section prints, it leaves
	 * itself out.
	 */
	let {
		chosen,
		changed,
		withErrors,
		class: className
	}: {
		chosen: Section;
		/** The sections that hold changes not saved. */
		changed: ReadonlySet<Section>;
		/** The sections with an error at a field. */
		withErrors: ReadonlySet<Section>;
		class?: string;
	} = $props();

	/** Each section's heading. */
	const titles: Record<Section, () => string> = {
		organisation: m.organisation,
		schedule: m.schedule,
		providers: m.providers,
		'tracked-brands': m.tracked_brands,
		questions: m.questions,
		groupings: m.groupings,
		users: m.users
	};

	const id = $props.id();

	/** The ids of what describes a section's link: its marks, in words. */
	const describedBy = (section: Section) =>
		[changed.has(section) && `${id}-changed`, withErrors.has(section) && `${id}-errors`]
			.filter(Boolean)
			.join(' ') || undefined;
</script>

<nav aria-label={m.settings_sections()} class={['print:hidden', className]}>
	<ul class="flex flex-wrap gap-x-1 gap-y-2 lg:flex-col lg:gap-1">
		{#each sections as section (section)}
			<li>
				<a
					href="#{section}"
					aria-current={section === chosen ? 'page' : undefined}
					aria-describedby={describedBy(section)}
					class="flex items-center gap-2 border-b-2 border-transparent px-3 py-1.5 text-sm font-medium text-secondary-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 aria-[current=page]:border-foreground aria-[current=page]:text-foreground lg:border-b-0 lg:border-l-2"
				>
					{titles[section]()}
					{#if changed.has(section) || withErrors.has(section)}
						<span aria-hidden="true" class="flex items-center gap-1 lg:ml-auto">
							{#if changed.has(section)}
								<span class="size-2 rounded-full bg-up"></span>
							{/if}
							{#if withErrors.has(section)}
								<CircleAlertIcon class="size-4 text-destructive" />
							{/if}
						</span>
					{/if}
				</a>
			</li>
		{/each}
	</ul>
	<span id="{id}-changed" hidden>{m.settings_section_changed()}</span>
	<span id="{id}-errors" hidden>{m.settings_section_errors()}</span>
</nav>
