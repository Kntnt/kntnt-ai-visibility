import { readdir, readFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';

/**
 * Waits until the containers' links on this machine have their IPv6
 * addresses, for at most `timeout` milliseconds. On Linux, Docker links each
 * container to the machine by a pair of interfaces, and the machine's end,
 * named `veth…`, gets its link-local address a second or two after the
 * container has started. Chromium takes the new address for a change of
 * network, and fails a page it is loading then with net::ERR_NETWORK_CHANGED,
 * so a test that starts a container must wait before it loads a page.
 * Elsewhere, as on a Mac, the containers run in a virtual machine of Docker's,
 * and this machine's network never changes.
 */
export async function containersLinked({ timeout = 10_000 } = {}): Promise<void> {
	if (process.platform !== 'linux') return;
	const deadline = Date.now() + timeout;
	while (!(await everyLinkAddressed()) && Date.now() < deadline) await sleep(100);
	// Chromium's network service, a process of its own, hears of an address a
	// moment after Linux gives it.
	await sleep(500);
}

/** A link-local address in /proc/net/if_inet6, and one still being checked as unique, IFA_F_TENTATIVE. */
const linkScope = '20';
const tentative = 0x40;

/** Whether every container's link that will get a link-local address has it. */
async function everyLinkAddressed(): Promise<boolean> {
	// Each line is an address, its interface's index, prefix length, scope and
	// flags, in hexadecimal, and the interface's name.
	const addressed = new Set(
		(await readText('/proc/net/if_inet6'))
			?.split('\n')
			.map((line) => line.trim().split(/\s+/))
			.filter(
				([, , , scope, flags]) =>
					scope === linkScope && (Number.parseInt(flags, 16) & tentative) === 0
			)
			.map(([, , , , , name]) => name)
	);
	const links = (await readdir('/sys/class/net')).filter((name) => name.startsWith('veth'));
	for (const link of links) {
		if (!addressed.has(link) && (await getsAddress(link))) return false;
	}
	return true;
}

/** Whether Linux gives an interface a link-local address: it is up, IPv6 is on for it, and it makes one. */
async function getsAddress(link: string): Promise<boolean> {
	return (
		(await readText(`/sys/class/net/${link}/operstate`)) === 'up' &&
		(await readText(`/proc/sys/net/ipv6/conf/${link}/disable_ipv6`)) === '0' &&
		(await readText(`/proc/sys/net/ipv6/conf/${link}/addr_gen_mode`)) !== '1'
	);
}

/** A file's text, trimmed, or nothing if it is not there, as when the interface has just gone. */
async function readText(path: string): Promise<string | undefined> {
	return readFile(path, 'utf8').then(
		(text) => text.trim(),
		() => undefined
	);
}
