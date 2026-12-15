<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { formatDate } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { ListedDestination } from '#lib/server/destinations.ts';

	/** What the action that sends everything again gives when it refuses the day. */
	interface Refused {
		sendingAgain?: { error: string };
		gone?: boolean;
	}

	/**
	 * The dialog that sends everything to a destination again from a day,
	 * which sets its progress back to the day: no earlier than the first day
	 * with an answer, and no later than its next day, so that nothing is
	 * skipped. It starts at the destination's first day. A day refused shows
	 * why at its field; a day taken says so in a toast.
	 */
	let {
		open = $bindable(false),
		destination,
		firstAnswer
	}: {
		open?: boolean;
		destination: ListedDestination | undefined;
		/** The first day with an answer, the earliest day to send again from. */
		firstAnswer: string | null;
	} = $props();

	const id = $props.id();

	/** Why the day sent was refused, which its field shows. */
	let error = $state<string>();

	$effect(() => {
		if (open) error = undefined;
	});

	/** The earliest and the latest day to send again from, and the day the field starts at. */
	const earliest = $derived(destination && (firstAnswer ?? destination.nextDay));
	const latest = $derived(destination?.nextDay);
	const initial = $derived.by(() => {
		if (!destination || !earliest || !latest) return '';
		const { firstDay } = destination;
		return firstDay < earliest ? earliest : firstDay > latest ? latest : firstDay;
	});

	const sending: SubmitFunction = () => {
		const name = destination?.name ?? '';
		return async ({ result, update }) => {
			if (result.type === 'failure') {
				const refused = result.data as Refused | undefined;
				if (refused?.sendingAgain) {
					error = refused.sendingAgain.error;
					return;
				}
				open = false;
				await update();
				toast(m.destination_gone());
				return;
			}
			if (result.type !== 'success') return update();
			open = false;
			await update();
			toast(m.sent_again({ name, day: formatDate(String(result.data?.sentAgain ?? '')) }));
		};
	};
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-lg">
		{#if destination && earliest && latest}
			<Dialog.Header>
				<Dialog.Title level={2} class="text-base">
					{m.send_again_title({ name: destination.name })}
				</Dialog.Title>
				<Dialog.Description class="text-secondary-foreground">
					{m.send_again_text()}
				</Dialog.Description>
			</Dialog.Header>
			<form
				method="POST"
				action="?/sendAgain"
				novalidate
				use:enhance={sending}
				class="flex flex-col gap-6"
			>
				<input type="hidden" name="destination" value={destination.id} />
				<Field.Field data-invalid={error ? true : undefined}>
					<Field.Label for="{id}-day">{m.send_again_day()}</Field.Label>
					<Input
						id="{id}-day"
						name="day"
						type="date"
						class="w-fit"
						min={earliest}
						max={latest}
						value={initial}
						aria-invalid={error ? true : undefined}
						aria-describedby={error ? `${id}-help ${id}-error` : `${id}-help`}
					/>
					<Field.Description id="{id}-help" class="text-secondary-foreground">
						{m.send_again_day_help({ first: formatDate(earliest), next: formatDate(latest) })}
					</Field.Description>
					{#if error}
						<Field.Error id="{id}-error">{error}</Field.Error>
					{/if}
				</Field.Field>
				<Dialog.Footer>
					<Dialog.Close>
						{#snippet child({ props })}
							<Button {...props} variant="outline">{m.cancel()}</Button>
						{/snippet}
					</Dialog.Close>
					<Button type="submit">{m.send_again_submit()}</Button>
				</Dialog.Footer>
			</form>
		{/if}
	</Dialog.Content>
</Dialog.Root>
