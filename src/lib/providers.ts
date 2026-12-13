/** The names the interface gives the providers, by the names the settings file gives them. */
const names: Record<string, string> = {
	claude: 'Claude',
	chatgpt: 'ChatGPT',
	gemini: 'Gemini'
};

/**
 * The name the interface gives a provider, its service's own, such as
 * ChatGPT for `chatgpt`, in every language; for a provider it has no name
 * for, the settings file's.
 */
export function providerName(provider: string): string {
	return names[provider] ?? provider;
}
