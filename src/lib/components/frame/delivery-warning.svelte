<script lang="ts">
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { resolve } from '$app/paths';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { connectsDestinations } from '#lib/destinations.ts';
	import { formatDateTime } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { DeliveryWarning } from '#lib/server/destinations.ts';
	import type { Role } from '#lib/server/installation.ts';

	/**
	 * The warning at the top of every page, to every user, while a
	 * destination has been failing for an hour or more, since the store
	 * behind it is the organisation's: one for each such destination, which
	 * names it, says since when, and that the data is waiting and nothing is
	 * lost. For administrators and integrators it links to Destinations,
	 * which shows the latest error. It never prints.
	 */
	let {
		warning,
		role
	}: {
		warning: DeliveryWarning | undefined;
		/** The role of the user signed in. */
		role: Role | undefined;
	} = $props();
</script>

{#if warning}
	<div class="mx-auto flex max-w-[1320px] flex-col gap-2 px-4 pt-4 print:hidden">
		{#each warning.failing as failing (failing.name)}
			<Alert.Root variant="destructive">
				<TriangleAlertIcon aria-hidden="true" />
				<Alert.Title>{m.delivery_warning_title({ name: failing.name })}</Alert.Title>
				<Alert.Description>
					<p>
						{m.delivery_warning_text({ time: formatDateTime(failing.since, warning.timeZone) })}
					</p>
					{#if connectsDestinations(role)}
						<p>
							<a href={resolve('/(tool)/destinations')}>{m.delivery_warning_link()}</a>
						</p>
					{/if}
				</Alert.Description>
			</Alert.Root>
		{/each}
	</div>
{/if}
