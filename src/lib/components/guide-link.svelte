<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLAnchorAttributes } from 'svelte/elements';
	import { guideAddress, type Place } from '#lib/guides.ts';

	/**
	 * A link to a place in a guide, outside the tool, as it is for the release
	 * whose version it is given. Its other attributes go on the link, such as
	 * a menu item's, or `target` to open the guide in a tab of its own.
	 */
	let {
		place,
		version,
		children,
		...attributes
	}: { place: Place; version: string; children: Snippet } & Omit<HTMLAnchorAttributes, 'href'> =
		$props();
</script>

<!-- eslint-disable svelte/no-navigation-without-resolve -- the guide, outside the tool -->
<a {...attributes} href={guideAddress(place, version)}>{@render children()}</a>
<!-- eslint-enable svelte/no-navigation-without-resolve -->
