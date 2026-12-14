<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import type { HeldDomain } from '../../../worker/settings/edits.ts';

	/**
	 * A tracked brand's domains, in its card in the Tracked brands section:
	 * each domain with the pattern that decides which links to it count as
	 * citations. They are shown here, and not yet changed in the draft.
	 */
	let { domains }: { domains: HeldDomain[] } = $props();

	const id = $props.id();
</script>

<div class="flex flex-col gap-2">
	<span {id} class="text-sm leading-snug font-medium">{m.domains()}</span>
	{#if domains.length > 0}
		<ul aria-labelledby={id} class="flex flex-col gap-1">
			{#each domains as domain (domain.id)}
				<li class="flex flex-wrap items-baseline gap-x-3">
					<span>{domain.name}</span>
					<code class="text-xs break-all text-muted-foreground">{domain.pattern}</code>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="text-sm text-muted-foreground">{m.domains_none()}</p>
	{/if}
</div>
