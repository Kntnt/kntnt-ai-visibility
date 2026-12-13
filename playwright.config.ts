import { defineConfig } from '@playwright/test';

export default defineConfig({
	// Starts PostgreSQL, makes the templates and builds the app, once a run;
	// each worker then runs the app itself (test/browser/test.ts).
	globalSetup: './test/browser/global-setup.ts',
	// In src/ beside what they test, and in test/ for the tests' own tools. With
	// no testDir, Playwright leaves out what .gitignore does, such as worktrees.
	testMatch: '**/*.e2e.{ts,js}'
});
