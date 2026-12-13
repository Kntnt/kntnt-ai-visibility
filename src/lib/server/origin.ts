// Gives SvelteKit the installation's public address as ORIGIN, which its
// Node server reads when it starts, before any of the tool's code runs. The
// app's container preloads it: `node --import ./src/lib/server/origin.ts build`.
import { publicAddress } from './env.ts';

const address = publicAddress();
if (address) process.env.ORIGIN = address;
