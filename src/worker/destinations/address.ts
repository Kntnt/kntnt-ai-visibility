// A destination's address, which must be https, with no user name or
// password, and lead to the internet: its host must resolve to public
// addresses only, so that a destination can't reach the server's own network
// or its internal services. It is checked when a destination is saved and
// again at each delivery, which then connects to the addresses the check
// found, so that a name that later resolves elsewhere is still refused.
import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

/**
 * The environment variable that allows http, and addresses in the server's
 * own network, for testing, or for whoever runs a receiver beside the tool.
 */
export const allowPrivateVariable = 'AI_VISIBILITY_ALLOW_PRIVATE_DESTINATIONS';

/** Whether the environment, as `.env` gives it, allows http and private addresses for the destinations. */
export function allowsPrivateDestinations(env: Record<string, string | undefined>): boolean {
	return /^(true|1|yes)$/i.test(env[allowPrivateVariable]?.trim() ?? '');
}

/** An IP address that a host resolved to. */
export interface ResolvedAddress {
	address: string;
	family: 4 | 6;
}

/** Gives the IP addresses that a host name resolves to, or throws where it can't be resolved. */
export type Resolve = (host: string) => Promise<ResolvedAddress[]>;

/** The DNS, as the system resolves a name, with every address it gives. */
const lookUp: Resolve = async (host) =>
	(await lookup(host, { all: true, order: 'verbatim' })).map(({ address, family }) => ({
		address,
		family: family === 6 ? 6 : 4
	}));

/**
 * Why an address is refused: it is no web address; it isn't https (or, where
 * private destinations are allowed, http); it holds a user name or password;
 * its host can't be resolved; or it leads, in whole or in part, to an address
 * that isn't public.
 */
export type AddressProblem =
	'not an address' | 'not https' | 'credentials' | 'not found' | 'private';

/**
 * The check's verdict: the address, parsed, with every IP address its host
 * resolved to, which a delivery connects to; or why it is refused.
 */
export type AddressCheck =
	| { passes: true; url: URL; addresses: ResolvedAddress[] }
	| { passes: false; problem: AddressProblem };

/**
 * Checks a destination's address, as it is saved and before each delivery.
 * Where private destinations are allowed, http passes too, and so does an
 * address in the server's own network. A user name or password never passes.
 */
export async function checkAddress(
	address: string,
	{ allowPrivate, resolve = lookUp }: { allowPrivate: boolean; resolve?: Resolve }
): Promise<AddressCheck> {
	let url: URL;
	try {
		url = new URL(address.trim());
	} catch {
		return { passes: false, problem: 'not an address' };
	}
	const schemes = allowPrivate ? ['https:', 'http:'] : ['https:'];
	if (!schemes.includes(url.protocol)) return { passes: false, problem: 'not https' };
	if (url.username || url.password) return { passes: false, problem: 'credentials' };

	const host = url.hostname.replace(/^\[(.*)\]$/, '$1');
	let addresses: ResolvedAddress[];
	if (isIP(host)) {
		addresses = [{ address: host, family: isIP(host) === 6 ? 6 : 4 }];
	} else {
		try {
			addresses = await resolve(host);
		} catch {
			return { passes: false, problem: 'not found' };
		}
	}
	if (addresses.length === 0) return { passes: false, problem: 'not found' };
	if (!allowPrivate && !addresses.every(isPublic)) return { passes: false, problem: 'private' };
	return { passes: true, url, addresses };
}

/**
 * The IPv4 addresses that aren't public, by IANA's registry of addresses for
 * special purposes: this network, private, shared behind a carrier's NAT,
 * loopback, link-local, the IETF's protocols, documentation, 6to4's relay,
 * benchmarks, multicast, reserved and broadcast.
 */
const notPublicV4 = blockList('ipv4', [
	['0.0.0.0', 8],
	['10.0.0.0', 8],
	['100.64.0.0', 10],
	['127.0.0.0', 8],
	['169.254.0.0', 16],
	['172.16.0.0', 12],
	['192.0.0.0', 24],
	['192.0.2.0', 24],
	['192.88.99.0', 24],
	['192.168.0.0', 16],
	['198.18.0.0', 15],
	['198.51.100.0', 24],
	['203.0.113.0', 24],
	['224.0.0.0', 4],
	['240.0.0.0', 4]
]);

/**
 * The IPv6 addresses that may be public: the global unicast ones, which
 * leaves out the unspecified, loopback, IPv4 written as IPv6, translated to
 * IPv4, discard-only, unique local, link-local, site-local and multicast
 * addresses.
 */
const globalV6 = blockList('ipv6', [['2000::', 3]]);

/**
 * The global unicast IPv6 addresses that aren't public all the same: those
 * for the IETF's protocols, as Teredo, which leads to IPv4; documentation;
 * and 6to4, which leads to any IPv4 address, private ones too.
 */
const notPublicV6 = blockList('ipv6', [
	['2001::', 23],
	['2001:db8::', 32],
	['2002::', 16],
	['3fff::', 20]
]);

/** Whether an IP address is public, on the internet, and in no range reserved for other uses. */
function isPublic({ address, family }: ResolvedAddress): boolean {
	if (family === 4) return !notPublicV4.check(address, 'ipv4');
	return globalV6.check(address, 'ipv6') && !notPublicV6.check(address, 'ipv6');
}

function blockList(type: 'ipv4' | 'ipv6', subnets: [string, number][]): BlockList {
	const list = new BlockList();
	for (const [network, prefix] of subnets) list.addSubnet(network, prefix, type);
	return list;
}
