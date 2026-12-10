import { defineConfig } from 'drizzle-kit';

// `pnpm db:generate` needs no database; the commands that do read DATABASE_URL.
export default defineConfig({
	schema: './src/lib/server/db/schema.ts',
	out: './drizzle',
	dialect: 'postgresql',
	// Columns are named in snake_case in the database, as `connect()` says too.
	casing: 'snake_case',
	dbCredentials: { url: process.env.DATABASE_URL ?? '' },
	verbose: true,
	strict: true
});
