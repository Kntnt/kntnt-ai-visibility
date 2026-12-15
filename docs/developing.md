# Developing the tool

This guide is for whoever works on the tool's code. [The README](../README.md) says what the tool is, and [`CONTRIBUTING.md`](../CONTRIBUTING.md) how a contribution comes in.

## Setting up

Kntnt AI Visibility is a [SvelteKit](https://svelte.dev/docs/kit) app in TypeScript, on Node.js, with PostgreSQL as the only other service it needs. The scheduled runs and the deliveries go through a job queue kept in the same database. To work on it you need:

- Node.js 26, a long-term support release;
- [pnpm](https://pnpm.io), in the version that `packageManager` in `package.json` names;
- Docker with Compose, for PostgreSQL and the smoke test.

To start, install the packages, copy `.env.example` to `.env`, point `DATABASE_URL` in it at a PostgreSQL, such as one started with `docker run -d -e POSTGRES_PASSWORD=password -p 5432:5432 postgres:19.0-alpine`, set `BETTER_AUTH_SECRET`, and set the API keys of the providers you will ask, or the key secret, `AI_VISIBILITY_KEY_SECRET`, to enter them in Settings. Set the key secret to add destinations too, and `AI_VISIBILITY_ALLOW_PRIVATE_DESTINATIONS="true"` to deliver to a receiver on your own machine, such as at `http://localhost:8080`. `ORIGIN` is the address of `pnpm dev`, `http://localhost:5173`, which the set-up link leads to. Then:

```bash
pnpm db:migrate              # apply the migrations to the database
pnpm dev                     # start the app
pnpm worker                  # start the worker, which starts the scheduled runs, makes the calls and delivers the days
pnpm cli import <file>       # import the organisation's settings file, such as settings.example.toml
pnpm cli link                # print a set-up link to the app that pnpm dev starts
pnpm cli run                 # start a run by hand, whose calls the worker makes
pnpm cli status              # show the latest runs, the failed calls and the month's use
pnpm cli metrics             # print the metrics for the 28 days up to yesterday
pnpm cli check               # make one short call to each provider switched on
pnpm cli settings            # print the settings as a settings file
pnpm cli export answers      # print the answers of the last 90 days as CSV
```

The commands take the options that [The commands](running.md#the-commands) in the guide to running the tool gives.

To run the code you have checked out with Compose, build the image under a version of your own, such as `docker build --tag ghcr.io/kntnt/kntnt-ai-visibility:dev .`, and set `AI_VISIBILITY_VERSION="dev"` in `.env`. Compose uses an image it already has rather than fetch one.

## The checks

GitHub Actions runs the project's checks for every pull request. Run them yourself first, with pnpm:

| Command | What it checks |
|---|---|
| `pnpm lint` | The formatting and the code; `pnpm format` formats it |
| `pnpm check` | The types |
| `pnpm test` | The analysis, the metrics, the commands and the documents' links, with Vitest |
| `pnpm test:e2e` | The interface, in a browser, with Playwright |

The tests start a PostgreSQL of their own in Docker, so Docker must be running, and each test gets a fresh, migrated database. They need no database of yours and never read `.env`. The analysis and the metrics are covered by automated tests, since they are the core of the tool.

The tests of an adapter play back HTTP responses recorded from the provider, and never call it. To record one, put a key in `.env`, import a settings file with the provider settings you need, run `pnpm cli check --save <folder>`, and copy `<folder>/<provider>.json` to `test/recordings/<provider>/<name>.json`. Check the file before you commit it: it must hold no key and nothing about the account. A response that cannot be provoked on purpose, such as a rate limit, is built by hand from the provider's documented format, and says so in its `built` field.

## The browser tests

`pnpm test:e2e` installs Playwright's browsers if they are missing, and runs the files that end in `.e2e.ts`, which lie beside what they test. Before the tests, it starts PostgreSQL in a container, migrates a template database, makes the other templates that [`test/browser/templates.ts`](../test/browser/templates.ts) lists, and builds the app once, into a temporary folder. Each Playwright worker then runs the built app on a free port of its own, against a copy of a template, so that workers never see each other's writes. When the run ends, the container and the folder are removed. Runs in several checkouts can go on at once.

- **A test** imports `test` and `expect` from [`test/browser/test.ts`](../test/browser/test.ts). It starts from an empty installation, unless its file names another template at its top, such as `test.use({ template: 'example' })`.
- **The client's address.** A test reaches the app directly and gives the client's address in `X-Forwarded-For`, as Caddy does, an address of the test's own, so that Better Auth's rate limiting, three sign-ins from one address in ten seconds, counts each test's sign-ins alone. A test that signs in more often gives its page another address with `newClientAddress()`. A file with `test.use({ behindCaddy: true, ignoreHTTPSErrors: true })` at its top reaches the app through Caddy instead, in a container of its own, from the image and with the Caddyfile of an installation.
- **The accessibility check,** `await expect(page).toBeAccessible()`, checks the page as it is with axe-core, in the light theme and in the dark, and fails on any violation of WCAG 2.2 AA in either.
- **Playwright's own options** go after the command, such as `pnpm test:e2e src/routes/page.svelte.e2e.ts` for one file, or `--headed` to watch the browser.

## The smoke test

`test/smoke-test.sh` tests the Compose stack as a whole, and GitHub Actions runs it for every pull request too. It builds the image under the name that `compose.yaml` runs, with a version of its own, and starts the stack from it in a Compose project of its own, as an installation runs a release. It waits for the migrations and for `/health` through Caddy, imports the example settings file in the worker's container, and prints the example organisation's metrics there with `metrics`. It runs `link`, checks that the page its set-up link leads to answers through Caddy and opens the link, sets the tool up with it, and checks that the app signs the administrator in. It runs `link` with the administrator's email, and checks the page of that password link the same way. It checks that the app and the worker run without a key secret, with Settings saying how to set one; that they start again with one, with Settings taking API keys; and that they refuse to start with one shorter than 32 characters. Then it backs the database up with `bin/backup`, restores the dump with `bin/restore` into a fresh database, and checks that it holds the same data. It sets no API key, so no provider is asked, and it removes the stack, its volumes and its image when it is done. Locally, Caddy takes the ports 18080 and 18443 on 127.0.0.1, or those in `SMOKE_TEST_HTTP_PORT` and `SMOKE_TEST_HTTPS_PORT`.

## Layout

- `src/routes/` holds the app's pages: `(tool)/` those in the frame, for users signed in, such as `settings/`, `status/` and `destinations/`, with the downloads in `download/`; `sign-in/`, `set-up/` and `set-password/` those outside it; and `health/` the `/health` that `src/lib/server/health.ts` answers. `src/hooks.server.ts` decides, at every request, whether the installation is set up and who is signed in, and `src/lib/server/app.ts` starts the app's database and Better Auth, which `src/lib/server/auth.ts` sets up. The components are in `src/lib/components/`: those of [shadcn-svelte](https://www.shadcn-svelte.com) in `ui/`, and the Overview's, Settings', Status's and Destinations' in `overview/`, `settings/`, `status/` and `destinations/`, and the page's frame, with its header and the warning about a destination that fails, in `frame/`. The texts are in `messages/`, `en.json` in British English and `sv.json` in Swedish, which Paraglide turns into code in `src/lib/paraglide/`.
- `src/lib/server/installation.ts` reads whether the installation has an administrator and how many organisations it holds, `src/lib/server/links.ts` makes and checks the links that `link` and the administrators make, `src/lib/server/set-up.ts` is the set-up that a set-up link opens, and `src/lib/server/users.ts` adds, changes and removes the users and sets the passwords that the password links choose. `src/lib/server/access.ts` refuses anyone but an administrator Settings and Status, and an observer Destinations.
- `src/lib/server/` holds the server code that the app and the worker share, such as the database schema in `db/`. It is imported as `#lib/server/…` with file extensions, and reads its configuration from `process.env`.
- `src/worker/main.ts` is the worker, which runs the background jobs apart from the app. `jobs.ts` starts the jobs on the job queue, which `queue.ts` starts: [pg-boss](https://github.com/timgit/pg-boss), kept in the same database. `migrate.ts` applies the migrations, for the `migrate` service.
- `src/worker/cli.ts` runs the commands, each in a file of its own in `src/worker/commands/`.
- `src/worker/settings/` is the settings module, which reviews and saves every change to the settings, from Settings and the import alike: `review-and-save.ts`, with the edits that name each item by its id, declared in `src/lib/settings/edit-schema.ts` and applied in `src/lib/settings/edits.ts`, the rules a save checks in `checks.ts`, and its change records worked out in `changes.ts`. `file.ts` reads a settings file and `from-file.ts` turns it into edits, for `import`, and `to-file.ts` writes the settings as one, for `settings`. `test-calls.ts` makes the test calls of a save in Settings, and `missing.ts` says what the settings lack, for the Overview's note.
- `src/lib/settings/` holds Settings' draft, in `draft.svelte.ts`, and the edits each section puts in it, such as `questions.ts`, and `src/lib/server/settings-edits.ts` reads the edits the browser sends. `src/lib/correction-rule.ts` is the rule that tells a correction from a new question, `src/lib/domain-patterns.ts` turns a domain's simple mode into a pattern and back, and `src/lib/calls-a-month.ts` works out the calls a month.
- `src/worker/keys.ts` encrypts, decrypts and looks up the API keys, with the key secret.
- `src/lib/change-records.ts` puts the change records into words, in the reader's language, with days, numbers and countries as it writes them, or in English for the commands, with them as stored, and `src/lib/server/change-records.ts` writes them, with who made them. `src/lib/server/status.ts` holds the queries that Status and `status` share.
- `src/worker/planner.ts` starts the scheduled runs that are due, `src/worker/runs.ts` starts a run with its calls, and `src/worker/calls.ts` makes a call and stores its answer. `src/worker/settings/days.ts` works out the days of the week each question is asked on.
- `src/lib/analysis/` is the analysis, which finds the hits in an answer by the rules for a hit. It is pure, with no database and no clock, so that the worker and the app can share it, and `rulesVersion` names the version of the rules. `src/lib/server/hits.ts` writes the hits it finds, and `src/worker/analysis.ts` is the worker's job that analyses the answers awaiting analysis.
- `src/lib/server/metrics.ts` works out the metrics from the hits in the database, and the answers behind each figure, for `metrics`, the Overview, the exports and the deliveries, with the margins of error from `src/lib/server/intervals.ts`. It also gives the daily counts and the answers counted, in pages, for the exports and the deliveries. `src/lib/overview/` reads the Overview's choices from its address and shapes what it shows, `src/lib/server/overview.ts` asks the metrics for it, and `src/lib/server/answer-text.ts` renders an answer's text with its hits marked.
- `src/lib/server/exports.ts` is the export module, which gives each file of the exports as what it holds, its columns and its rows, in pages, for the downloads and `export`, and the writers in `src/lib/server/writers/` turn it into CSV, Excel or JSON without knowing which file it is. `src/lib/exports.ts` names the files and the formats, for the Download menu too.
- `src/lib/server/destinations.ts` adds, changes, switches, tests and removes the destinations, for Destinations, sends everything again from a day, and gives the warning about a destination that fails. `src/worker/destinations/` delivers the days: `deliveries.ts` decides when a day is complete and delivers the days, `format.ts` makes each delivery, in the format that [the guide to writing a receiver](receivers.md) describes, `send.ts` signs and sends every delivery, the test delivery too, after `address.ts` has checked its address, `revisions.ts` and `digests.ts` find the days due a revision, `retries.ts` gives the pauses between the attempts, and `secret.ts` makes the secrets and encrypts them with the key secret. `src/lib/server/noted-days.ts` notes the days whose hits or daily counts may have changed.
- `src/lib/print.ts` holds what printing needs, such as the page numbers, and `src/lib/print-preview.ts` lays out the Overview's print preview with Paged.js. The print rules themselves are in `src/routes/layout.css`.
- `src/worker/providers.ts` holds the interface that every provider's adapter implements, with what each declares for its card in Settings, and names the providers the tool can ask. The adapters are in `src/worker/providers/`, one file each, such as `claude.ts`, with what they share in `http.ts`: the fetch through which they reach their provider, the saving of exchanges for `check`, the sorting of failures, and the check of the effort.
- `drizzle/` holds the migrations, which `pnpm db:generate` writes from the schema. A migration of SQL written by hand, such as the triggers that refuse to change or remove answers, is made with `pnpm db:generate --custom --name <name>`.
- `Dockerfile` builds the one image that `migrate`, `app` and `worker` run, and `compose.yaml` runs them with PostgreSQL and Caddy, which `Caddyfile` sets up.
- `bin/` holds `backup` and `restore`, which back up and restore the database from the host.
- `.github/workflows/` holds what GitHub Actions runs: `ci.yml` checks every pull request and every push to `main`, and `release.yml` publishes the image of each release.
- `test/` holds what the tests share, such as the throwaway database, and the smoke test of the Compose stack. The tests themselves sit beside the code, as `*.test.ts`, and so do the browser tests, as `*.e2e.ts`, with what they share in `test/browser/`. Tests of the collection as a whole start it with `test/collection.ts`, with a clock they set and fake providers from `test/fake-provider.ts` that give the answers and failures the test scripts. Tests of an adapter give it a fetch from `test/playback.ts`, which plays back a recording from `test/recordings/`, and the browser tests run a playback server, `test/browser/playback-server.ts`, that every app they start asks in place of the providers. Tests of the metrics store answers on the days, from the providers and to the questions they choose with `test/metrics.ts`, and analyse them with the real analysis. The tests of the deliveries, and the browser tests, send them to a fake receiver from `test/receiver.ts`, which checks their signatures as a receiver does, and the browser tests download and read the files of the exports with `test/browser/downloads.ts`. The tests of the analysis need no database: they give it answers made up in the forms the providers write. The test of the documents' links, `src/document-links.test.ts`, checks every relative link and anchor in the documents with `test/document-links.ts`.

The worker and the commands run with Node straight from the TypeScript sources, with no build step of their own.

## Adding a provider

Each provider sits behind a common interface in the code, so that another, such as Perplexity, Grok or Qwen, can be added without changing the rest. Its adapter also declares what its card in Settings shows, such as its efforts and whether it takes a country, so Settings needs no change either. Such a change goes into the core, as [`CONTRIBUTING.md`](../CONTRIBUTING.md#work-that-goes-into-the-core) describes.

## Making a release

Each release gets a tag, `vX.Y.Z`, once `package.json` holds its version and `CHANGELOG.md` its section. When the tag is pushed, GitHub Actions builds the image for amd64 and arm64 and publishes it on GitHub's container registry as `ghcr.io/kntnt/kntnt-ai-visibility:X.Y.Z`, and nothing else: there is no `latest`. It refuses a tag that is not the version in `package.json`.

## Technical documentation

What the first version is to do, and why, is set out in [the product requirements](product-requirements.md), and how it is built in [the technical design](technical-design.md). The words the project uses, in code and documents alike, are defined in [`GLOSSARY.md`](../GLOSSARY.md). The code is written with [Claude Code](https://claude.com/claude-code), and the conventions it follows are in [`AGENTS.md`](../AGENTS.md). [Svelte's official plugin for Claude Code](https://svelte.dev/docs/ai/mcp) gives it current documentation and checks of the Svelte code.
