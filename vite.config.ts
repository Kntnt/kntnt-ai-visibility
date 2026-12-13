import { existsSync } from 'node:fs';
import { paraglideVitePlugin } from '@inlang/paraglide-js';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';
import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';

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
			adapter: adapter({ out: process.env.AI_VISIBILITY_BUILD_DIR || 'build' })
		}),

		paraglideVitePlugin({
			project: './project.inlang',
			outdir: './src/lib/paraglide',
			// The language chosen in the user menu, which a cookie keeps, else the
			// browser's preferred, else British English; addresses carry none. The
			// `prepare` script in package.json repeats it.
			strategy: ['cookie', 'preferredLanguage', 'baseLocale'],
			emitTsDeclarations: true
		})
	],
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
