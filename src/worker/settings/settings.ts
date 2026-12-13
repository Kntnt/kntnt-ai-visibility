/**
 * An organisation's settings, as the settings file gives them and the database
 * holds them. Every list is sorted, so that two sets of settings can be compared.
 */
export interface Settings {
	organisation: {
		slug: string;
		name: string;
		timeZone: string;
		/** The letters that may follow a name variant in a mention, such as the genitive s. */
		endings: string[];
		/**
		 * The first day whose answers count in the metrics, as `YYYY-MM-DD` in the
		 * time zone, or null for none, when every answer counts.
		 */
		measurementStart: string | null;
	};
	schedule: {
		timesAWeek: number;
		/** `HH:MM`, in the organisation's time zone. */
		timeOfDay: string;
	};
	providers: ProviderSettings[];
	groupings: Grouping[];
	trackedBrands: TrackedBrand[];
	questions: Question[];
}

/** How the organisation asks one provider. */
export interface ProviderSettings {
	/** The provider's name, such as `claude`. */
	provider: string;
	switchedOn: boolean;
	model: string;
	effort: string;
	webSearch: boolean;
	/** The country the web search acts from, as a two-letter code, or null for none. */
	country: string | null;
	/** In tokens. */
	longestAnswer: number;
}

export interface Grouping {
	name: string;
	groups: string[];
}

export interface TrackedBrand {
	name: string;
	own: boolean;
	nameVariants: string[];
	/** A domain may be given under more than one tracked brand. */
	domains: Domain[];
}

export interface Domain {
	name: string;
	/** A regular expression that decides which links to the domain count as citations. */
	pattern: string;
}

export interface Question {
	/** With no spaces at either end. */
	text: string;
	/** The file gives active and paused questions; a question left out of it is deleted. */
	status: 'active' | 'paused' | 'deleted';
	/** The names of the groups it is in, at most one in each grouping. */
	groups: string[];
}

/** Sorts every list in the settings, so that equal settings compare equal. */
export function sorted(settings: Settings): Settings {
	return {
		organisation: { ...settings.organisation, endings: [...settings.organisation.endings].sort() },
		schedule: settings.schedule,
		providers: sortBy(settings.providers, (p) => p.provider),
		groupings: sortBy(
			settings.groupings.map((g) => ({ ...g, groups: [...g.groups].sort() })),
			(g) => g.name
		),
		trackedBrands: sortBy(
			settings.trackedBrands.map((c) => ({
				...c,
				nameVariants: [...c.nameVariants].sort(),
				domains: sortBy(c.domains, (d) => d.name)
			})),
			(c) => c.name
		),
		questions: sortBy(
			settings.questions.map((q) => ({ ...q, groups: [...q.groups].sort() })),
			(q) => q.text
		)
	};
}

function sortBy<T>(items: T[], key: (item: T) => string): T[] {
	return [...items].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
}
