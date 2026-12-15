<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { enhance, type SubmitFunction } from '$app/forms';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { Role } from '#lib/server/installation.ts';

	/**
	 * The select of a user's role, in their row of the users' table. Choosing
	 * another role changes it at once, with a toast. Where the server refuses
	 * the change, as for the organisation's last administrator, the select goes
	 * back to the role the user has, and the toast says why.
	 */
	let { user }: { user: { id: string; name: string; role: Role } } = $props();

	/** The role that the select shows: the user's, until another is chosen. */
	let chosen = $derived(user.role);
	let form: HTMLFormElement;

	/** Each role's name. */
	const names: Record<Role, () => string> = {
		administrator: m.role_administrator,
		integrator: m.role_integrator,
		observer: m.role_observer
	};

	/** What the toast says once a user has been given the role. */
	const given: Record<Role, (inputs: { name: string }) => string> = {
		administrator: m.now_administrator,
		integrator: m.now_integrator,
		observer: m.now_observer
	};

	const changing: SubmitFunction = () => {
		const { name } = user;
		const role = chosen;
		return async ({ result, update }) => {
			if (result.type === 'success' || result.type === 'redirect') {
				toast(given[role]({ name }));
			} else if (result.type === 'failure') {
				chosen = user.role;
				toast(result.data?.lastAdministrator ? m.last_administrator() : m.user_gone());
			}
			await update();
		};
	};
</script>

<form bind:this={form} method="POST" action="?/role" use:enhance={changing}>
	<input type="hidden" name="user" value={user.id} />
	<NativeSelect.Root
		name="role"
		size="sm"
		bind:value={chosen}
		aria-label={m.role_of({ name: user.name })}
		onchange={() => form.requestSubmit()}
	>
		<NativeSelect.Option value="administrator">{names.administrator()}</NativeSelect.Option>
		<NativeSelect.Option value="integrator">{names.integrator()}</NativeSelect.Option>
		<NativeSelect.Option value="observer">{names.observer()}</NativeSelect.Option>
	</NativeSelect.Root>
	<!-- On paper, where the select leaves itself out, the role is text. -->
	<span class="hidden print:inline">{names[chosen]()}</span>
</form>
