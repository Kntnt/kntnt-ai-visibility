# Kntnt AI Visibility – technical design

Version 0.8 · 9 December 2026 · Thomas Barregren

This document says how the first version of Kntnt AI Visibility is to be built. [The product requirements](product-requirements.md) say what it is to do and why, and [the glossary](../GLOSSARY.md) defines the words both use. The technical choices are proposals that whoever builds the tool may revisit in the light of the project's actual state.

## Overview

The stored answers are the only source of what the tool shows, exports, prints and delivers. The flow runs from the settings to the metrics and on to the output:

```mermaid
flowchart LR
    settings["Settings:<br>questions, tracked companies,<br>endings, domains, schedule,<br>provider settings"]
    run["Run"]
    providers["Providers, such as<br>Claude, Gemini, ChatGPT"]
    answers[("Answers,<br>stored unchanged")]
    analysis["Analysis:<br>hits and metrics"]
    output["Interface, report<br>and exports"]
    deliveries["Deliveries<br>to destinations"]

    settings --> run
    run -->|calls| providers
    providers -->|answers| answers
    answers --> analysis
    settings -->|name variants, endings<br>and domains| analysis
    analysis --> output
    answers --> deliveries
    analysis --> deliveries
```

## Design principles

The code should follow YAGNI, KISS, DRY and SOLID. The table shows what they mean in this particular project.

| Principle | Means here |
| --- | --- |
| YAGNI | Build what the product requirements describe. Nothing is added for needs that nobody has expressed |
| KISS | One app, one database and one background process. The framework's conventions are followed |
| DRY | Metrics are calculated in one place. The report reuses the interface's components |
| SOLID | The providers sit behind a common interface, and the receivers behind a single delivery format. Collection, analysis and presentation are kept apart |

- **Ready-made components:** established components are chosen over solutions of the project's own. The interface is built from an established component library, not from components of its own.

## Stack

The proposal is SvelteKit 3 with Svelte 5 on Node.js, with PostgreSQL as the only infrastructure required besides the app. Almost everything is set up by Svelte's own command-line tool, so the project gets a structure that other Svelte developers recognise.

