/**
 * Whether an address is one that a link in an answer, or to one of its
 * source references, may lead to: a web page, by http or https, or an email
 * address, by mailto, and never a script or any other scheme.
 */
export function linkable(address: string): boolean {
	return /^(?:https?|mailto):/i.test(address);
}
