import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
	// Starts PostgreSQL, makes the templates and builds the app, once a run;
	// each worker then runs the app itself (test/browser/test.ts).
	globalSetup: './test/browser/global-setup.ts',
	// In src/ beside what they test, and in test/ for the tests' own tools. With
	// no testDir, Playwright leaves out what .gitignore does, such as worktrees.
	testMatch: '**/*.e2e.{ts,js}',
	projects: [
		{ name: 'chromium', use: { ...devices['Desktop Chrome'] } },
		// The print preview lays out its pages in the browser, and each lays
		// them out in its own way.
		{
			name: 'firefox',
			use: { ...devices['Desktop Firefox'] },
			testMatch: '**/print-preview.e2e.ts'
		},
		{
			name: 'webkit',
			use: { ...devices['Desktop Safari'] },
			testMatch: '**/print-preview.e2e.ts'
		}
	]
});
