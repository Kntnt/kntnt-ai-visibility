// A settings file as edits of the settings an organisation holds, which the
// import reviews and saves through the settings module, as Settings does.
import type { Edit, HeldSettings, ProviderValues } from '#lib/settings/edits.ts';
import { where } from './file.ts';
import { changedFields } from './lists.ts';
import type { Settings } from './settings.ts';

/** The edits a settings file makes, or the errors in its ids, each saying where it is. */
export type FileEdits = { edits: Edit[]; errors?: never } | { errors: string[] };

/**
 * The edits that make the settings held those of the file, with the file's
 * order. The file knows a tracked brand, grouping or group by the id it
 * gives it, so that a new name is a rename, and otherwise by its name, so
 * that a new name is a new item. It knows a provider by its name, a domain
 * by its name within its brand, and a question by its text. What the file
 * leaves out is kept: a provider is switched off, and a question archived,
 * and they come after those the file gives, in their order before, while a
 * question archived before keeps its place.
 *
 * An id that the settings held give no item of the kind, as in a file from
 * another installation, is an error, and the file then makes no edits.
 */
export function editsFromFile(held: HeldSettings, file: Settings): FileEdits {
	const edits: Edit[] = [];
	const errors: string[] = [];
	const newId = () => crypto.randomUUID();

	const organisation: Extract<Edit, { edit: 'organisation' }>['set'] = {};
	const o = file.organisation;
	const h = held.organisation;
	if (o.name !== h.name) organisation.name = o.name;
	if (o.timeZone !== h.timeZone) organisation.timeZone = o.timeZone;
	if (o.measurementStart !== h.measurementStart) organisation.measurementStart = o.measurementStart;
	if (Object.keys(organisation).length > 0) edits.push({ edit: 'organisation', set: organisation });
	for (const ending of added(h.endings, o.endings)) edits.push({ edit: 'add-ending', ending });
	for (const ending of added(o.endings, h.endings)) edits.push({ edit: 'remove-ending', ending });

	if (!held.schedule) edits.push({ edit: 'schedule', set: file.schedule });
	else {
		const set = changedFields(held.schedule, file.schedule);
		if (set) edits.push({ edit: 'schedule', set });
	}

	for (const { provider, ...values } of file.providers) {
		const was = held.providers.find((p) => p.provider === provider);
		if (!was) edits.push({ edit: 'add-provider', provider, values });
		else {
			const set = changedFields<ProviderValues>(was, values);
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
		...file.trackedBrands.map((brand) => brand.id)
	]);
	const kinds = kindsOf(held);
	/** The item of the kind that the file gives, by its id, or by its name if it gives none. */
	const known = <T extends { id: string; name: string }>(
		items: T[],
		kind: Kind,
		at: PropertyKey[],
		{ id, name }: { id?: string; name: string }
	) => {
		if (id === undefined) return items.find((x) => x.name === name && !givenIds.has(x.id));
		const item = items.find((x) => x.id === id);
		if (!item) errors.push(`${where([...at, 'id'])}: ${notOfKind(id, kind, kinds.get(id))}`);
		return item;
	};
	const groupings = new Map<string, string>();
	const groups = new Map<string, { grouping: string; group: string }>();
	for (const [i, g] of file.groupings.entries()) {
		const was = known(held.groupings, 'grouping', ['groupings', i], g);
		const grouping = was?.id ?? newId();
		groupings.set(g.name, grouping);
		if (!was) edits.push({ edit: 'add-grouping', id: grouping, name: g.name });
		else if (was.name !== g.name) {
			edits.push({ edit: 'grouping', id: grouping, set: { name: g.name } });
		}
		// The groups of a grouping whose id is wrong are not looked up, so
		// that their ids are not reported as those of another grouping.
		const wrongId = g.id !== undefined && !was;
		const kept = new Set<string>();
		for (const [j, name] of g.groups.entries()) {
			const id = g.groupIds?.[name];
			const at = ['groupings', i, 'groups', j];
			const wasGroup = wrongId ? undefined : known(was?.groups ?? [], 'group', at, { id, name });
			const group = wasGroup?.id ?? newId();
			groups.set(name, { grouping, group });
			kept.add(group);
			if (!wasGroup) edits.push({ edit: 'add-group', id: group, grouping, name });
			else if (wasGroup.name !== name) edits.push({ edit: 'group', id: group, set: { name } });
		}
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
	/** The ids of each tracked brand's domains, in the file's order, by the tracked brand's id. */
	const domains: Record<string, string[]> = {};
	for (const [i, brand] of file.trackedBrands.entries()) {
		const was = known(held.trackedBrands, 'tracked brand', ['tracked_brands', i], brand);
		const id = was?.id ?? newId();
		brands.set(brand.name, id);
		if (!was)
			edits.push({
				edit: 'add-tracked-brand',
				id,
				name: brand.name,
				nameVariants: brand.nameVariants
			});
		else {
			if (was.name !== brand.name) {
				edits.push({ edit: 'tracked-brand', id, set: { name: brand.name } });
			}
			for (const nameVariant of added(was.nameVariants, brand.nameVariants)) {
				edits.push({ edit: 'add-name-variant', trackedBrand: id, nameVariant });
			}
			for (const nameVariant of added(brand.nameVariants, was.nameVariants)) {
				edits.push({ edit: 'remove-name-variant', trackedBrand: id, nameVariant });
			}
		}
		const domainIds: string[] = [];
		domains[id] = domainIds;
		for (const d of brand.domains) {
			const wasDomain = was?.domains.find((x) => x.name === d.name);
			domainIds.push(wasDomain?.id ?? newId());
			if (!wasDomain) {
				edits.push({ edit: 'add-domain', id: domainIds.at(-1)!, trackedBrand: id, ...d });
			} else if (wasDomain.pattern !== d.pattern) {
				edits.push({ edit: 'domain', id: wasDomain.id, set: { pattern: d.pattern } });
			}
		}
		for (const d of was?.domains ?? []) {
			if (!brand.domains.some((x) => x.name === d.name))
				edits.push({ edit: 'remove-domain', id: d.id });
		}
	}
	const own = file.trackedBrands.find((brand) => brand.own);
	const ownId = own && brands.get(own.name)!;
	if (ownId && !held.trackedBrands.some((brand) => brand.own && brand.id === ownId)) {
		edits.push({ edit: 'make-own-brand', id: ownId });
	}
	const keptBrands = new Set(brands.values());
	for (const brand of held.trackedBrands) {
		if (!keptBrands.has(brand.id)) edits.push({ edit: 'remove-tracked-brand', id: brand.id });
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
		domains,
		questions: questionOrder
	});
	return errors.length > 0 ? { errors } : { edits };
}

