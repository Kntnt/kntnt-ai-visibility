<script lang="ts">
	import { tick } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import { limitTime, outcomeOfAction, timeLimits, treat } from '#lib/outcome.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { Role } from '#lib/server/installation.ts';
	import { noAnswerToUsersForm, showDone } from '#lib/settings/users-forms.ts';

	/**
	 * The select of a user's role, in their row of the users' table. Choosing
	 * another role changes it at once, with a toast, which only a change made
	 * gives. An administrator who demotes themselves goes to the Overview,
	 * since Settings is no longer theirs. Where the server refuses the change,
	 * as for the organisation's last administrator, or it fails, the select
	 * goes back to the role the user has, and the toast says why. Where the
	 * sign-in has ended, the role chosen is asked for again once the
	 * administrator has signed in again.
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

	const changing: SubmitFunction = ({ controller }) => {
		const { name } = user;
		const role = chosen;
		const lift = limitTime(controller, timeLimits.usersForm);
		return async ({ result, update, formElement }) => {
			lift();
			const outcome = outcomeOfAction<
				{ changed: true; demotedThemselves: boolean },
				{ lastAdministrator?: true }
			>(result);
			switch (outcome.kind) {
				case 'success':
					toast(given[role]({ name }));
					if (outcome.data.demotedThemselves) await goto(resolve('/(tool)'));
					else await showDone(update);
					break;
				case 'refusal':
					chosen = user.role;
					toast(outcome.data.lastAdministrator ? m.last_administrator() : m.user_gone());
					await update();
					break;
				case 'no answer':
					await noAnswerToUsersForm(m.role_change_no_answer({ name }));
					chosen = user.role;
					break;
				default:
					// Never a change made, such as where the sign-in has ended.
					chosen = user.role;
					await treat(outcome, m.role_change_failed({ name }), async () => {
						chosen = role;
						await tick();
						formElement.requestSubmit();
					});
			}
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
