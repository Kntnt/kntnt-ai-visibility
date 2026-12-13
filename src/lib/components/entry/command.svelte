<script lang="ts">
	/** A command to run on the server, to copy as it stands. */
	let { command }: { command: string } = $props();
</script>

<pre class="rounded-md bg-muted p-3 text-xs break-all whitespace-pre-wrap"><code>{command}</code
	></pre>