/** The items of the second list that the first lacks: those added, going from the first to the second. */
function added(from: string[], to: string[]): string[] {
	return to.filter((item) => !from.includes(item));
}

/** The kinds of item that a settings file can give an id. */
type Kind = 'grouping' | 'group' | 'tracked brand';

/** The kind of item an id is, and for a group, the name of its grouping. */
interface KindOfId {
	kind: string;
	grouping?: string;
}

/** What kind of item each id of the settings is. */
function kindsOf(held: HeldSettings): Map<string, KindOfId> {
	const kinds = new Map<string, KindOfId>();
	for (const g of held.groupings) {
		kinds.set(g.id, { kind: 'grouping' });
		for (const x of g.groups) kinds.set(x.id, { kind: 'group', grouping: g.name });
	}
	for (const b of held.trackedBrands) {
		kinds.set(b.id, { kind: 'tracked brand' });
		for (const d of b.domains) kinds.set(d.id, { kind: 'domain' });
	}
	for (const q of held.questions) kinds.set(q.id, { kind: 'question' });
	return kinds;
}

/** Why the id is not that of an item of the kind where the file gives it. */
function notOfKind(id: string, kind: Kind, is: KindOfId | undefined): string {
	if (!is) {
		return `There is no ${kind} with the id "${id}" in this installation. Leave the id out to know the ${kind} by its name.`;
	}
	if (is.kind === kind) {
		return `The id "${id}" is that of a group of the grouping "${is.grouping}". A group can't move to another grouping.`;
	}
	return `The id "${id}" is that of ${article(is.kind)} ${is.kind}, not of ${article(kind)} ${kind}.`;
}

function article(noun: string): string {
	return /^[aeiou]/.test(noun) ? 'an' : 'a';
}
