/**
 * An organisation's settings, as the settings file gives them and the database
 * holds them. The providers, the groupings with their groups, the tracked
 * brands and the questions are in the order of the settings, as the file gives
 * it. Every other list is sorted, so that two sets of settings can be compared.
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
	/** The id a settings file gives it, which it is known by rather than by its name. */
	id?: string;
	name: string;
	groups: string[];
	/** The ids a settings file gives its groups, by the group's name. */
	groupIds?: Record<string, string>;
}

export interface TrackedBrand {
	/** The id a settings file gives it, which it is known by rather than by its name. */
	id?: string;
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
	/** The file gives active and paused questions; a question left out of it is archived. */
	status: 'active' | 'paused' | 'archived';
	/** The names of the groups it is in, at most one in each grouping. */
	groups: string[];
}

/**
 * Sorts the lists in the settings whose order means nothing, so that equal
 * settings compare equal, and leaves those in the order of the settings as
 * they are.
 */
export function normalised(settings: Settings): Settings {
	return {
		organisation: { ...settings.organisation, endings: [...settings.organisation.endings].sort() },
		schedule: settings.schedule,
		providers: settings.providers,
		groupings: settings.groupings,
		trackedBrands: settings.trackedBrands.map((c) => ({
			...c,
			nameVariants: [...c.nameVariants].sort(),
			domains: sortBy(c.domains, (d) => d.name)
		})),
		questions: settings.questions.map((q) => ({ ...q, groups: [...q.groups].sort() }))
	};
}

function sortBy<T>(items: T[], key: (item: T) => string): T[] {
	return [...items].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
}
