# Run the background jobs in a worker of their own

The scheduled runs, the calls and their retries run in a `worker` service of their own, from the same image as the app, and not in the SvelteKit server through its `init` hook. A one-shot `migrate` service applies the database migrations before either starts. The technical design first left the jobs in the app's process until the SaaS stage. We moved them out from the first stage, on 9 December 2026, for three reasons. Answers missed cannot be collected later, so a crash or restart of the interface must not stop the collection. SvelteKit gives no guidance on background jobs, and in development `init` runs on the first request and again on every hot reload. The commands that stage 1 needs, such as importing the settings and starting a run by hand, need an entry point outside SvelteKit anyway. SvelteKit 3's `#lib` subpath imports let Node run that entry point straight from the TypeScript sources, so the worker needs no build step of its own.

## Consequences

- Server code that the worker shares with the app reads its configuration from `process.env`, not from `$app/env/private`, and imports with file extensions.
- Packages the worker uses at run time, such as `drizzle-orm`, `pg-boss` and the AI SDK, are runtime dependencies, not development dependencies.
