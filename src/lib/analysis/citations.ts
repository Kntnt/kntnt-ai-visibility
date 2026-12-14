import type { Citation, Position, SourceReference, TrackedBrand } from './index.ts';

/** A web address in the text, as the text writes it, with where it is in the text as stored. */
export interface WebAddressInText {
	address: string;
	position: Position;
}

/**
 * Finds the citations of every tracked brand's domains: each address that the
 * pattern of one of them matches, ignoring case, out of the web addresses in
 * the text, with `https://` put before one with no scheme, and the source
 * references, a followed redirect by the address it led to. Each domain and
 * address gives one citation, with every place the address is written in the
 * text, so that an address that matches the domains of two brands gives each
 * of them one.
 */
export function findCitations(
	webAddresses: WebAddressInText[],
	sourceReferences: SourceReference[],
	brands: TrackedBrand[]
): Citation[] {
	// Each address once, in the order of the text and then of the source references.
	const addresses = new Map<string, Position[]>();
	for (const { address, position } of webAddresses) {
		const tested = withScheme(address);
		addresses.set(tested, [...(addresses.get(tested) ?? []), position]);
	}
	for (const reference of sourceReferences) {
		const address = addressOf(reference);
		if (!addresses.has(address)) addresses.set(address, []);
	}

	return brands.flatMap((brand) =>
		brand.domains.flatMap((domain) => {
			const pattern = new RegExp(domain.pattern, 'iu');
			return [...addresses]
				.filter(([address]) => pattern.test(address))
				.map(([address, positions]) => ({
					trackedBrandId: brand.id,
					domainId: domain.id,
					address,
					positions
				}));
		})
	);
}

/** A web address in the text as it is tested: with `https://` before it where it has no scheme. */
export function withScheme(address: string): string {
	return /^[a-z][a-z0-9+.-]*:\/\//i.test(address) ? address : `https://${address}`;
}

/**
 * The address of a source reference that a citation is of: where a redirect
 * of the provider's own led, if it could be followed, and else its own.
 */
export function addressOf({ url, redirect }: SourceReference): string {
	return redirect?.followed ? redirect.finalUrl : url;
}
