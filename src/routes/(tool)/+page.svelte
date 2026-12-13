<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
</script>

<svelte:head>
	<title>{m.page_title({ page: m.overview() })}</title>
</svelte:head>

<!-- The Overview, which shows the metrics once they come to it. -->
<h1 class="text-2xl font-semibold">{m.overview()}</h1>
