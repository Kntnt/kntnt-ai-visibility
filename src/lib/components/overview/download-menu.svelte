<script lang="ts">
	import DownloadIcon from '@lucide/svelte/icons/download';
	import { toast } from 'svelte-sonner';
	import { resolve } from '$app/paths';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import {
		downloadQuery,
		exportFileNames,
		exportFiles,
		exportFormats,
		type ExportFormat
	} from '#lib/exports.ts';
	import { fetchFile, treat } from '#lib/outcome.ts';
	import type { OverviewChoice } from '#lib/overview/address.ts';
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * The Download menu, beside Print: each file of the exports, in each of
	 * its formats, for the period, comparison and filters that the Overview
	 * shows. Choosing one downloads it. A file as CSV or JSON is a link, which
	 * the browser downloads as the server streams it. An Excel file is made
	 * as a whole before it is sent, and may be refused, so it is fetched,
	 * with a toast while it is made, and then saved, or the toast says why
	 * it was refused, or what came of it otherwise, as with every request of
	 * a page's own, where the sign-in has ended, fetched once the user has
	 * signed in again. Like every button, the menu isn't printed.
	 */
	let { choice }: { choice: OverviewChoice } = $props();

	const formatNames: Record<ExportFormat, () => string> = {
		csv: m.download_csv,
		xlsx: m.download_excel,
		json: m.download_json
	};

	/** How long an Excel file may take to make and to come, in milliseconds. */
	const excelLimit = 10 * 60_000;

	/**
	 * Fetches the file from the address, and saves it under the name the
	 * server gives it; or, where the server refuses it, says why in a toast,
	 * which says while it is being made that it is.
	 */
	async function fetchAndSave(address: string) {
		const making = toast.loading(m.download_making());
		const outcome = await fetchFile(address, excelLimit);
		switch (outcome.kind) {
			case 'success':
				save(outcome.data.file, outcome.data.name ?? 'download.xlsx');
				toast.dismiss(making);
				break;
			case 'refusal':
				// Too large for Excel, as 422 says, with the message that says what
				// to choose instead; or another refusal, such as of a group removed
				// since the page was loaded.
				toast(outcome.status === 422 ? outcome.data.message : m.download_failed(), {
					id: making
				});
				break;
			default:
				toast.dismiss(making);
				await treat(outcome, m.download_failed(), () => fetchAndSave(address));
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
				<DropdownMenu.GroupHeading>{exportFileNames[file]()}</DropdownMenu.GroupHeading>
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
