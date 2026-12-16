import { describe, expect, it } from 'vitest';
import { allowsPrivateDestinations } from '#lib/server/env.ts';
import { checkAddress, type Resolve } from './address.ts';

// A destination's address, as it is checked when it is saved and at each
// delivery: https, with no user name or password, and a host that resolves to
// public addresses only, unless `.env` allows http and private addresses. The
// names resolve here as the table says, so that no test asks the DNS.

/** What each name resolves to, in place of the DNS. */
const names: Record<string, string[]> = {
	'receiver.example.com': ['93.184.215.14'],
	'six.example.com': ['2606:2800:21f:cb07:6820:80da:af6b:8b2c'],
	'both.example.com': ['93.184.215.14', '2606:2800:21f:cb07:6820:80da:af6b:8b2c'],
	'inside.example.com': ['10.0.0.5'],
	'partly-inside.example.com': ['93.184.215.14', '192.168.1.20'],
	'inside-six.example.com': ['2606:2800:21f:cb07:6820:80da:af6b:8b2c', 'fd00::5'],
	localhost: ['127.0.0.1', '::1']
};

const resolve: Resolve = (host) => {
	const found = names[host];
	if (!found) {
		const error = Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: 'ENOTFOUND' });
		return Promise.reject(error);
	}
	return Promise.resolve(
		found.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }))
	);
};

const check = (address: string, allowPrivate = false) =>
	checkAddress(address, { allowPrivate, resolve });

describe('an address on the internet', () => {
	it.each([
		{ address: 'https://receiver.example.com/deliveries', connectsTo: ['93.184.215.14'] },
		{ address: '  https://receiver.example.com/deliveries  ', connectsTo: ['93.184.215.14'] },
		{ address: 'https://receiver.example.com:8443/in?key=1', connectsTo: ['93.184.215.14'] },
		{
			address: 'https://six.example.com/',
			connectsTo: ['2606:2800:21f:cb07:6820:80da:af6b:8b2c']
		},
		{
			address: 'https://both.example.com/',
			connectsTo: ['93.184.215.14', '2606:2800:21f:cb07:6820:80da:af6b:8b2c']
		},
		{ address: 'https://8.8.8.8/', connectsTo: ['8.8.8.8'] },
		{ address: 'https://172.15.255.255/', connectsTo: ['172.15.255.255'] },
		{ address: 'https://172.32.0.1/', connectsTo: ['172.32.0.1'] },
		{ address: 'https://100.63.255.255/', connectsTo: ['100.63.255.255'] },
		{ address: 'https://100.128.0.1/', connectsTo: ['100.128.0.1'] },
		{ address: 'https://[2a00:1450:4001:80b::200e]/', connectsTo: ['2a00:1450:4001:80b::200e'] }
	])(
		'passes as $address, and connects to what its host resolved to',
		async ({ address, connectsTo }) => {
			const checked = await check(address);

			expect(checked.passes && checked.addresses.map((a) => a.address)).toEqual(connectsTo);
		}
	);
});

