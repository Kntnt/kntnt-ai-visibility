<script lang="ts">
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { toast } from 'svelte-sonner';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { page } from '$app/state';
	import FormField from '#lib/components/entry/form-field.svelte';
	import DraftBar from '#lib/components/settings/draft-bar.svelte';
	import GroupingsSection from '#lib/components/settings/groupings-section.svelte';
	import LeaveGuard from '#lib/components/settings/leave-guard.svelte';
	import OrganisationSection from '#lib/components/settings/organisation-section.svelte';
	import PasswordLinkDialog from '#lib/components/settings/password-link-dialog.svelte';
	import ProvidersSection from '#lib/components/settings/providers-section.svelte';
	import QuestionsSection from '#lib/components/settings/questions-section.svelte';
	import RemoveDialog from '#lib/components/settings/remove-dialog.svelte';
	import RoleSelect from '#lib/components/settings/role-select.svelte';
	import ScheduleSection from '#lib/components/settings/schedule-section.svelte';
	import SectionsMenu from '#lib/components/settings/sections-menu.svelte';
	import TrackedBrandsSection from '#lib/components/settings/tracked-brands-section.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import * as Tooltip from '#lib/components/ui/tooltip/index.js';
	import { limitTime, outcomeOfAction, timeLimits, treat } from '#lib/outcome.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { Draft, provideDraft } from '#lib/settings/draft.svelte.ts';
	import {
		changedSections,
		sectionOf,
		sectionsWithErrors,
		type Section
	} from '#lib/settings/sections.ts';
	import { noAnswerToUsersForm, showDone } from '#lib/settings/users-forms.ts';
	import type { GivenLink } from './+page.server.ts';
	import type { PageProps } from './$types';

	/**
	 * Settings, for administrators. Its sections of the settings change them
	 * as a draft, which the bar at the foot of the window counts, and saves
	 * together after a review (ADR 0003). Each section is a component that
	 * puts its edits in the draft, which it finds by `useDraft()`. The users,
	 * outside the draft, are changed at once: who they are, with their roles,
	 * which can be changed, and whether they await a password, a new password
	 * link for any of them, and a form for adding one.
	 *
	 * It shows one section at a time, the one that the menu at its side
	 * chooses, as the address's fragment keeps it. The others stay on the
	 * page, hidden, so that what is typed in them, and their own state, stays
	 * as they are switched between; and on paper, every section prints.
	 */
	let { data, form }: PageProps = $props();

	const chosen = $derived(sectionOf(page.url.hash));

	/** The classes of a section's place: shown while it is chosen, and always on paper. */
	const shown = (section: Section) => [
		'flex-col gap-6',
		section === chosen ? 'flex' : 'hidden print:flex'
	];

	const draft = provideDraft(
		new Draft(
			() => data.settings,
			() => Object.keys(data.providers)
		)
	);

	/** The link that the dialog shows, and whether it is open. */
	let given = $state<GivenLink>();
	let showing = $state(false);

	/**
	 * How many administrators the organisation has. It keeps at least one, so
	 * the last can't be removed.
	 */
	const administrators = $derived(
		data.users.filter((user) => user.role === 'administrator').length
	);
	const removeButton =
		'text-destructive hover:text-destructive aria-disabled:cursor-not-allowed aria-disabled:opacity-50';

	/** The user whom the dialog asks about removing, and whether it is open. */
	let removing = $state<{ id: string; name: string }>();
	let confirming = $state(false);

	/** Shows the link that an action gives, once the page has the users as they now are. */
	function show(link: GivenLink) {
		given = link;
		showing = true;
	}

	// The users forms say what failed where the administrator is, with the
	// reference of an unexpected error, and leave the page and its draft as
	// they are; where no answer came, they say that the tool can't tell what
	// came of it, and show the users as they now are, where they can. Where the
	// sign-in has ended, each is sent again once the administrator has signed
	// in again.

	/** Adds a user, and shows the link that they choose a password with. */
	const adding: SubmitFunction = ({ controller, formData }) => {
		const sent = formData.get('name');
		const name = typeof sent === 'string' ? sent.trim() : '';
		const lift = limitTime(controller, timeLimits.usersForm);
		return async ({ result, update, formElement }) => {
			lift();
			const outcome = outcomeOfAction<{ given: GivenLink }>(result);
			switch (outcome.kind) {
				case 'success':
					await showDone(update);
					show(outcome.data.given);
					break;
				case 'refusal':
					// The errors at their fields, which the page shows from the form.
					await update();
					break;
				case 'no answer':
					await noAnswerToUsersForm(m.add_user_no_answer({ name }));
					break;
				default:
					await treat(outcome, m.add_user_failed(), () => formElement.requestSubmit());
			}
		};
	};

	/** Gives a user a new password link, and shows it. */
	const givingNewLink: SubmitFunction = ({ controller, formData }) => {
		const id = formData.get('user');
		const name = data.users.find((user) => user.id === id)?.name ?? '';
		const lift = limitTime(controller, timeLimits.usersForm);
		return async ({ result, update, formElement }) => {
			lift();
			const outcome = outcomeOfAction<{ given: GivenLink }>(result);
			switch (outcome.kind) {
				case 'success':
					await showDone(update);
					show(outcome.data.given);
					break;
				case 'refusal':
					await update();
					toast(m.user_gone());
					break;
				case 'no answer':
					// A link made without an answer was never shown, and another voids it.
					await noAnswerToUsersForm(m.new_link_no_answer({ name }));
					break;
				default:
					await treat(outcome, m.new_link_failed(), () => formElement.requestSubmit());
			}
		};
	};

	const values = $derived(form && 'values' in form ? form.values : undefined);
	const errors = $derived<Record<string, string | undefined>>(
		(form && 'errors' in form && form.errors) || {}
	);

	/** The sections that the menu marks: those that hold the draft's changes, and those with an error at a field, Users' where adding a user failed. */
	const changed = $derived(changedSections(draft.edits));
	const withErrors = $derived(
		new Set<Section>([
			...sectionsWithErrors(draft.errors),
			...(Object.values(errors).some(Boolean) ? (['users'] as const) : [])
		])
	);