| Part | Proposal | Reason |
| --- | --- | --- |
| Language | TypeScript | Given from the start |
| Runtime | [Node.js](https://nodejs.org/en/about/releases/) 26, LTS | SvelteKit's official adapter for self-hosting targets Node, and the other libraries are tested there first. Node runs the worker straight from the TypeScript sources |
| Framework | [SvelteKit 3](https://svelte.dev/blog/sveltekit-3-is-here) with Svelte 5 and runes | A full-stack framework with one convention for pages, forms and server code |
| Interface | [shadcn-svelte](https://shadcn-svelte.com) with Tailwind 4 | The components are copied into the project and can be given a look of their own |
| Charts | shadcn-svelte's chart component, built on LayerChart | The same look as the other components |
| Translation | Paraglide | The command-line tool's ready-made choice for translation |
| Database | PostgreSQL with [Drizzle ORM](https://orm.drizzle.team) | Handles several organisations and also carries the job queue |
| Sign-in and roles | [Better Auth](https://better-auth.com/docs/plugins/organization) | Has ready-made modules for organisations with members and roles, and for Stripe |
| Scheduled runs | [pg-boss](https://github.com/timgit/pg-boss) | A job queue with cron schedules and automatic retries, stored in the same PostgreSQL |
| Calls to providers | [AI SDK 7](https://vercel.com/blog/ai-sdk-7) | One call for every provider, with their own web search tools and [the source references as a list](https://ai-sdk.dev/docs/ai-sdk-core/generating-text), and ready-made packages for many more providers |
| Settings file | TOML, read with [smol-toml](https://github.com/squirrelchat/smol-toml) | Every string is quoted and indentation means nothing, so a name variant never turns into a number. Used until the interface comes |
| Top-level domains | [tldts](https://github.com/remusao/tldts), with the [Public Suffix List](https://publicsuffix.org) inside it | Tells a domain name in an answer from an abbreviation with a full stop in it, by a list that others maintain rather than one of the project's own |
| Printing | Print CSS | The report page is printed from the browser, with no PDF engine on the server |
| Validation, tests, code style | Zod, Vitest, Playwright, ESLint, Prettier | The command-line tool's default choices |
| Package manager | pnpm | The most common in the Svelte world |
| Web server | Caddy | The same web server as in Konzilo |
| Operation | A Docker image, published on GitHub's container registry, run with Docker Compose together with PostgreSQL and Caddy | The same set-up locally and on a server of one's own |

## Providers and calls

- **A common interface:** every provider is an adapter behind a common interface, so that another can be added without changing other code. The AI SDK is used behind it, as [the known catches](#known-catches) say. The first version has adapters for Claude, ChatGPT and Gemini. The settings switch providers on, and set the model, web search, location and effort of each, one model per provider at a time.
- **How a question is asked:** the question text alone, with no system prompt, in a new conversation. The provider's web search is offered but not forced, so the model decides whether to search, as in the apps. A location is given where the provider takes a country. The reasoning effort is set explicitly, never left to the provider's default, and the longest answer allowed is generous, so that answers are not cut off.
- **A call is a job of its own:** at a run, every question is put to every provider that is switched on, and each such call is a job in pg-boss with retries of its own: up to five attempts with growing pauses, over about two hours. A call fails on an error from the API, a timeout, a rate limit that outlasts the attempts, or an empty answer. An answer that was cut off, or a refusal, is stored as an answer, with the reason it ended, since that is what the provider answered. A failed call is never made up on another day.
- **Complete answers:** when a provider pauses its turn in the middle of a search, as Claude can, the call continues it until it is done, up to five times. The answer's raw response is the list of every response from the provider that the answer was made of.
- **The model that answered:** every answer stores the model asked for and the model the provider reports. When the reported model changes, the worker writes a change record by itself, so that a provider that quietly replaces a model is noticed. The call sends the note of the model as a job, in the transaction that stores its answer, and returns; the worker makes the notes one at a time, in a queue of their own. A note that cannot be made is logged, and the provider's next answer makes it.
- **Links that redirect:** where a provider's source references are redirects of its own, as Gemini's are with web search, the call follows them and stores the final address beside the original, since the redirects may stop working.
- **No batches yet:** the providers' batch APIs would halve the price of tokens, but they are not used in the first version.

## The analysis

The analysis finds the hits in each answer by the rules that [the product requirements](product-requirements.md#measurement-and-metrics) set out.

- **A pure module:** the analysis takes an answer's text and source references, and the organisation's tracked companies with their name variants, the own company's domains with their patterns, and the endings. It uses no database and no clock, and does nothing else. It gives the hits, and where in the text each mention and each web address is, so that the answers view of the third stage can mark them by the same rules. It lies outside the server code, so that the app can use it too.
- **Preparing the text:** the text and the name variants are compared in Unicode normal form NFC, without the invisible formatting characters, which are Unicode's default-ignorable ones. The positions still refer to the text as stored, counted as JavaScript counts a string.
- **Web addresses first:** the analysis finds the web addresses and the email addresses in the text and masks them before it looks for mentions, but leaves a link's text, unless it is itself a web address. A domain name written on its own is a web address only where its last label is a top-level domain in the ICANN part of the Public Suffix List, which tldts holds. One with no port or path that is, all of it, a tracked company's name variant, with or without an ending, by the rules for a mention, is no web address either, also in a link's text: it is left in the text for the search for mentions.
- **Citations:** each web address in the text, with `https://` put before one that has no scheme, and each source reference, a followed redirect by the address it led to, is tested against the pattern of each of the own company's domains, compiled as the import checks it but ignoring case. The patterns are JavaScript's regular expressions, so they are tested in the analysis, never in PostgreSQL, whose regular expressions differ.
- **The version of the rules:** a constant names it, and it is raised with every change to what the analysis finds. Each answer has an analysis record of the version its hits were found by. An answer with no record, or with a record of another version, awaits analysis.
- **The worker's analysis:** a job in a queue of its own works through the answers that await analysis, organisation by organisation, the oldest first, 200 at a time. Each batch is a transaction of its own, which replaces the answers' hits and writes their records. The queue holds at most one job waiting to start and runs one at a time. A call sends the job once its answer is stored and its transaction has committed, and the worker sends it when it starts and every minute, when it plans the runs. So a new answer gets its hits within moments, an analysis that failed is tried again within a minute, and the answers stored before the analysis existed, or analysed by older rules, are analysed as soon as the worker starts.
- **The calls never wait for it:** a call is done, and its answer stored, whatever the analysis does. The analysis only reads the answers, and writes hits and records. One that fails is logged, its latest error is kept for `status` until a batch of the organisation's answers succeeds, or an import works out the hits of all of them again, and the other organisations go on.
- **One lock:** each batch takes the organisation's row lock, the one the import takes, in the same mode, `for no key update`, so that a batch and an import take turns, as two imports do. So no answer is analysed by settings that an import is replacing. The mode still lets a run start and a call store its answer while a batch or an import holds the lock, as [the known catches](#known-catches) say.
- **Recalculation on import:** when an import changes the tracked companies, the name variants, the endings, the domains or their patterns, it works out the hits of every answer of the organisation again, in batches as the worker does, inside the import's own transaction and after the settings and the change records are written. The settings and the hits therefore never disagree, and a failure changes neither. It then prints how many answers held a mention of each tracked company before and after, and how many a citation of the own company. Other changes recalculate nothing, nor does the import of a new organisation, which has no answers.

## Metrics

- **One module:** the metrics are worked out in one module of the server code, which the `metrics` command uses now and the interface, the report and the exports will use later, so that they never disagree. Their values are never stored. They are worked out in PostgreSQL from the hits, calls and runs when they are asked for, without loading the answers' texts, in one read-only transaction at the isolation level repeatable read, so that they add up even while the analysis writes.
- **What it is asked for:** an organisation, a day, a window length in days, 28 unless another is given, and optionally some providers and some groups. Groups of the same grouping are joined with *or*, and groups of different groupings with *and*.
- **The answers counted:** an answer belongs to the day of its run, which the run stores in the organisation's time zone when it starts, so no time arithmetic is done on the answers. The answers counted are those whose day lies in the window, on or after the measurement start, whose analysis is current, and that pass the filters, however they ended and whoever started their run. A question counts in its current groups.
- **What it gives,** for the window and for the window of the same length that ended 365 days earlier, with the same filters: the basis; for every tracked company the number of answers with a mention, and for the own company also with a citation; and the same by provider, for each provider with answers in either window, and by group, for each group of each grouping and for the answers to questions in no group of it. It also gives the number of answers in the window that await analysis, whether the window begins before the measurement start, and the change records whose day, in the organisation's time zone, lies in either window.
- **Margin of error:** a 95% confidence interval by Wilson's score method, which holds even with few answers and with shares close to zero: method 3 in Newcombe, "Two-sided confidence intervals for the single proportion: comparison of seven methods", *Statistics in Medicine* 17 (1998). A value with no answers has none.
- **Year-on-year change:** the difference in percentage points between a value and the value a year earlier, with a 95% interval by Newcombe's hybrid score method, worked out from the two values' Wilson intervals: method 10 in Newcombe, "Interval estimation for the difference between independent proportions: comparison of eleven methods", *Statistics in Medicine* 17 (1998). There is none where either window has no answers. The tests check both methods against the worked examples in the two papers.

## Data model

All data belongs to an organisation, and the answers are the only source of the metrics. The table shows the most important objects; names and details are settled during the build.

| Object | Holds | Belongs to |
| --- | --- | --- |
| Organisation | The body whose measurement the tool holds, and which owns all other data, with its time zone, endings and measurement start. Its table is Better Auth's | Top of the model |
| User | Sign-in, name and role | Organisation |
| Provider setting | Provider, encrypted API key, model, web search on or off, location and effort | Organisation |
| Tracked company | Name, name variants and whether it is the own company. The own company also has domains, each with its pattern | Organisation |
| Grouping | Name and its groups | Organisation |
| Question | Question text, status (active, paused or deleted), groups, and the days of the week it is asked on | Organisation |
| Schedule | How many times a week every question is put to every provider, and the time of day of the runs | Organisation |
| Run | Day, start time, status and whether it was started by the schedule or by hand | Organisation |
| Call | Question, provider, status, number of attempts, last error, times and use of tokens and searches | Run |
| Answer | The model asked for and the model that answered, the settings it was asked with, time, answer text, source references, the reason it ended and the provider's raw responses | Call |
| Hit | Kind (mention or citation) and tracked company; for a mention the name variant found, and for a citation the domain and the address. One per answer, tracked company and name variant, or per answer, domain and address. It goes when its tracked company or domain goes | Answer |
| Analysis record | The version of the rules the answer's hits were found by | Answer |
| Change record | Date, kind and description of a change to the settings that can affect the metrics | Organisation |
| Destination | Name, address, signing secret and progress | Organisation |

- **Answers never change** once they have been stored. The database refuses to update or remove them, and the analysis only reads them.
- **Hits are derived** from the answers. Writing an answer's hits replaces those it had, in one transaction with its analysis record, so they can be worked out again whenever the settings for hits or the rules change. A delivery of the fourth stage should therefore know a hit by what it is, not by the id of its row: the answer, the kind, and the company and name variant or the domain and address.
- **Metric values are not stored.** They are worked out from the hits when they are asked for.
- **The settings at the time of the call**, that is, model, web search, location and effort, are stored with every answer. Old and new answers can then be compared.
- **Times** are stored in UTC. The organisation's time zone decides only when the runs start and which day an answer belongs to.

## Destinations and deliveries

PostgreSQL is the tool's own database and does not count as a destination. Everything is written there first, and the destinations get copies. A destination thus complements the database and can never replace it, since the tool reads the answers from there.

- **A single mechanism:** the core app has one mechanism for destinations, namely signed deliveries over HTTP to an address that the user states. It is, in other words, a webhook.
- **Receivers:** a receiver is a stand-alone program that takes the deliveries and writes them to a particular store, such as BigQuery. Receivers are projects of their own, never part of the core app. This project supplies none, but documents the delivery format in the README's section on extending, so that anyone can write one.
- **Several at once:** zero, one or several destinations can be connected. Each has its own progress and its own retries. A destination that is down affects neither the collection nor the others.
- **Content:** answers and hits are delivered together with the questions, the groups and the tracked companies, so that the receiver can calculate by group.
- **At least once:** every record has a stable id and is delivered at least once, so that the receiver can discard duplicates. A new or reset destination can be given the whole history.
- **Delivery format:** the format is versioned and documented, since the receivers depend on it.

## The first stage: settings from a file

Until the interface comes in the third stage, an administrator sets the tool up with a file and a few commands.

- **One file per organisation:** a TOML file for each organisation, kept outside the repository and mounted into the containers. The file names its organisation, and the repository holds an example. The worker runs every organisation's schedule, and the commands take the organisation as an argument.
- **Importing:** the command `import` checks the file, shows what it changes, writes the settings to the database and a change record for each change, works out the hits again when the changes affect them, as [the analysis](#the-analysis) says, and says how many calls a month the settings give. The runs read the settings from the database alone, so a broken file never stops the collection.
- **A question is known by its text.** The file gives questions no ids. Any change to the text, beyond spaces at either end, makes a new question; a question removed from the file is deleted, but keeps its answers. Groupings and their groups are declared, so that a misspelt group is an error, not a new group.
- **The endings and the measurement start** are keys of the organisation in the file, and are stored with it, as its time zone is. The endings are a list of letters, the genitive s when the key is left out and none when the list is empty. The measurement start is a day, as `YYYY-MM-DD`, in the organisation's time zone, and there is none when the key is left out. The import checks both, and a change to either is a change record of a kind of its own.
- **The schedule:** one run a day, at a fixed time in the organisation's time zone. A question is put to every provider in the same run. Each question has days of the week of its own, spread as evenly as can be, and keeps them; a new question goes on the days with the fewest. A question can be asked one to seven times a week. A run missed because the tool was down starts when it is back, on the same day; days that have passed are not made up.
- **Commands:** `import` reads the settings file; `run` puts every active question to every provider once, and its answers count like any others; `check` makes one short call per provider to test the key, the model and the web search, and stores nothing; `status` shows the latest runs, the failed calls, how many answers await analysis, with the analysis's latest error while it keeps failing, and the month's use of calls, tokens and searches per provider; `metrics` prints the metrics for a day, a window, some providers and some groups, as the metrics module gives them: the own company's mention rate and citation rate, in all, by provider and by group, the mention rates of all the tracked companies, each with its year-on-year change, and the change records of both windows.
- **API keys:** until the third stage, the keys are environment variables, read from `.env`; the settings view then stores them encrypted in the database. Each provider's variable is `AI_VISIBILITY_<PROVIDER>_API_KEY`, so the first three are `AI_VISIBILITY_CLAUDE_API_KEY`, `AI_VISIBILITY_CHATGPT_API_KEY` and `AI_VISIBILITY_GEMINI_API_KEY`. The prefix keeps them apart from the usual names, such as `ANTHROPIC_API_KEY`, which the providers' own command-line tools read: a `.env` loaded into a shell would otherwise make those tools run on the tool's keys. The code hands each key to its provider itself and never relies on a library's default variable.

## Operation

The project supplies a Docker image with everything the tool needs and a Compose file that runs it together with PostgreSQL and the web server Caddy. Several things follow [Konzilo](https://github.com/konzilo/konzilo), although its stack is a different one: images pinned by digest, hardened containers, Caddy as the only container with ports, health checks, and one-shot services that the others wait for.

- **Services:** one image runs three services. `migrate` applies the database migrations once; `app` is SvelteKit and answers the web; `worker` runs the scheduled runs, the calls, the analysis and the commands. [ADR 0001](adr/0001-run-the-background-jobs-in-a-worker-of-their-own.md) says why the jobs have a process of their own.
- **The same everywhere:** the same set-up runs locally and on a server of one's own, and `docker compose up` should be enough to start it. Where the server stands is not the project's concern.
- **Web server:** Caddy is the only container with ports to the outside, as in Konzilo. A server that has a web server shared by several projects leaves the tool's own Caddy out with an override file of its own.
- **Pinned versions:** the images are pinned to definite versions, and the packages to exact ones, so that every installation runs the same thing. GitHub Actions builds the image and publishes it on GitHub's container registry for each release.
- **Hardened containers:** as in Konzilo, the containers have read-only file systems, drop every capability and cannot gain new privileges.
- **Backup:** `bin/backup` writes a complete dump of the database to standard output, and `bin/restore` restores one, so that any backup tool can take the dump. Both run `pg_dump` and `pg_restore` in the database's container, whose versions match the server's, so the host needs only Docker. The restore goes into a new database, which takes the old one's place only once the restore has succeeded, so a failed restore loses nothing. The project is tied to no storage. How often and where to is a matter for whoever runs it. The README says clearly that it must be done, since the answers cannot be collected again, and shows an example with restic.
- **Health:** `/health` answers whether the day's scheduled run has been made and how many of its calls failed, so that a monitor outside the server can raise an alarm.

## Prepared for SaaS

The first version is built for Kntnt's customers in one installation, each customer an organisation of its own, and should not need rewriting for a service open to many. Only what is cheap now and expensive to change later is done from the start.

| Area | Done now | Waits until the SaaS stage |
| --- | --- | --- |
| Several organisations | All data is marked with its organisation, and every user has a role | Self-registration and invitations |
| Payment | Nothing | Subscriptions through Stripe |
| API keys | Encrypted storage, own keys per organisation, from the third stage | A decision on whether the service should provide the keys |
| Cost control | Every call's use of tokens and searches is logged | Quotas per organisation |
| Operation | Docker Compose with the app, the worker, PostgreSQL and Caddy | More workers, if needed |

## Known catches

Checked on 9 December 2026:

- **SvelteKit 3 is new.** Version 3.0 came on 1 October 2026. [Remote functions](https://svelte.dev/docs/kit/remote-functions), a new way of calling server code from components, are still experimental. Build on load functions and form actions.
- **Drizzle has not reached 1.0.** Version 1.0 is still a [release candidate](https://releasebot.io/updates/drizzle). Start on the stable 0.x line and pin the version.
- **AI SDK moves fast.** Version 7 came on 25 June 2026. Pin the version and put the calls behind an interface of the project's own for each provider.
- **SvelteKit 3 has new imports.** `$lib` has become Node's own `#lib`, and imports need file extensions. Code that the worker shares with the app reads its configuration from `process.env`, not from `$app/env/private`, which exists only inside SvelteKit.
- **shadcn-svelte shows `$lib`.** Its documentation still does, but it installs cleanly on SvelteKit 3 with `#lib`: the aliases in `components.json` point there, so `shadcn-svelte add` writes `#lib` imports. It writes the packages it adds as ranges, which must then be pinned, and the components it adds must be formatted with Prettier. ESLint's rule against links without `resolve()` is off for them.
- **Gemini's model and Claude's pauses.** The AI SDK reports the model asked for, not the one Gemini used; that is in the raw response's `modelVersion`. It reports a turn that Claude paused as finished; the raw finish reason, `pause_turn`, tells them apart.
- **Better Auth's dates are timestamps.** The organisation's own columns, such as its time zone, endings and measurement start, are declared as additional fields in Better Auth's configuration, from which `pnpm auth:schema` writes their schema. Its `date` type is a timestamp, not a day, so the measurement start is text, as `YYYY-MM-DD`.
- **A long import delays the analysis and the note of the model.** An import that changes what counts as a hit works out the hits of every answer of the organisation inside its own transaction, which takes longer the more answers the organisation has. Until it commits, it holds the organisation's row `for no key update`, as each batch of the worker's analysis does, so the analysis of the organisation's answers waits for it. A run that starts does not wait, since the checks of its foreign keys take the organisation's row and its questions' rows only `for key share`, which the import's locks allow; nor does a call that stores its answer, which touches nothing the import holds. A run that falls due meanwhile therefore starts at once, but with the questions and providers from before the import. The import also holds its provider settings, and the model each provider last reported is kept with them, so the note of that model waits for the import. The call does not: it sends the note as a job with its answer and is done, so it never holds one of the provider's calls at once while the note waits. The notes are made one at a time, in a queue of their own, so those of other organisations wait behind the note that waits, and all are made once the import is done. A note's job that a worker stopped meanwhile cuts short is run again when the worker is back.
- **Bun is not the runtime.** [Bun's own guide](https://bun.sh/guides/ecosystem/sveltekit) points to the adapter svelte-adapter-bun, which is not one of SvelteKit's official ones. The code should be kept free of Bun-specific APIs, so that the switch can be made later.

## Development

Claude Code writes the code; it is not written by hand.

- **Conventions:** the project's conventions for Claude Code are in [`AGENTS.md`](../AGENTS.md), which `CLAUDE.md` links to.
- **Svelte's plugin:** [Svelte's official plugin for Claude Code](https://svelte.dev/docs/ai/mcp) should be installed. It provides current documentation and checks of the Svelte code, which makes up for SvelteKit 3 being new.
- **Tests:** the analysis and the metrics must have automated tests, since the metrics are the core of the tool. The analysis is tested as the pure function it is, on answers made up in the forms the providers actually write, with no database. The metrics and the rest are tested against a real PostgreSQL. The calls to providers are tested against real responses recorded once, and the tests never call the providers. GitHub Actions runs the linting, the type check and the tests for every pull request.
