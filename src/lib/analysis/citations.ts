import type { SourceReference } from '#lib/server/db/collection.schema.ts';
import type { Citation, Position, TrackedCompany } from './index.ts';

/** A web address in the text, as the text writes it, with where it is in the text as stored. */
export interface WebAddressInText {
	address: string;
	position: Position;
}

/**
 * Finds the citations of the own company's domains: each address that the
 * pattern of one of them matches, ignoring case, out of the web addresses in
 * the text, with `https://` put before one with no scheme, and the source
 * references, a followed redirect by the address it led to. Each domain and
 * address gives one citation, with every place the address is written in the
 * text.
 */
export function findCitations(
	webAddresses: WebAddressInText[],
	sourceReferences: SourceReference[],
	companies: TrackedCompany[]
): Citation[] {
	// Each address once, in the order of the text and then of the source references.
	const addresses = new Map<string, Position[]>();
	for (const { address, position } of webAddresses) {
		const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(address) ? address : `https://${address}`;
		addresses.set(withScheme, [...(addresses.get(withScheme) ?? []), position]);
	}
	for (const reference of sourceReferences) {
		const address = reference.redirect?.followed ? reference.redirect.finalUrl : reference.url;
		if (!addresses.has(address)) addresses.set(address, []);
	}

	return companies.flatMap((company) =>
		company.domains.flatMap((domain) => {
			const pattern = new RegExp(domain.pattern, 'iu');
			return [...addresses]
				.filter(([address]) => pattern.test(address))
				.map(([address, positions]) => ({
					trackedCompanyId: company.id,
					domainId: domain.id,
					address,
					positions
				}));
		})
	);
}