</script>

<svelte:head>
	<title>{m.page_title({ page: m.settings() })}</title>
</svelte:head>

<h1 class="text-2xl font-semibold">{m.settings()}</h1>

<!-- Room at the foot for the draft's bar, which would otherwise cover the section shown. -->
<div
	class={[
		'mt-6 flex flex-col gap-6 lg:flex-row lg:items-start lg:gap-8',
		draft.count > 0 && 'pb-28 sm:pb-16'
	]}
>
	<SectionsMenu {chosen} {changed} {withErrors} class="lg:w-56 lg:shrink-0" />

	<div class="flex max-w-[900px] min-w-0 flex-1 flex-col gap-6">
		<div class={shown('organisation')}><OrganisationSection /></div>
		<div class={shown('schedule')}><ScheduleSection /></div>
		<div class={shown('providers')}>
			<ProvidersSection
				names={data.providers}
				declared={data.declared}
				status={data.providerStatus}
				keys={data.keys}
				keySecret={data.keySecret}
			/>
		</div>
		<div class={shown('tracked-brands')}><TrackedBrandsSection /></div>
		<div class={shown('questions')}><QuestionsSection /></div>
		<div class={shown('groupings')}><GroupingsSection /></div>

		<div class={shown('users')}>
			<Card.Root>
				<section aria-labelledby="users-title" class="flex flex-col gap-4 px-6">
					<div class="flex flex-col gap-1">
						<h2 id="users-title" class="text-base font-medium">{m.users()}</h2>
						<p class="text-secondary-foreground">{m.users_intro()}</p>
					</div>
					<Table.Root>
						<Table.Header>
							<Table.Row>
								<Table.Head>{m.name()}</Table.Head>
								<Table.Head>{m.email()}</Table.Head>
								<Table.Head>{m.role()}</Table.Head>
								<Table.Head><span class="sr-only">{m.actions()}</span></Table.Head>
							</Table.Row>
						</Table.Header>
						<Table.Body>
							{#each data.users as user (user.id)}
								<Table.Row>
									<Table.Cell>
										<span class="font-medium">{user.name}</span>
										{#if user.awaitingPassword}
											<Badge variant="outline" class="ml-2 font-normal text-secondary-foreground">
												{m.awaiting_password()}
											</Badge>
										{/if}
									</Table.Cell>
									<Table.Cell>{user.email}</Table.Cell>
									<Table.Cell><RoleSelect {user} /></Table.Cell>
									<Table.Cell>
										<div class="flex justify-end gap-2">
											<form method="POST" action="?/newLink" use:enhance={givingNewLink}>
												<input type="hidden" name="user" value={user.id} />
												<Button
													type="submit"
													variant="outline"
													size="sm"
													aria-label={m.new_password_link_for({ name: user.name })}
												>
													{m.new_password_link()}
												</Button>
											</form>
											{#if user.role === 'administrator' && administrators < 2}
												<!-- Disabled, yet reached by the keyboard, so that its tooltip says why. -->
												<Tooltip.Root>
													<Tooltip.Trigger>
														{#snippet child({ props })}
															<Button
																{...props}
																variant="outline"
																size="sm"
																class={removeButton}
																aria-label={m.remove_user({ name: user.name })}
																aria-disabled="true"
																aria-describedby="last-administrator"
															>
																{m.remove()}
															</Button>
														{/snippet}
													</Tooltip.Trigger>
													<Tooltip.Content>{m.last_administrator()}</Tooltip.Content>
												</Tooltip.Root>
												<span id="last-administrator" class="sr-only">
													{m.last_administrator()}
												</span>
											{:else}
												<Button
													variant="outline"
													size="sm"
													class={removeButton}
													aria-label={m.remove_user({ name: user.name })}
													onclick={() => {
														removing = user;
														confirming = true;
													}}
												>
													{m.remove()}
												</Button>
											{/if}
										</div>
									</Table.Cell>
								</Table.Row>
							{/each}
						</Table.Body>
					</Table.Root>
				</section>
			</Card.Root>

			<!-- A form, which does nothing on paper. -->
			<Card.Root class="print:hidden">
				<section aria-labelledby="add-user" class="flex flex-col gap-4 px-6">
					<h2 id="add-user" class="text-base font-medium">{m.add_user_title()}</h2>
					<form method="POST" action="?/add" novalidate use:enhance={adding}>
						<Field.Group>
							<div class="grid gap-4 sm:grid-cols-3">
								<FormField
									id="name"
									name="name"
									label={m.name()}
									autocomplete="off"
									value={values?.name ?? ''}
									error={errors.name}
								/>
								<FormField
									id="email"
									name="email"
									type="email"
									label={m.email()}
									autocomplete="off"
									value={values?.email ?? ''}
									error={errors.email}
								/>
								<Field.Field data-invalid={errors.role ? true : undefined}>
									<Field.Label for="role">{m.role()}</Field.Label>
									<NativeSelect.Root
										id="role"
										name="role"
										class="w-full"
										value={values?.role ?? 'observer'}
										aria-invalid={errors.role ? true : undefined}
										aria-describedby={errors.role ? 'role-error' : undefined}
									>
										<NativeSelect.Option value="observer">{m.role_observer()}</NativeSelect.Option>
										<NativeSelect.Option value="integrator">
											{m.role_integrator()}
										</NativeSelect.Option>
										<NativeSelect.Option value="administrator">
											{m.role_administrator()}
										</NativeSelect.Option>
									</NativeSelect.Root>
									{#if errors.role}
										<Field.Error id="role-error">{errors.role}</Field.Error>
									{/if}
								</Field.Field>
							</div>
							<div class="flex flex-wrap items-center gap-3">
								<Button type="submit">{m.add_user_button()}</Button>
								<p id="add-user-help" class="text-sm text-secondary-foreground">
									{m.add_user_help()}
								</p>
							</div>
						</Field.Group>
					</form>
				</section>
			</Card.Root>
		</div>
	</div>
</div>

<DraftBar {draft} providers={data.providers} />
<LeaveGuard {draft} />
<PasswordLinkDialog bind:open={showing} {given} />
<RemoveDialog bind:open={confirming} user={removing} />