describe('an address refused', () => {
	it.each([
		{ address: '', problem: 'not an address' },
		{ address: 'receiver.example.com/deliveries', problem: 'not an address' },
		{ address: 'https://', problem: 'not an address' },
		{ address: 'http://receiver.example.com/', problem: 'not https' },
		{ address: 'ftp://receiver.example.com/', problem: 'not https' },
		{ address: 'mailto:someone@example.com', problem: 'not https' },
		{ address: 'https://someone@receiver.example.com/', problem: 'credentials' },
		{ address: 'https://someone:password@receiver.example.com/', problem: 'credentials' },
		{ address: 'https://:password@receiver.example.com/', problem: 'credentials' },
		{ address: 'https://nowhere.example.com/', problem: 'not found' },
		{ address: 'https://inside.example.com/', problem: 'private' },
		{ address: 'https://partly-inside.example.com/', problem: 'private' },
		{ address: 'https://inside-six.example.com/', problem: 'private' },
		{ address: 'https://localhost:8443/', problem: 'private' },
		// The address parser writes these as 127.0.0.1.
		{ address: 'https://2130706433/', problem: 'private' },
		{ address: 'https://0x7f.1/', problem: 'private' }
	])('$address is refused as $problem', async ({ address, problem }) => {
		expect(await check(address)).toEqual({ passes: false, problem });
	});

	it.each([
		{ ip: '0.0.0.0', is: 'this network' },
		{ ip: '0.255.255.255', is: 'this network' },
		{ ip: '10.0.0.1', is: 'private' },
		{ ip: '10.255.255.255', is: 'private' },
		{ ip: '100.64.0.1', is: 'shared, behind a carrier’s NAT' },
		{ ip: '100.127.255.255', is: 'shared, behind a carrier’s NAT' },
		{ ip: '127.0.0.1', is: 'loopback' },
		{ ip: '127.255.255.254', is: 'loopback' },
		{ ip: '169.254.169.254', is: 'link-local, as a cloud’s metadata service' },
		{ ip: '172.16.0.1', is: 'private' },
		{ ip: '172.31.255.255', is: 'private' },
		{ ip: '192.0.0.8', is: 'for the IETF’s protocols' },
		{ ip: '192.0.2.1', is: 'for documentation' },
		{ ip: '192.88.99.1', is: 'a relay of 6to4' },
		{ ip: '192.168.1.1', is: 'private' },
		{ ip: '198.18.0.1', is: 'for benchmarks' },
		{ ip: '198.19.255.255', is: 'for benchmarks' },
		{ ip: '198.51.100.1', is: 'for documentation' },
		{ ip: '203.0.113.1', is: 'for documentation' },
		{ ip: '224.0.0.1', is: 'multicast' },
		{ ip: '239.255.255.250', is: 'multicast' },
		{ ip: '240.0.0.1', is: 'reserved' },
		{ ip: '255.255.255.255', is: 'broadcast' },
		{ ip: '[::]', is: 'unspecified' },
		{ ip: '[::1]', is: 'loopback' },
		{ ip: '[::ffff:127.0.0.1]', is: 'IPv4 written as IPv6' },
		{ ip: '[::ffff:8.8.8.8]', is: 'IPv4 written as IPv6' },
		{ ip: '[64:ff9b::a00:1]', is: 'translated to IPv4' },
		{ ip: '[100::1]', is: 'to be discarded' },
		{ ip: '[2001::1]', is: 'for the IETF’s protocols, as Teredo' },
		{ ip: '[2001:db8::1]', is: 'for documentation' },
		{ ip: '[2002:a00:1::1]', is: '6to4, which may lead to any IPv4 address' },
		{ ip: '[3fff::1]', is: 'for documentation' },
		{ ip: '[fc00::1]', is: 'unique local' },
		{ ip: '[fd12:3456:789a::1]', is: 'unique local' },
		{ ip: '[fe80::1]', is: 'link-local' },
		{ ip: '[fec0::1]', is: 'site-local, as was' },
		{ ip: '[ff02::1]', is: 'multicast' }
	])('https://$ip/ is refused, since the address is $is', async ({ ip }) => {
		expect(await check(`https://${ip}/`)).toEqual({ passes: false, problem: 'private' });
	});
});

describe('with private destinations allowed', () => {
	it.each([
		{ address: 'http://127.0.0.1:5000/deliveries', connectsTo: ['127.0.0.1'] },
		{ address: 'https://inside.example.com/', connectsTo: ['10.0.0.5'] },
		{ address: 'http://localhost:5000/', connectsTo: ['127.0.0.1', '::1'] },
		{ address: 'https://[::1]/', connectsTo: ['::1'] }
	])('$address passes', async ({ address, connectsTo }) => {
		const checked = await check(address, true);

		expect(checked.passes && checked.addresses.map((a) => a.address)).toEqual(connectsTo);
	});

	it.each([
		{ address: 'ftp://127.0.0.1/', problem: 'not https' },
		{ address: 'http://someone:password@127.0.0.1/', problem: 'credentials' },
		{ address: 'http://nowhere.example.com/', problem: 'not found' }
	])('$address is still refused as $problem', async ({ address, problem }) => {
		expect(await check(address, true)).toEqual({ passes: false, problem });
	});
});

describe('the variable that allows private destinations', () => {
	it.each([
		{ value: undefined, allows: false },
		{ value: '', allows: false },
		{ value: 'false', allows: false },
		{ value: 'no', allows: false },
		{ value: '0', allows: false },
		{ value: 'true', allows: true },
		{ value: 'TRUE', allows: true },
		{ value: '1', allows: true },
		{ value: 'yes', allows: true }
	])('set to $value, allows them: $allows', ({ value, allows }) => {
		const env = { AI_VISIBILITY_ALLOW_PRIVATE_DESTINATIONS: value };

		expect(allowsPrivateDestinations(env)).toBe(allows);
	});
});
