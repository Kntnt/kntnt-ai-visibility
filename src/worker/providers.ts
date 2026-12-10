import type { ProviderSettings } from './settings/settings.ts';

/**
 * A provider, as the commands see it. The import checks the settings that
 * every provider shares, and asks the provider to check its own rules, such as
 * which efforts and locations it takes, so that it can refuse what the
 * provider would refuse.
 */
export interface Provider {
	/** Returns what is wrong with the settings by the provider's own rules, one sentence each. */
	checkSettings(settings: ProviderSettings): string[];
}

const noRulesYet: Provider = { checkSettings: () => [] };

/** The providers the tool can ask, by the name the settings file gives them. */
export const providers: Record<string, Provider> = {
	claude: noRulesYet,
	chatgpt: noRulesYet,
	gemini: noRulesYet
};
