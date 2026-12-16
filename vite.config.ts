import { existsSync } from 'node:fs';
import { paraglideVitePlugin } from '@inlang/paraglide-js';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';
import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { policy } from './src/lib/server/security.ts';

// Server code shared with the worker reads its configuration from process.env
// (ADR 0001), so `pnpm dev` and `pnpm preview` load .env into it, as the worker's
// `--env-file-if-exists` does. Tests never read .env.
if (!process.env.VITEST && existsSync('.env')) process.loadEnvFile('.env');

export default defineConfig({
	plugins: [
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			// The browser tests build the app into a folder of each run's own
			// (test/browser/global-setup.ts).
			adapter: adapter({ out: process.env.AI_VISIBILITY_BUILD_DIR || 'build' }),
			// Nonces on the pages drawn at each request, hashes on any built ahead.
			csp: { mode: 'auto', directives: policy }
		}),

		paraglideVitePlugin({
			project: './project.inlang',
			outdir: './src/lib/paraglide',
			// The language chosen in the user menu, which a cookie keeps, else the
			// browser's preferred, else British English; addresses carry none. The
			// `prepare` script in package.json repeats it.
			strategy: ['cookie', 'preferredLanguage', 'baseLocale'],
			// The browser sends the language's cookie to the tool alone, and over
			// HTTPS alone where the tool is served so, as the theme's cookie is.
			// Only the page sets it, so the `prepare` script, whose messages the
			// worker, the commands and the type check use, needn't repeat it.
			cookieSameSite: 'lax',
			cookieSecure: 'auto',
			// A file per message, as the `prepare` script writes them, and never
			// Vite's virtual modules, so that the worker and the commands, which
			// Node runs from the sources, can put change records into words.
			outputStructure: 'message-modules',
			emitTsDeclarations: true
		})
	],
	build: {
		rolldownOptions: {
			// An import that is always undefined fails the build. A build gets
			// them when Paraglide can't compile the messages, as when it can't
			// load its plugins: Paraglide only warns, and the app would be built
			// without its texts. Vite only logs a log of the level error, so it
			// is thrown.
			onLog(level, log, handler) {
				if (log.code === 'IMPORT_IS_UNDEFINED') {
					throw new Error(
						`${log.message}\nIf the import is a message's, Paraglide could not compile the messages: see its warnings above.`
					);
				}
				handler(level, log);
			}
		}
	},
	server: {
		// Claude Code keeps its worktrees, each a whole checkout, in .claude/.
		watch: { ignored: ['**/.claude/**'] }
	},
	test: {
		expect: { requireAssertions: true },
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					include: ['src/**/*.{test,spec}.{js,ts}'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}'],
					globalSetup: ['test/global-setup.ts'],
					testTimeout: 30_000,
					hookTimeout: 30_000
				}
			}
		]
	}
});
