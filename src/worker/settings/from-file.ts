// A settings file as edits of the settings an organisation holds, which the
// import reviews and saves through the settings module, as Settings does.
import type { Edit, HeldSettings, OrganisationValues, ProviderValues } from './edits.ts';
import type { Settings } from './settings.ts';

/**
 * The edits that make the settings held those of the file, with the file's
 * order. The file knows a tracked brand, grouping or group by the id it
 * gives it, so that a new name is a rename, and otherwise by its name, so
 * that a new name is a new item. It knows a provider by its name, a domain
 * by its name within its brand, and a question by its text. What the file
 * leaves out is kept: a provider is switched off, and a question archived,
 * and they come after those the file gives, in their order before, while a
 * question archived before keeps its place.
 */
export function editsFromFile(held: HeldSettings, file: Settings): Edit[] {
	const edits: Edit[] = [];
	const newId = () => crypto.randomUUID();

	const organisation: Partial<OrganisationValues> = {};
	const o = file.organisation;
	const h = held.organisation;
	if (o.name !== h.name) organisation.name = o.name;
	if (o.timeZone !== h.timeZone) organisation.timeZone = o.timeZone;
	if (!same([...o.endings].sort(), h.endings)) organisation.endings = o.endings;
	if (o.measurementStart !== h.measurementStart) organisation.measurementStart = o.measurementStart;
	if (Object.keys(organisation).length > 0) edits.push({ edit: 'organisation', set: organisation });

	if (!held.schedule) edits.push({ edit: 'schedule', set: file.schedule });
	else {
		const set = changed(held.schedule, file.schedule);
		if (set) edits.push({ edit: 'schedule', set });
	}

	for (const { provider, ...values } of file.providers) {
		const was = held.providers.find((p) => p.provider === provider);
		if (!was) edits.push({ edit: 'add-provider', provider, values });
		else {
			const set = changed<ProviderValues>(was, values);
			if (set) edits.push({ edit: 'provider', provider, set });
		}
	}
	const providersLeftOut = held.providers.filter(
		(p) => !file.providers.some((x) => x.provider === p.provider)
	);
	for (const p of providersLeftOut.filter((p) => p.switchedOn)) {
		edits.push({ edit: 'provider', provider: p.provider, set: { switchedOn: false } });
	}

	// The groupings and groups, each known by the id the file gives it, or by
	// its name, a group within its grouping, among those the file gives no id.
	const givenIds = new Set([
		...file.groupings.flatMap((g) => [g.id, ...Object.values(g.groupIds ?? {})]),
		...file.trackedBrands.map((c) => c.id)
	]);
	const known = <T extends { id: string; name: string }>(items: T[], id?: string, name?: string) =>
		id === undefined
			? items.find((x) => x.name === name && !givenIds.has(x.id))
			: items.find((x) => x.id === id);
	const groupings = new Map<string, string>();
	const groups = new Map<string, { grouping: string; group: string }>();
	for (const g of file.groupings) {
		const was = known(held.groupings, g.id, g.name);
		const grouping = was?.id ?? newId();
		groupings.set(g.name, grouping);
		if (!was) edits.push({ edit: 'add-grouping', id: grouping, name: g.name });
		else if (was.name !== g.name) {
			edits.push({ edit: 'grouping', id: grouping, set: { name: g.name } });
		}
		for (const name of g.groups) {
			const wasGroup = known(was?.groups ?? [], g.groupIds?.[name], name);
			const group = wasGroup?.id ?? newId();
			groups.set(name, { grouping, group });
			if (!wasGroup) edits.push({ edit: 'add-group', id: group, grouping, name });
			else if (wasGroup.name !== name) edits.push({ edit: 'group', id: group, set: { name } });
		}
		const kept = new Set([...groups.values()].map((x) => x.group));
		for (const x of was?.groups ?? []) {
			if (!kept.has(x.id)) edits.push({ edit: 'remove-group', id: x.id });
		}
	}
	const keptGroupings = new Set(groupings.values());
	for (const g of held.groupings) {
		if (!keptGroupings.has(g.id)) edits.push({ edit: 'remove-grouping', id: g.id });
	}

	// The tracked brands, known by id or name, with their domains, and the own brand.
	const brands = new Map<string, string>();
	for (const c of file.trackedBrands) {
		const was = known(held.trackedBrands, c.id, c.name);
		const id = was?.id ?? newId();
		brands.set(c.name, id);
		if (!was)
			edits.push({ edit: 'add-tracked-brand', id, name: c.name, nameVariants: c.nameVariants });
		else {
			const set: Extract<Edit, { edit: 'tracked-brand' }>['set'] = {};
			if (was.name !== c.name) set.name = c.name;
			if (!same([...c.nameVariants].sort(), was.nameVariants)) set.nameVariants = c.nameVariants;
			if (Object.keys(set).length > 0) edits.push({ edit: 'tracked-brand', id, set });
		}
		for (const d of c.domains) {
			const wasDomain = was?.domains.find((x) => x.name === d.name);
			if (!wasDomain) {
				edits.push({ edit: 'add-domain', id: newId(), trackedBrand: id, ...d });
			} else if (wasDomain.pattern !== d.pattern) {
				edits.push({ edit: 'domain', id: wasDomain.id, set: { pattern: d.pattern } });
			}
		}
		for (const d of was?.domains ?? []) {
			if (!c.domains.some((x) => x.name === d.name))
				edits.push({ edit: 'remove-domain', id: d.id });
		}
	}
	const own = file.trackedBrands.find((c) => c.own);
	const ownId = own && brands.get(own.name)!;
	if (ownId && !held.trackedBrands.some((c) => c.own && c.id === ownId)) {
		edits.push({ edit: 'make-own-brand', id: ownId });
	}
	const keptBrands = new Set(brands.values());
	for (const c of held.trackedBrands) {
		if (!keptBrands.has(c.id)) edits.push({ edit: 'remove-tracked-brand', id: c.id });
	}

	// The questions, known by their text, in the groups the file gives.
	const questions = new Map<string, string>();
	for (const q of file.questions) {
		const was = held.questions.find((x) => x.text === q.text);
		const inGroups = q.groups.map((name) => groups.get(name)!);
		if (!was) {
			const id = newId();
			questions.set(q.text, id);
			edits.push({
				edit: 'add-question',
				id,
				text: q.text,
				status: q.status === 'paused' ? 'paused' : 'active',
				groups: inGroups.map((g) => g.group)
			});
			continue;
		}
		questions.set(q.text, was.id);
		const archived = was.status === 'archived';
		if (archived) edits.push({ edit: 'bring-back-question', id: was.id });
		const status = archived ? 'active' : was.status;
		const set: Extract<Edit, { edit: 'question' }>['set'] = {};
		if (q.status !== status && q.status !== 'archived') set.status = q.status;
		// Each grouping of the file that the question is in another group of, or none.
		const inGroupings: Record<string, string | null> = {};
		for (const grouping of groupings.values()) {
			const group = inGroups.find((g) => g.grouping === grouping)?.group ?? null;
			if (group !== (was.groups[grouping] ?? null)) inGroupings[grouping] = group;
		}
		if (Object.keys(inGroupings).length > 0) set.groups = inGroupings;
		if (Object.keys(set).length > 0) edits.push({ edit: 'question', id: was.id, set });
	}
	const questionsLeftOut = held.questions.filter((q) => !questions.has(q.text));
	const archivedLeftOut = new Set(
		questionsLeftOut.filter((q) => q.status === 'archived').map((q) => q.id)
	);
	const archivedNow = questionsLeftOut.filter((q) => q.status !== 'archived').map((q) => q.id);
	for (const id of archivedNow) edits.push({ edit: 'archive-question', id });
	// A question archived before keeps its place, and the others take the
	// places between, in the file's order, those archived now last.
	const others = [...questions.values(), ...archivedNow];
	const questionOrder = held.questions.map((q) =>
		archivedLeftOut.has(q.id) ? q.id : others.shift()!
	);
	questionOrder.push(...others);

	edits.push({
		edit: 'order',
		providers: [...file.providers, ...providersLeftOut].map((p) => p.provider),
		groupings: [...groupings.values()],
		groups: Object.fromEntries(
			file.groupings.map((g) => [groupings.get(g.name)!, g.groups.map((x) => groups.get(x)!.group)])
		),
		trackedBrands: [...brands.values()],
		questions: questionOrder
	});
	return edits;
}

/** The fields whose values differ, with their values in the file, or undefined if none does. */
function changed<T extends object>(held: T, file: T): Partial<T> | undefined {
	const fields = Object.entries(file).filter(([key, value]) => held[key as keyof T] !== value);
	return fields.length > 0 ? (Object.fromEntries(fields) as Partial<T>) : undefined;
}

function same(a: string[], b: string[]): boolean {
	return a.length === b.length && a.every((item, i) => item === b[i]);
}
