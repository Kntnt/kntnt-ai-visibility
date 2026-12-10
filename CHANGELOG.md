# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- The glossary, `GLOSSARY.md`, with the words the project uses.
- The README, which describes the first version as planned, and the files it points to: the licence, the contributing guide, the contributor agreement and its list of contributors, the acknowledgements and the trademark policy.
- The instructions for AI coding agents, `AGENTS.md`.
- The product requirements, `docs/product-requirements.md`, and the technical design, `docs/technical-design.md`, which say what the first version is to do and how it is built.
- The decision records, `docs/adr/`, starting with why the background jobs run in a worker of their own.
- The project, set up with Svelte's command-line tool on SvelteKit 3 and Svelte 5 in TypeScript, with the Node adapter, Drizzle on PostgreSQL, Better Auth with its organisation plugin, Paraglide, Tailwind, Vitest, Playwright, ESLint and Prettier.
- The first migration, which creates Better Auth's tables, with the organisation table named `organisation`.
- The worker and the first command, `status`, which run with Node straight from the TypeScript sources and reach the database.
- Tests against a PostgreSQL of their own in Docker, and GitHub Actions to lint, type-check and test every push to main and every pull request.
- shadcn-svelte, set up on Tailwind with its neutral theme, and its button on the start page.
- The settings of an organisation in the database: its time zone, schedule, providers, groupings and groups, tracked companies with their name variants and domains, and questions, with a change record for each change that can affect the metrics.
- The `import` command, which checks an organisation's settings file, prints what it changes, applies the changes in one transaction with their change records, and prints how many calls a month the settings give.
- An example settings file, `settings.example.toml`, that shows every setting.
- Runs, calls and answers in the database. The database refuses any change to a stored answer.
- The `run` command, which starts a run by hand that puts every active question to every provider switched on, once. The worker makes each call as a job in its provider's queue in pg-boss, with a limit on how many run at once, and stores the answer with everything the provider gave, or marks the call failed with its error.
- A change record of its own when a provider reports another model than it did before.
- The common interface that every provider's adapter implements, and a fake provider behind it for the tests.
- `status` shows the organisation's latest runs: when and how each started, its status, and how many of its calls succeeded, failed or are still waiting.
- Retries of failed calls: a call that fails with an error worth retrying is tried again, up to five attempts in all, after pauses of 8, 16, 32 and 64 minutes, and one that cannot be mended fails at once. An attempt that takes more than ten minutes, or an answer with no text, is a failure worth retrying; an answer cut off at its length limit, or a refusal, is stored as an answer. A call that fails its last attempt is logged, and a call cut short by the worker stopping is made again when the worker is back.
- `status` lists the calls that failed in the latest runs, with their question, provider, attempts and last error, and the month's calls, tokens and searches per provider.
- The scheduled runs: each organisation's run starts once a day, when its time of day has come in its time zone, and asks the active questions whose days include the day of every provider switched on. A run missed while the worker was down starts when it is back, on the same day; a day that has passed is never made up.
- Days of the week for each question, which the import assigns: as many as the times a week, spaced as evenly as seven days allow, and kept when questions are added.
- Claude, asked through the AI SDK with the API key in `AI_VISIBILITY_CLAUDE_API_KEY`: the question alone, with no system prompt, in a new conversation; the web search offered, not forced, with the location's country; the effort set explicitly; and the longest answer from the settings. A turn that Claude pauses is continued, up to five times, and the answer keeps every raw response. Its source references are the sources the answer cites. Its failures are sorted into those worth retrying, such as rate limits, overload and server errors, and those not, such as a refused key, an unknown model, an invalid request or a spent monthly limit.
- The import refuses Claude settings that Claude would refuse: an effort it or the model does not take, a location that is not a country, and a longest answer beyond 128,000 tokens.
- The `check` command, which makes one short call to each provider switched on and prints the model that answered, whether it searched, its source references and the reason it ended, and stores nothing. With `--save <folder>`, it writes each call's HTTP requests and responses to a file, with no key and nothing about the account, for recording test data.
- Tests of the Claude adapter against responses recorded from Anthropic's API, played back with no network.
- ChatGPT, asked through the AI SDK and OpenAI's Responses API with the API key in `AI_VISIBILITY_CHATGPT_API_KEY`: the question alone, with no system prompt, in a new conversation that OpenAI keeps no copy of; the web search offered, not forced, with the location's country; the effort set explicitly, for any model; and the longest answer from the settings. Its source references are the sources the answer cites. Its failures are sorted into those worth retrying, such as rate limits, server errors and a response that failed on OpenAI's side, and those not, such as a refused key, an unknown model, an invalid request or a spent quota.
- The import refuses ChatGPT settings that ChatGPT would refuse: an effort it or the model does not take, the effort `minimal` with web search on, a location that is not a country, and a longest answer below 16 tokens.
- Tests of the ChatGPT adapter against responses recorded from OpenAI's API, played back with no network.
- `/health` in the app, for a monitor outside the server. It answers 200 when every organisation's scheduled run for the day has been made or is not yet due, and under 10% of the calls in its latest scheduled run failed. Otherwise, or when the database cannot be reached, it answers 503 with the reasons, naming no organisation; the log names it. `AI_VISIBILITY_HEALTH_THRESHOLD` sets the share.
- Gemini, asked through the AI SDK with the API key in `AI_VISIBILITY_GEMINI_API_KEY`: the question alone, with no system prompt, in a new conversation; Google Search offered, not forced; the thinking level set explicitly as the effort; and the longest answer from the settings. The model that answered is the one the response names. An answer that Gemini gives in several requests keeps every raw response. Its source references are the sources the answer cites, as Google's own redirects. Its failures are sorted as Claude's are, and prepaid credits that have run out are not retried.
- The import refuses Gemini settings that Gemini would refuse: any location, and an effort it or the model does not take.
- A failed call's error is stored in one line, and names no project of the account.
- Tests of the Gemini adapter against responses recorded from Google's API, played back with no network.
- `docker compose up` starts the whole tool, from one image: `migrate`, which applies the migrations and exits; `app` and `worker`, which start only once it has succeeded, so that an upgrade needs no extra step; PostgreSQL; and Caddy, the only service with ports, which serves the app with a certificate it gets by itself for the address in `.env`. The images are pinned by digest, and every container has a read-only file system with a temporary `/tmp`, drops every capability and cannot gain new privileges. The app, PostgreSQL and Caddy have health checks.
- The commands run in the worker's container, which sees the folder of settings files read-only as `/settings`.
- The example environment file, `.env.example`, lists every variable that Compose and the tool read, with a comment on each: the address, Caddy's ports, the folder of settings files, the database's password, Better Auth's secret, the API keys and the threshold of `/health`.
- The README describes running with Compose, the environment, the commands in the worker's container, and leaving Caddy out with an override file of one's own on a server with a shared web server.
- A smoke test of the Compose stack, which GitHub Actions runs for every pull request: it builds the image, starts the stack, waits for the migrations and for `/health`, and imports the example settings file, without asking any provider.
- Gemini's source references that are Google's own redirects are followed at the call, and each stores the address it led to beside it, since the redirects stop working after a while. Only Google's redirects are followed, each within ten seconds; one that fails, takes longer or loops is kept, marked as not followed, and the answer is stored all the same. `check` prints where each redirect led.
- `bin/backup`, which writes a dump of the whole database, in `pg_dump`'s custom format, to standard output, for any backup tool to keep, and `bin/restore`, which restores one from standard input. The restore stops `app` and `worker`, restores the dump into a new, empty database, puts it in place of the old one and starts them again; if it fails, it exits with an error and the old database is left as it was. Both need nothing on the host but Docker.
- The README describes backing up and restoring, says that backups must be made and restores tested, and shows an example with restic.
- The smoke test backs up the database after the import, restores the dump into a fresh database, and checks that it holds the same data.
