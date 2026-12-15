<script lang="ts">
	import DownloadIcon from '@lucide/svelte/icons/download';
	import { resolve } from '$app/paths';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import {
		downloadQuery,
		exportFiles,
		exportFormats,
		type ExportFile,
		type ExportFormat
	} from '#lib/exports.ts';
	import type { OverviewChoice } from '#lib/overview/address.ts';
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * The Download menu, beside Print: each file of the exports, in each of
	 * its formats, for the period, comparison and filters that the Overview
	 * shows. Choosing one downloads it. Like every button, it isn't printed.
	 */
	let { choice }: { choice: OverviewChoice } = $props();

	const fileNames: Record<ExportFile, () => string> = {
		answers: m.download_answers,
		figures: m.download_figures,
		'daily-counts': m.download_daily_counts
	};
	const formatNames: Record<ExportFormat, () => string> = { csv: m.download_csv };
</script>

<DropdownMenu.Root>
	<DropdownMenu.Trigger>
		{#snippet child({ props })}
			<Button {...props} variant="outline">
				<DownloadIcon aria-hidden="true" />
				{m.download()}
			</Button>
		{/snippet}
	</DropdownMenu.Trigger>
	<DropdownMenu.Content align="end" class="w-48">
		{#each exportFiles as file (file)}
			<DropdownMenu.Group>
				<DropdownMenu.GroupHeading>{fileNames[file]()}</DropdownMenu.GroupHeading>
				{#each exportFormats as format (format)}
					<DropdownMenu.Item>
						{#snippet child({ props })}
							<a
								{...props}
								href={resolve(`/(tool)/download${downloadQuery(choice, file, format)}`)}
								download
							>
								{formatNames[format]()}
							</a>
						{/snippet}
					</DropdownMenu.Item>
				{/each}
			</DropdownMenu.Group>
		{/each}
	</DropdownMenu.Content>
</DropdownMenu.Root>
