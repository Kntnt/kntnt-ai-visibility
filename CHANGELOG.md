# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- The analysis, which finds the mentions of each tracked company in every answer soon after it is stored, and stores them as hits: one per answer, tracked company and name variant, however often it occurs. A name variant counts as a whole word, ignoring upper and lower case, with the letters, combining marks and digits of any alphabet as word characters, so that "Example-appen", "**Example**", "Example:s" and a name in a table cell count, but "Exampleappen" does not. A space in a name variant matches any run of whitespace, such as a line break or a no-break space; the text and the name variants are compared in the same Unicode form; and invisible characters inside a name, such as a soft hyphen, are ignored. The analysis runs apart from the calls, which never wait for it: one that fails is logged and tried again within a minute. When the worker starts, it analyses the answers stored before, and those analysed by an older version of the rules. A tracked company removed from the settings takes its hits with it. `status` shows how many answers await analysis, and the analysis's latest error while it keeps failing.
- The endings, `endings` under `[organisation]` in the settings file: letters that a name variant also counts with directly after it, such as the genitive s in "Examples tjänster", but only together with it as a whole word, so that "Examplesjour" does not count. In a name variant of several words the ending follows the last word, as in "Sample Groups". They are `["s"]` when left out and `[]` for none. The import refuses an ending of anything but letters, or one given twice, prints a change to the endings, and writes a change record for it.

## [0.1.0] – 2026-12-10

### Added

- `docker compose up` starts the whole tool: `migrate`, which brings the database up to date and exits; `app` and `worker`, which start once it has succeeded; PostgreSQL; and Caddy, which serves the tool with a certificate for HTTPS that it gets by itself. `.env.example` lists every variable to set in `.env`.
- The image of each release, published on GitHub's container registry as `ghcr.io/kntnt/kntnt-ai-visibility:X.Y.Z` for amd64 and arm64, so that installing and upgrading need no build. `AI_VISIBILITY_VERSION` in `.env` names the version to run.
- Hardened containers: the images are pinned by digest, and every container has a read-only file system with a temporary `/tmp`, drops every capability and cannot gain new privileges.
- Running behind a web server shared with other projects, by leaving the tool's own Caddy out with an override file.
- An organisation's settings in a TOML file of its own, in a folder that the worker sees read-only, and `import`, which checks the whole file, prints what it changes, applies the changes at once with a change record for each that can affect the metrics, and prints how many calls a month the settings give. It refuses a file with errors, and settings that a provider would refuse. `settings.example.toml` shows every setting.
- The scheduled runs: one a day for each organisation, at its time of day in its time zone, with each question on days of the week of its own, spread evenly. A run missed while the tool was down starts when it is back, on the same day; a day that has passed is never made up.
- `run`, which starts a run by hand that puts every active question to every provider switched on, once.
- Claude, ChatGPT and Gemini, each asked through its API with the question alone, in a new conversation, with its own web search offered but not forced, from the location's country where the provider takes one, and with the effort set explicitly. A turn that Claude pauses while searching is continued, up to five times, and never stored half-finished. Gemini's source references, which are Google's redirects, are followed at the call, and the address each led to is stored beside it.
- Answers stored word for word, with their source references, the model asked for and the model that answered, the settings, the reason they ended, their use of tokens and searches, and every raw response. The database refuses to change or remove a stored answer.
- Retries: a call that fails with an error worth retrying is tried again, up to five attempts over two hours. An error from the provider's API, an attempt over ten minutes, an answer with no text, an answer that cannot be stored, or an attempt cut short because the worker stopped or crashed is a failure; an answer cut off at its length limit, or a refusal, is an answer. Every call ends done or failed, and one that fails its last attempt is logged and counts in no metric.
- A change record when a provider reports another model than it did before.
- `check`, which makes one short call to each provider switched on, to test the key, the model and the web search, and stores nothing. With `--save`, it writes the HTTP exchanges to files, for recording test data.
- `status`, which shows an organisation's latest runs, the calls that failed and why, and the month's calls, tokens and searches per provider, counting every attempt, also those that failed.
- `/health`, for a monitor outside the server. It answers 503 when an organisation's scheduled run is missing for the latest day whose time of day has come, also after midnight, or too many of its calls failed: 10% unless `AI_VISIBILITY_HEALTH_THRESHOLD` sets another share.
- `bin/backup`, which writes a dump of the whole database to standard output, and `bin/restore`, which restores one and leaves the old database as it was if the restore fails. Both need nothing on the host but Docker.
- The README, the glossary, the product requirements, the technical design and the first decision record, with the licence, the contributing guide, the contributor agreement, the acknowledgements, the trademark policy and the instructions for AI coding agents.
- For developers: the project, set up with Svelte's command-line tool on SvelteKit 3 and Svelte 5 with the whole stack of the technical design; each provider behind a common interface; tests against a real PostgreSQL and recorded provider responses, never the providers themselves; a smoke test of the Compose stack; and GitHub Actions to lint, type-check and test every pull request, and to publish the image of each release.
