// Checks the app's environment, and gives SvelteKit the installation's public
// address as ORIGIN, which its Node server reads when it starts, before any of
// the tool's code runs. The app's container preloads it:
// `node --import ./src/lib/server/origin.ts build`. Where the environment has
// a mistake, as an address that SvelteKit would refuse with a stack trace, it
// logs each, and the app exits with an error before it starts.
import { publicAddress, refuseMistakes } from './env.ts';

await refuseMistakes('app');
const address = publicAddress();
if (address) process.env.ORIGIN = address;
