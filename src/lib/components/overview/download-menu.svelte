<script lang="ts">
	import DownloadIcon from '@lucide/svelte/icons/download';
	import { toast } from 'svelte-sonner';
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
	 * shows. Choosing one downloads it. A file as CSV or JSON is a link, which
	 * the browser downloads as the server streams it. An Excel file is made
	 * as a whole before it is sent, and may be refused, so it is fetched,
	 * with a toast while it is made, and then saved, or the toast says why
	 * it was refused. Like every button, the menu isn't printed.
	 */
	let { choice }: { choice: OverviewChoice } = $props();

	const fileNames: Record<ExportFile, () => string> = {
		answers: m.download_answers,
		figures: m.download_figures,
		'daily-counts': m.download_daily_counts
	};
	const formatNames: Record<ExportFormat, () => string> = {
		csv: m.download_csv,
		xlsx: m.download_excel,
		json: m.download_json
	};

	/**
	 * Fetches the file from the address, and saves it under the name the
	 * server gives it; or, where the server refuses it, says why in a toast,
	 * which says while it is being made that it is.
	 */
	async function fetchAndSave(address: string) {
		const making = toast.loading(m.download_making());
		try {
			const response = await fetch(address);
			// A redirect, as to sign-in, leads to a page and not to the file.
			if (!response.ok || response.redirected) {
				const refusal =
					response.status === 422
						? ((await response.json()) as { message?: string }).message
						: undefined;
				toast(refusal ?? m.download_failed(), { id: making });
				return;
			}
			const disposition = response.headers.get('content-disposition') ?? '';
			const name = /filename="([^"]+)"/.exec(disposition)?.[1] ?? 'download.xlsx';
			save(await response.blob(), name);
			toast.dismiss(making);
		} catch {
			toast(m.download_failed(), { id: making });
		}
	}

	/** Saves the file under the name, as a link to it with the name would. */
	function save(file: Blob, name: string) {
		const address = URL.createObjectURL(file);
		const link = document.createElement('a');
		link.href = address;
		link.download = name;
		document.body.append(link);
		link.click();
		link.remove();
		// Once the browser has surely begun to save it.
		setTimeout(() => URL.revokeObjectURL(address), 60_000);
	}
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
					{#if format === 'xlsx'}
						<DropdownMenu.Item
							onSelect={() =>
								fetchAndSave(resolve(`/(tool)/download${downloadQuery(choice, file, format)}`))}
						>
							{formatNames[format]()}
						</DropdownMenu.Item>
					{:else}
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
					{/if}
				{/each}
			</DropdownMenu.Group>
		{/each}
	</DropdownMenu.Content>
</DropdownMenu.Root>
