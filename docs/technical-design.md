# Konzilo AI Visibility – technical design

Version 0.12 · 15 December 2026 · Thomas Barregren

This document says how the first version of Konzilo AI Visibility is to be built. [The product requirements](product-requirements.md) say what it is to do and why, and [the glossary](../GLOSSARY.md) defines the words both use. The technical choices are proposals that whoever builds the tool may revisit in the light of the project's actual state.

## Overview

The stored answers are the only source of what the tool shows, exports, prints and delivers. The flow runs from the settings to the metrics and on to the output:

```mermaid
flowchart LR
    settings["Settings, from the<br>interface or a file:<br>questions, tracked brands,<br>endings, domains, schedule,<br>provider settings"]
    run["Run"]
    providers["Providers, such as<br>Claude, Gemini, ChatGPT"]
    answers[("Answers,<br>stored unchanged")]
    analysis["Analysis:<br>hits and metrics"]
    output["Interface, printouts<br>and exports"]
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
| DRY | Metrics are calculated in one place, and the counts on a page, the answers behind them, the exports and the deliveries' daily counts come from it. The settings are changed through one module, by the interface and the import alike, and the change records' words are made in one place. One module writes every line of the log, and every page treats the outcome of its requests through one module. A printout is the page itself, under print CSS |
| SOLID | The providers sit behind a common interface, which also declares what Settings shows of each, the receivers behind a single delivery format, and the exports' formats behind writers that know nothing of the files. Collection, analysis and presentation are kept apart |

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
| Database | PostgreSQL with [Drizzle ORM](https://orm.drizzle.team) | Holds the installation's data and also carries the job queue |
| Sign-in and roles | [Better Auth](https://better-auth.com) with its [organisation plugin](https://better-auth.com/docs/plugins/organization) | Has sign-in with email and password, sessions and rate limiting ready-made, and members with roles. The plugin is kept with one organisation, as [ADR 0002](adr/0002-hold-one-organisation-per-installation.md) says |
| Scheduled runs | [pg-boss](https://github.com/timgit/pg-boss) | A job queue with cron schedules and automatic retries, stored in the same PostgreSQL |
| Calls to providers | [AI SDK 7](https://vercel.com/blog/ai-sdk-7) | One call for every provider, with their own web search tools and [the source references as a list](https://ai-sdk.dev/docs/ai-sdk-core/generating-text), and ready-made packages for many more providers |
| Settings file | TOML, read with [smol-toml](https://github.com/squirrelchat/smol-toml) | Every string is quoted and indentation means nothing, so a name variant never turns into a number. Read by `import` and written by `settings`, beside the interface's Settings |
| Top-level domains | [tldts](https://github.com/remusao/tldts), with the [Public Suffix List](https://publicsuffix.org) inside it | Tells a domain name in an answer from an abbreviation with a full stop in it, by a list that others maintain rather than one of the project's own |
| An answer's Markdown | [mdast-util-from-markdown](https://github.com/syntax-tree/mdast-util-from-markdown) with GFM, and [sanitize-html](https://github.com/apostrophecms/sanitize-html) | Gives a syntax tree that keeps each node's offsets in the text, so that the hits can be marked where the analysis found them. The tool writes the HTML itself, and sanitize-html then keeps only the elements and attributes it allows |
| A question's correction | [damerau-levenshtein](https://github.com/tad-lispy/node-damerau-levenshtein), under BSD-2-Clause | Counts how many letters a word of a changed question differs by, for [the correction rule](#questions-corrections-and-archived-questions), by a measure that others maintain |
| Encrypted API keys and destinations' secrets | Node's own `crypto`: AES-256-GCM, under a key derived with HKDF | An authenticated cipher that needs no package beside Node |
| Exports | [csv-stringify](https://csv.js.org/stringify/) for CSV and [write-excel-file](https://gitlab.com/catamphetamine/write-excel-file) for Excel, both under MIT | Established packages, so that the tool writes neither format by hand. csv-stringify writes RFC 4180 as a stream. write-excel-file writes an .xlsx file with numbers, days and rates as such, and its author's read-excel-file reads it back in the tests |
| Signed deliveries | [standardwebhooks](https://github.com/standard-webhooks/standard-webhooks), under MIT | The package of the [Standard Webhooks](https://www.standardwebhooks.com) specification, whose libraries for many languages let a receiver check the signature without code of its own |
| Printing | Print CSS, and [Paged.js](https://pagedjs.org) for the print preview | Every page is printed from the browser, with no PDF engine on the server. The preview lays the pages out from the same print CSS |
| Validation, tests, code style | Zod, Vitest, Playwright, ESLint, Prettier, and axe-core for accessibility | The command-line tool's default choices |
| The tests' checks of the documents | [Ajv](https://ajv.js.org), under MIT, and [github-slugger](https://github.com/Flet/github-slugger), under ISC | Ajv validates every delivery that the tests make against [the JSON Schema](#deliveries) of a delivery, and github-slugger gives the documents' headings their anchors as GitHub does, for the test of [the documents' links](#development) |
| Package manager | pnpm | The most common in the Svelte world |
| Web server | Caddy | The same web server as in Konzilo |
| Operation | A Docker image, published on GitHub's container registry, run with Docker Compose together with PostgreSQL and Caddy | The same set-up locally and on a server of one's own |

## One organisation per installation

An installation holds one organisation, as [ADR 0002](adr/0002-hold-one-organisation-per-installation.md) records. Whoever measures several runs one installation for each.

- **Where the organisation comes from:** the app and the commands work on the installation's one organisation, the only row of the organisation table. `import` creates it the first time, or the set-up page does, if no import has.
- **Kept for later:** `organisation_id` stays on every row, and so does Better Auth's organisation plugin, so that several organisations could come later by changing where a request finds its organisation, not every query.
- **An installation with several,** from before release 0.3.0, keeps its data until it is split:
  - the worker goes on planning and running all of them;
  - the commands take `--organisation <slug>`, and refuse without it, listing the slugs;
  - `link` refuses;
  - the app shows only a page saying that the installation holds several organisations and must be split, with a link to [the section on splitting an installation](running.md#splitting-an-installation) in the guide to running the tool, which the upgrade notes point to as well.
- **Splitting** needs no code of the tool's own. With the collection stopped, each organisation's new installation restores a dump of the old database, made with `bin/backup`, before it first starts, and SQL that the guide to running the tool gives then removes every other organisation, in one transaction, and the old installation does the same for the one that stays. The database refuses to remove an answer, so the SQL switches that trigger off within its transaction alone; a slug that no organisation has changes nothing.

## Providers and calls

- **A common interface:** every provider is an adapter behind a common interface, so that another can be added without changing other code. The AI SDK is used behind it, as [the known catches](#known-catches) say. The first version has adapters for Claude, ChatGPT and Gemini. The settings switch providers on, and set the model, web search, country and effort of each, one model per provider at a time.
- **What an adapter declares,** beside what it does: its display name, its efforts and the default one, whether it takes a country, the limits of the longest answer, and the defaults for a new card. Settings builds each provider's card from that, and from nothing particular to Claude, ChatGPT or Gemini, so that a provider added later needs no change to Settings.
- **No plug-ins yet:** the adapters stay in the tool's own code. Providers as plug-ins, with Claude, ChatGPT and Gemini shipped with the tool, are the direction beyond the third stage, as [the product requirements](product-requirements.md#providers-and-api-keys) say, and are not built now.
- **How a question is asked:** the question text alone, with no system prompt, in a new conversation. The provider's web search is offered but not forced, so the model decides whether to search, as in the apps. A country is given where the provider takes one. The reasoning effort is set explicitly, never left to the provider's default, and the longest answer allowed is generous, so that answers are not cut off. The call stores the question's text as it asked it, so that an answer from before a correction still shows how its question was worded.
- **A call is a job of its own:** at a run, every question is put to every provider that is switched on, and each such call is a job in its provider's queue in pg-boss, with attempts of its own. A call fails on an error from the API, a timeout, a rate limit that outlasts its deadline, or an empty answer. An answer that was cut off, or a refusal, is stored as an answer, with the reason it ended, since that is what the provider answered. A failed call is never made up on another day.
- **The call's deadline:** an attempt that fails is followed by another while that one can start before the call's deadline, the later of midnight at the end of the run's day, in the organisation's time zone, and two hours after the run started. So a provider that is down for a few hours costs no answers once it is back that day, and a run late in the evening is tried for two hours.
  - **The pauses** start at eight minutes and double, but never exceed an hour, so that a call is made soon after its provider is back.
  - **A failure that trying again can't help,** such as a refused key, fails the call at once, as the call's classification of errors says.
  - **The attempts** are no fixed number, and Status and `status` show those made, also of a call still being tried.
  - **An answer from a later attempt** belongs to its run's day, as every answer does, so that a provider's outage moves no answer to another day. A day is complete once its runs have ended, so a run that started late holds its day's delivery back until at most about two hours after midnight.
  - **Every failed attempt** is logged, with its provider, its question, its run and whether it will be tried again, as [the log](#the-log) says.
- **A call that lost its job:** every minute, the planner finds each call of a run not yet ended that is waiting and has no job in its provider's queue, as when the job used up its retries in the queue. While the call's deadline is ahead, it sends the call a new job. Once the deadline is past, it fails the call with the error "The call was lost from the queue and not made.", and the run then ends as any run does. So no call can keep its run from ending, and the day from becoming complete. A call left running with nobody to end its attempt, as by a worker that crashed, the planner ends as before.
- **Complete answers:** when a provider pauses its turn in the middle of a search, as Claude can, the call continues it until it is done, up to five times. The answer's raw response is the list of every response from the provider that the answer was made of.
- **The model that answered:** every answer stores the model asked for and the model the provider reports. When the reported model changes, the worker writes a change record by itself, made by the provider, so that a provider that quietly replaces a model is noticed. The call sends the note of the model as a job, in the transaction that stores its answer, and returns; the worker makes the notes one at a time, in a queue of their own. A note that cannot be made is logged, and the provider's next answer makes it.
- **Links that redirect:** where a provider's source references are redirects of its own, as Gemini's are with web search, the call follows them and stores the final address beside the original, since the redirects may stop working.
- **No batches yet:** the providers' batch APIs would halve the price of tokens, but they are not used in the first version.

## API keys

Each provider's key comes from `.env` or, from pass 3b, from the interface, and a key in `.env` wins.

- **In `.env`:** each provider's variable is `AI_VISIBILITY_<PROVIDER>_API_KEY`, so the first three are `AI_VISIBILITY_CLAUDE_API_KEY`, `AI_VISIBILITY_CHATGPT_API_KEY` and `AI_VISIBILITY_GEMINI_API_KEY`. The prefix keeps them apart from the usual names, such as `ANTHROPIC_API_KEY`, which the providers' own command-line tools read: a `.env` loaded into a shell would otherwise make those tools run on the tool's keys. The code hands each key to its provider itself and never relies on a library's default variable.
- **The secret:** a key entered in the interface is encrypted with a secret of its own, the optional `AI_VISIBILITY_KEY_SECRET`, which Compose passes to the app and the worker, beside the keys in `.env`, which the app needs too, for the test call and the Overview's note. `.env.example` explains how to make one, such as with `openssl rand -base64 32`. A secret shorter than 32 characters is refused when the app, the worker or a command starts, with one line that says how long it is, how long it must be and how to make one, as [Starting](#starting) says, and the smoke test checks that both start with a secret and without one.
- **Encryption:** the key is encrypted with AES-256-GCM, under a key derived from the secret with HKDF, and stored on the provider's setting with its last four characters and when it was saved. The key itself is never shown or logged again, and `settings` never writes it. The card shows the last four characters and when the key was saved, or that the key comes from `.env` and can't be changed in Settings.
- **Which key is used:** a key in `.env` wins. Otherwise the provider's stored key is used, decrypted when a call is made, not when the worker starts, so that a key saved in the interface is used from the next call without a restart. `check` and [the test call](#editing-the-settings) use the same lookup, the test call with the key in the draft, if one is entered there. Entering a key for a provider whose key is in `.env`, or with no secret set, is an error at the key's field, which is disabled then.
- **A key that can't be read,** since the secret has changed or is missing, makes the card ask for the key again. A call fails with an error that says the key can't be read, which Status shows, and a call with no key anywhere with one that says to enter one in Settings or set the variable.
- **Without a secret,** the key field explains how to set one, and keys in `.env` work as before.
- **No rotation command:** changing the secret means entering the keys again.
- **The destinations' secrets** are encrypted with the same key secret, in the same way, as [Destinations and deliveries](#destinations-and-deliveries) says.

## The analysis

The analysis finds the hits in each answer by the rules that [the product requirements](product-requirements.md#measurement-and-metrics) set out.

- **A pure module:** the analysis takes an answer's text and source references, and the organisation's tracked brands with their name variants and their domains with their patterns, and the endings. It uses no database and no clock, and does nothing else. It gives the hits, and where in the text each mention, each web address and each email address is, so that the answers behind a figure are marked by the same rules. The email addresses add to what it reports but change no hit. It lies outside the server code, so that the app can use it too.
- **Preparing the text:** the text and the name variants are compared in Unicode normal form NFC, without the invisible formatting characters, which are Unicode's default-ignorable ones. The positions still refer to the text as stored, counted as JavaScript counts a string.
- **Web addresses first:** the analysis finds the web addresses and the email addresses in the text and masks them before it looks for mentions, but leaves a link's text, unless it is itself a web address. A domain name written on its own is a web address only where its last label is a top-level domain in the ICANN part of the Public Suffix List, which tldts holds. One with no port or path that is, all of it, a tracked brand's name variant, with or without an ending, by the rules for a mention, is no web address either, also in a link's text: it is left in the text for the search for mentions.
- **Citations:** each web address in the text, with `https://` put before one that has no scheme, and each source reference, a followed redirect by the address it led to, is tested against the pattern of each domain of every tracked brand, compiled as the import checks it but ignoring case. A citation belongs to the brand whose domain matched, so an address that matches the domains of two brands is a citation of each. The patterns are JavaScript's regular expressions, so they are tested in the analysis, never in PostgreSQL, whose regular expressions differ.
- **The version of the rules:** a constant names it, and it is raised with every change to what the analysis finds. Each answer has an analysis record of the version its hits were found by. An answer with no record, or with a record of another version, awaits analysis. Release 0.3.0 raises it, for the competitors' citations, so that the worker analyses every stored answer again at its first start, beside the collection, as at 0.2.0.
- **The worker's analysis:** a job in a queue of its own works through the answers that await analysis, organisation by organisation, the oldest first, 200 at a time. Each batch is a transaction of its own, which replaces the answers' hits and writes their records. The queue holds at most one job waiting to start and runs one at a time. A call sends the job once its answer is stored and its transaction has committed, and the worker sends it when it starts and every minute, when it plans the runs. So a new answer gets its hits within moments, an analysis that failed is tried again within a minute, and the answers stored before the analysis existed, or analysed by older rules, are analysed as soon as the worker starts.
- **The calls never wait for it:** a call is done, and its answer stored, whatever the analysis does. The analysis only reads the answers, and writes hits and records. One that fails is logged, and its latest error is kept for Status and `status`, with since when the analysis has been failing, until a batch of the organisation's answers succeeds, or a save of the settings works out the hits of all of them again, and the other organisations, in an installation that still holds several, go on. An analysis that has failed for an hour or more makes `/health` answer 503, as [Operation](#operation) says, since it leaves new answers uncounted and the deliveries standing still.
- **One lock:** each batch takes the organisation's row lock, the one a save of the settings takes, from the interface or an import, in the same mode, `for no key update`, so that a batch and a save take turns, as two saves do. So no answer is analysed by settings that a save is replacing. The mode still lets a run start and a call store its answer while a batch or a save holds the lock, as [the known catches](#known-catches) say.
- **Recalculation on save:** when a save of the settings, from the interface or an import, changes the tracked brands, the name variants, the endings, the domains or their patterns, it works out the hits of every answer of the organisation again, once however many of its edits call for it, in batches as the worker does, inside the save's own transaction and after the settings and the change records are written. The settings and the hits therefore never disagree, and a failure changes neither. It then gives how many answers held a mention and a citation of each tracked brand before and after, which the import prints and Settings shows as a table. Renaming a tracked brand and swapping the own brand recalculate nothing, nor does any other change, nor the import of a new organisation, which has no answers.

## Metrics

- **One module:** the metrics are worked out in one module of the server code, which the `metrics` command, the interface, the exports and the deliveries use, so that they never disagree. Their values are never stored. They are worked out in PostgreSQL from the hits, calls and runs when they are asked for, without loading the answers' texts, in one read-only transaction at the isolation level repeatable read, so that they add up even while the analysis writes.
- **What it is asked for:**
  - the organisation, and the period's first and last days;
  - the comparison: a year earlier, the previous period, none, or by default the fallback;
  - optionally some providers, some groups and one question, where groups of the same grouping are joined with *or*, and groups of different groupings with *and*;
  - whether to give the daily values.
- **The windows:**
  - The period is the window of its values.
  - A year earlier is the window of the same length that ended 365 days earlier, as the glossary defines the year-on-year change, though the interface calls it "the same dates a year earlier". In a period that spans 29 February, it is one day off the calendar.
  - The previous period is the window of the same length that ended the day before the period began.
  - **The fallback** is a year earlier if that window holds at least one answer counted under the same filters, otherwise the previous period if that one does, and otherwise none.
- **The answers counted:** an answer belongs to the day of its run, which the run stores in the organisation's time zone when it starts, so no time arithmetic is done on the answers. The answers counted are those whose day lies in the window, on or after the measurement start, whose analysis is current, and that pass the filters, however they ended and whoever started their run. A question counts in its current groups.
- **What it gives about the windows:** the period; the comparison, with its kind and days and whether the fallback chose it; whether each of the two kinds of comparison holds any answers; the first day that holds a counted answer at all; the measurement start; and the number of answers in the period that await analysis.
- **The values:**
  - Every tracked brand, in the order of the settings with the own brand first, gets its exposure, mention and citation values.
  - The own brand's three values are also broken down by question, by provider and by group. Questions and providers get a row each when they have answers in the period or in the comparison, and a question's row holds its text, status and groups. Each grouping gets a row per group, and one for the answers in none of its groups.
  - **Each value** holds the answers with a hit and the basis; the rate with its Wilson interval; the comparison's share; and the change, with its Newcombe interval and whether it is clear, which it is when its interval leaves out zero. There is no change without a comparison, or where either window has no answers.
  - **Exposure** counts an answer once when it holds a mention or a citation of the brand, or both.
- **The rest it gives:**
  - each provider's models that answered in the period, each with its first and last day;
  - the change records whose day, in the organisation's time zone, lies in the period or in the comparison, each marked with which;
  - when asked for, the daily values: for every day of the period, the 28-day window ending that day, with its basis and, for every brand and metric, the answers with a hit, the rate and the Wilson interval; and the same for the comparison's days, paired with the period's days by their place in the window. They come from counts per day with a moving sum, not from a query per day.
- **The answers behind a figure** come from a second function of the same module, so that their number always equals the figure.
  - **It is asked for** what the metrics are, and also the figure, a metric and a tracked brand or the basis; optionally its row, a question, a provider, a group or the answers in none of a grouping's groups; and a page.
  - **It gives** the number of answers, and up to 25 answers of the page, newest first by day and time.
  - **Each answer** holds its day and time, provider, the model asked for and the model that answered; the settings it was asked with, how it ended and how its run was started; its question, text and source references, with the addresses that redirects led to; and its hits, with positions for marking: the mentions with their brand and name variant, the web addresses with the brand and domain they cite, or none, and the email addresses.
  - **The positions** come from running the analysis on the answer again with the current settings. Since only answers with a current analysis count, that gives the hits that are stored.
- **Two more functions** of the same module serve [the exports](#exports) and [the deliveries](#destinations-and-deliveries). They are asked for what the metrics are, and use the same answers counted, so that they can never disagree with the Overview:
  - **the daily counts:** for each day, provider and question with answers counted, a row for each tracked brand, also one with no hit, with the number of answers counted and how many of them mention, cite and expose the brand. Unlike the values, they add up to any period or group. A delivery asks for its one day, with no filters, and reads every row at once in its own snapshot;
  - **the answers counted:** every answer counted in the view, oldest first by day and time, with its hits, in pages. They have the same shape as the answers behind a figure, but every one is included. A delivery reads every answer of its day, counted or not, in the same shape, from the same reading.
- **Margin of error:** a 95% confidence interval by Wilson's score method, which holds even with few answers and with shares close to zero: method 3 in Newcombe, "Two-sided confidence intervals for the single proportion: comparison of seven methods", *Statistics in Medicine* 17 (1998). A value with no answers has none.
- **The change:** the difference between a value and the comparison's, as a difference of shares and in percentage points, that is, the year-on-year or the period-on-period change, with a 95% interval by Newcombe's hybrid score method, worked out from the two values' Wilson intervals: method 10 in Newcombe, "Interval estimation for the difference between independent proportions: comparison of eleven methods", *Statistics in Medicine* 17 (1998). There is none without a comparison, or where either window has no answers. The tests check both methods against the worked examples in the two papers.

## Exports

A user downloads the answers, the figures or the daily counts from the Overview, as CSV, Excel or JSON, and the `export` command writes the same files, as [the product requirements](product-requirements.md#exports) say.

- **One module,** the export module in the server code, which the app and the `export` command both use. It takes what the metrics take: the organisation, the period, the comparison, the providers, the groups and a question. It also takes the file: the answers, the figures or the daily counts, and when it is made. It gives what the file holds, its title, its columns and its rows, which a writer turns into a format. The title is the file's name as a person reads it, in each language, from the same list of names as the Download menu's. What the file holds is the organisation, with its time zone, the file, the period, the comparison, the filters and when it was made; the comparison is the figures' own, the one chosen or the fallback, and the answers and the daily counts hold none. Each column has its heading in English and, but a grouping's, in each language, and says what it holds: text, a day, a time, a number, a rate, which is a share or a difference of two, or detail. The rows come in pages and are never all held in memory.
- **Where the rows come from:** the metrics module, so that a file never disagrees with the Overview. The answers come from the answers counted, the daily counts from the daily counts, and the figures from the metrics with the daily values, flattened into rows. The answers counted and the daily counts read the scope and what their rows refer to in one snapshot, and their rows page by page, each page in a snapshot of its own. The metrics module reads an answer's hits one way for the Overview, the answers file and [a day's delivery](#deliveries) alike: brand by brand in the order of the settings, the own brand first, each brand's mentions by name variant, and then its citations, by its domains in the order of the settings and by address.
- **The columns of the answers:**
  - the answer's id, its day, and its time: in UTC as ISO 8601 in CSV and JSON, and in the organisation's time zone in Excel, which names the zone in the heading;
  - the provider, the model asked for, the model that answered, the effort, web search and the country;
  - how the run was started and how the answer ended;
  - the question's id, the question's text now, and the text it was asked as;
  - a column per grouping, with the question's group in it, or empty;
  - the text, and the source references, one per line, each an address followed, after a space, by the address a redirect led to, where one was followed;
  - for each tracked brand, in the order of the settings, `mention: <name>` and `citation: <name>`, each 1 or 0.

  In JSON, each answer also holds its hits in detail: for a mention, the tracked brand and the name variant; for a citation, the tracked brand, the domain and the address.
- **The columns of the figures,** one row per value that the Overview can show under its filters:
  - the breakdown: total, brand, question, provider, group or daily;
  - the row: the question's id and text, the provider, the grouping and group, or the day, each in a column of its own, which a row of another breakdown leaves empty; a brand's row is its tracked brand, and a grouping's row for the answers in none of its groups leaves the group empty;
  - the tracked brand's id and name, and the metric;
  - the answers with a hit, the basis, the rate, and the rate's lower and upper bounds;
  - the comparison's kind, `year` or `previous`, and its answers with a hit, basis and rate;
  - the change, its lower and upper bounds, and whether it is clear, as 1 or 0.

  Rates are shares between 0 and 1, and the change and its bounds are differences of them, between −1 and 1, in the same unit, so that a spreadsheet shows them alike, where the Overview gives the change in percentage points. The rows come in the order of the breakdowns above, and a breakdown's rows are those that the Overview's tables can show: of what has answers in the period or in the comparison. A value with no comparison, or whose comparison has no answers, leaves the comparison's columns empty, and one with no change, such as a daily value, leaves the change's.
- **The columns of the daily counts:** the day; the provider; the question's id and text; a column per grouping; the tracked brand's id and name; whether it is the own brand, as 1 or 0; and the answers, mentions, citations and exposures.
- **The writers** know nothing of the files' content, so that every file comes in every format alike. Each takes what the file holds, its title, the columns and the rows, and the reader's language, which only Excel uses, so that the `export` command can ask for English. A column may hold detail rather than a value, as the answers' hits are, which JSON writes and CSV and Excel leave out. CSV and JSON stream, a page of rows at a time, so a file of any size takes little memory. Excel's writer makes its file as a whole: it reads every row first, holds the table in memory while it makes the file, and may refuse a table it can't hold, or one that would need more memory than its limit, so CSV or JSON suits a very large file.
  - **CSV** follows RFC 4180: comma-separated, a point for decimals, CRLF line endings, UTF-8, and a header row in English. Days are written `YYYY-MM-DD`, times in UTC, and numbers without thousands separators. csv-stringify writes it, as a stream.
  - **Excel** is an .xlsx file with one sheet for the table, named by the file's title, written by write-excel-file. Its headings are in the reader's language, numbers are stored as numbers, rates, the change and its bounds among them, are formatted as percentages and days are dates. A second sheet says what the file holds. A rate is a share formatted `0.0%`, which Excel writes with the reader's decimal mark, a time a date and time in the organisation's time zone, and a heading of a time names the zone, such as `time (Europe/London)`. A text longer than Excel allows, 32,767 characters, is cut and ends with ` […]`, and the second sheet notes how many were. A table longer than a sheet allows, 1,048,575 rows after the headings, is refused, with a message that says to choose a shorter period or CSV. write-excel-file makes the file as a whole, so the table is held in memory while it is made.
    - **The writer's limit of memory:** as it reads the rows, the writer estimates the memory that the file will need, from its cells and the length of their text, and refuses the file once the estimate passes its limit, with a message that says to choose a shorter period, or CSV or JSON, as it refuses a table longer than a sheet. The limit is a constant in the writer, not a setting, set by measurement so that a file at the limit makes the app's memory grow by at most about 500 MB, and a server with 2 GB keeps running while it is made. It is set for one file, so two made at once can each use it. A table longer than a sheet would pass it, so it is the limit of memory that refuses such a table now.
    - **What fits:** the estimate weighs a row, an empty cell, a cell with a value and a character of text, and the weights were raised until every file at the limit, of eight kinds of table, made the heap grow by at most 500 MB, with a margin for the spread between runs. A measurement test, run on demand and by CI in a job of its own, makes those files, each in a Node process of its own, with the heap that Node gives itself on a server with 2 GB, and fails where one makes the heap grow by more than the limit, so that the limit stays proven. On 15 December 2026 the heap grew by at most 386 MB, and in the app's image, in a container limited to 2 GB, by at most 381 MB. A typical measurement's file then holds about 5,600 answers, some 18 weeks, or about 80 days of daily counts, which [the guide to using the tool](using.md#what-fits-in-an-excel-file) gives.
  - **JSON** is one document, written as a stream, with keys in English. At its top it says what it holds: the format's version, now 1, the organisation, the file, the period, the comparison, the filters, when it was made, in UTC as ISO 8601, and the columns, each with its name, which is its heading in English, and what it holds. The rows follow, one per line, each an object keyed by the columns' names; where columns share a heading, the second is named such as `Area (2)`, the third `Area (3)`.
- **File names** take the form `<slug>-<file>-<first day>-to-<last day>.<csv|xlsx|json>`, such as `example-daily-counts-2026-09-01-to-2026-11-30.csv`.
- **The download** is a GET request under the Overview, `/download`. It takes the Overview's query string keys, the file and the format, as `file` and `format`, such as `/download?file=daily-counts&format=csv&from=2026-09-01&to=2026-11-30`, and every signed-in user may make it. A value the Overview would fall back from falls back the same way here, so the period ends yesterday at the latest. The response is an attachment, streamed, so that a large download starts at once and doesn't time out. A file that its format can't hold, or that passes the Excel writer's limit of memory, is refused with 422 and the writer's message, in the user's language, which SvelteKit gives as JSON to a fetch. A CSV or JSON download whose rows fail midway ends its stream with an error, so that the browser ends the download as failed rather than as a whole file, and the failure is logged with an error ID.
- **The Download menu** sits beside Print on the Overview and isn't printed. It lists the three files, each in its three formats. CSV and JSON are links, which the browser downloads as they stream. Excel is fetched, with a toast while the file is made, and saved under the name the response gives; a refusal's message, or a failure, takes the toast's place.
- **The `export` command** writes the same files to standard output, as [the commands](#settings-from-a-file-and-the-commands) say.

## Data model

All data belongs to an organisation, and the answers are the only source of the metrics. The table shows the most important objects; names and details are settled during the build.

| Object | Holds | Belongs to |
| --- | --- | --- |
| Organisation | The body whose measurement the installation holds, and which owns all other data, with its time zone, endings and measurement start. An installation holds one. Its table is Better Auth's | Top of the model |
| User | Name, email and password, in Better Auth's tables for users and accounts | Organisation, as a member with the role `administrator`, `integrator` or `observer` |
| Session | A user's sign-in, in Better Auth's table, for 30 days and renewed with use | User |
| Link | A set-up or password link, in a table of the tool's own: its purpose, the user for a password link, a hash of its token, its expiry and when it was used. The token itself is never stored | The installation, and a password link its user |
| Provider setting | Provider, whether it is switched on, model, effort, web search on or off, country, the longest answer, and the model the provider last reported. From pass 3b also the API key entered in the interface, encrypted, with its last four characters and when it was saved, and when the provider was last tested and which model answered | Organisation |
| Tracked brand | Name, name variants and whether it is the own brand, and its domains, each with its pattern | Organisation |
| Grouping | Name and its groups | Organisation |
| Question | Question text, status (active, paused or archived), groups, and the days of the week it is asked on | Organisation |
| Schedule | How many times a week every question is put to every provider, and the time of day of the runs | Organisation |
| Run | Day, start time, status and whether it was started by the schedule or by hand | Organisation |
| Call | Question and the question's text as it was asked, provider, status, number of attempts, last error, times and use of tokens and searches | Run |
| Answer | The model asked for and the model that answered, the settings it was asked with, time, answer text, source references, the reason it ended and the provider's raw responses | Call |
| Hit | Kind (mention or citation) and tracked brand; for a mention the name variant found, and for a citation the domain and the address. One per answer, tracked brand and name variant, or per answer, domain and address. It goes when its tracked brand or domain goes | Answer |
| Analysis record | The version of the rules the answer's hits were found by | Answer |
| Analysis failure | The latest error of the organisation's analysis, when it was, and since when the analysis has been failing, kept until a batch of its answers succeeds | Organisation |
| Change record | Date and kind of a change to the settings that can affect the metrics; from release 0.4.0, who made it and what changed, as data, and before it an English description. A change to any brand's domains or patterns is of the kind `domain`, and one to the tracked brands of the kind `tracked-brand` | Organisation |
| Destination | Name, unique in the organisation, and address; its secret, encrypted with the key secret; its first day, and whether it gets the answers and the revisions; whether it is switched on; its progress: the next day to deliver; the delivery being made, which it keeps while the delivery is tried again: its id, its body as the JSON first sent, what it was made after, and its day where it is a revision; the attempts at it and when it is tried again, since when it has been failing, the latest error and when it last delivered; and who changed it last, and when | Organisation |
| Day delivered | A day sent to a destination, by the latest delivery of it that the receiver took, of whatever kind, with a digest of the daily counts sent and one of the answers' hits sent, if any were; the version of the rules, the organisation's latest change record and how many times the day had been noted, as it was sent; and when it was last sent, for [the revisions](#revisions) | Destination |
| Noted day | A day whose hits or daily counts may have changed, which the analysis, a save's recalculation or a change of the measurement start notes, with how many times it has been noted, for the revisions | Organisation |
| Worker's heartbeat | The time the planner last began to plan, which it notes each minute before it plans anything, in a row of the tool's own, for `/health` and the worker's health check | The installation |
| Latest release | When the worker last asked GitHub for the latest release, and the tag that the last answer it could read gave, whatever its form, in a row of the tool's own, for [the latest release](#operation) in Status and `status` | The installation |

- **Answers never change** once they have been stored. The database refuses to update or remove them, and the analysis only reads them.
- **Hits are derived** from the answers. Writing an answer's hits replaces those it had, in one transaction with its analysis record, so they can be worked out again whenever the settings for hits or the rules change. A delivery therefore knows a hit by what it is, not by the id of its row: the answer, the kind, and the brand and name variant or the domain and address.
- **Metric values are not stored.** They are worked out from the hits when they are asked for.
- **The settings at the time of the call**, that is, model, web search, country and effort, are stored with every answer. Old and new answers can then be compared.
- **Times** are stored in UTC. The organisation's time zone decides only when the runs start and which day an answer belongs to.
- **Names are labels:** each tracked brand, domain, grouping, group and question has an id of its own, by which [the settings module](#editing-the-settings) knows it, so that renaming a tracked brand, grouping or group keeps its contents and its hits.
- **The order of the settings:** each provider setting, grouping, group, tracked brand, domain and question holds its place in the order the settings file gives them, which the import writes. A provider left out of the file comes after those it gives, and so does a question that the import archives, while a question archived already keeps its place. A new item added in Settings goes last in its list, and only the settings file changes the order. Where the settings' order is wanted, the tool lists them by it, never by name, and the own brand first. An order alone changes nothing that is measured, so it makes no change record.
- **The renames of release 0.3.0:** the table of tracked companies, with its columns, foreign keys and index, takes the name of tracked brands; the location columns of the provider settings and of the answers take the name country; and the change records of the kind `tracked-company` become `tracked-brand`. New descriptions say brand and country, and old records keep their wording. Renaming a column changes no stored value, so the rule that answers never change is unaffected, and collection goes on without a new import.
- **The changes of release 0.4.0:**
  - `question_status`'s `deleted` becomes `archived`;
  - `call` gets the text of the question it asked. The migration fills it in for the calls already stored with their question's text today, which is safe since no question could be corrected before;
  - `provider_setting` gets the encrypted key, its last four characters, when it was saved, when the provider was last tested and the model that answered;
  - `change_record` gets its data, who made it and a number that keeps the records saved together in the order they were made, and its description becomes optional, a check holding each record to either its data and who made it, or a description.

  The answers are not changed, so the rule that the database refuses to change or remove an answer stays.
- **The changes of the fourth stage:**
  - a member's role may be `integrator`, which needs no migration, since the column is text;
  - a table of destinations, one of the days delivered to each destination, with their digests, and one of each organisation's noted days;
  - a destination keeps the delivery being made, its id, body and what it was made after, all three or none, which a check holds. A destination that was making a delivery when this was added, which kept no body, sets it aside, and makes the next anew, with an id of its own.

  The answers don't change, so the rule that the database refuses to change or remove an answer stays.
- **The changes of the fifth stage,** in one migration:
  - the row of the worker's heartbeat;
  - the analysis failure keeps since when the analysis has been failing, beside its latest error.

  The answers don't change, so the rule that the database refuses to change or remove an answer stays.
- **The change after 0.7.0:** the row of the latest release, missing until the worker first asks GitHub. The answers don't change.

## Sign-in, users and roles

- **Accounts:** Better Auth with email and password, and public sign-up switched off. Users are made only on the server, by the set-up page and by administrators. Better Auth's tables for users, sessions, accounts and members are used as they are, and a member's role is `administrator`, `integrator` or `observer`.
- **Passwords** have at least 12 characters and no other rules, and Better Auth hashes them.
- **Sessions** last 30 days and are renewed at most once a day when used. Better Auth's secure cookies are used as they are, and `BETTER_AUTH_SECRET` signs them.
- **Rate limiting:** Better Auth's rate limiting is on, with its stricter limits for sign-in, keyed by the client's address as Caddy forwards it. Caddy drops any `X-Forwarded-For` that a client sends and sets the address the request came from. Better Auth keeps the counts in the app's memory, and limits only what comes through its HTTP handler, so the actions that sign in and change one's own password call the handler, with the browser's headers, rather than Better Auth's API. Its stricter limits cover changing a password too. The handler is mounted at no address of its own, so that no other endpoint of Better Auth's, such as the organisation plugin's, can be reached.
- **One message:** signing in with an unknown email or a wrong password gives the same message, "Wrong email or password.", so that nobody can find out who is a user.
- **Every request:** the server hook resolves the session, and the user's role from the database, so that a user removed or demoted loses their access at their next request.
  - Every page except sign-in, set-up, set-password, `/health`, the error pages and the static files sends a visitor without a session to sign-in, which then returns them to the page they asked for, if it is a path of the tool's own, and every other action and endpoint refuses one, as [Security](#security) says. A request that a page's own script makes without a valid session gets 401 instead, as [When the sign-in has ended](#when-the-sign-in-has-ended) says.
  - The Settings and Status pages and their actions answer 403 to observers and integrators.
  - The Destinations page and its actions answer 403 to observers.
  - The answers behind a figure and the downloads need a session, as every page does.
- **Behind Caddy:** SvelteKit and Better Auth are given the installation's public address, so that their checks of a request's origin hold behind Caddy.
- **Users** are managed in the Users section of Settings, for administrators. From pass 3b the other sections can be edited too, as [Editing the settings](#editing-the-settings) says, but users stay outside its draft, and each change to them takes effect at once.
  - **Adding a user** takes their name, email and role, any of the three, observer by default, and gives a link for choosing a password, valid once and for 7 days, which the administrator passes on, since the tool sends no email. An email already in use, in any case, is an error.
  - **A new password link** for any user is made the same way.
  - **A change of role** takes effect at once.
  - **Removing a user** deletes their account, sessions and membership. An administrator may remove themselves while another administrator remains, and is then signed out.
  - **The last administrator** can be neither removed nor demoted, to integrator or to observer, and the server refuses both. It locks the memberships of the organisation's administrators while it checks, so that two administrators who demote or remove each other at once can't leave none.
- **The integrator,** a third role, as [ADR 0005](adr/0005-let-an-integrator-connect-the-destinations.md) records, ranks below the administrator. An integrator sees all that an observer sees, may download and print as an observer may, and also connects, changes and removes the destinations, sees their secrets, makes new ones and asks for their deliveries again, but changes nothing else. So Settings and Status stay for administrators, Destinations is for administrators and integrators, and everything else is for every user.
- **Choosing a password:** the set-password page, reached by a password link, asks for the password twice, signs out the user's other sessions, signs them in and lands on the Overview. A used or expired link gives a page that says to ask an administrator for a new one. Changing one's own password, from the user menu, takes the current one and also signs out the user's other sessions.

## Setting up with `link`

- **`link`** prints the set-up link of an installation with no administrator. It is valid once, for 24 hours, and a new one voids the one before. Once an administrator exists, the command refuses and says to name a user's email.
- **`link <email>`** prints a set-password link for that user. It is valid once, for 24 hours, and voids the user's earlier links. An unknown email is an error.
- **The address:** the links are built from the installation's public address, which Compose gives the worker as it gives the app.
- **The token** is 32 random bytes in the link's fragment, as in `/set-up#…` and `/set-password#…`, so that it never reaches a server log or a referrer. The page posts it, and the database holds only its hash.
- **The set-up page** asks for the user's name, email and password and, when there is no organisation yet, for the organisation's name and time zone, from a list of every time zone that defaults to the browser's. It creates the user, their membership as administrator and, if needed, the organisation, then signs the user in and lands on the Overview.
- **An organisation made there** gets a slug from its name, the endings `["s"]` and no measurement start. It has no schedule, providers, brands or questions, and the worker plans no runs for it until it has a schedule, from Settings or an import.
- **Before set-up,** a fresh installation shows only a page that says to run `link` on the server.

## The interface

- **Server code** is built on load functions and form actions, as [the known catches](#known-catches) say.
- **Routes:** `/`, the Overview, with [the downloads](#exports) under it at `/download`; `/settings`, Settings; `/status`, Status; `/destinations`, Destinations; `/sign-in`; `/set-up` and `/set-password`, the link pages; and `/health`, as before. Error pages, for an address that doesn't exist (404), access refused (403) and an error (500), are in both languages, and a signed-in user sees them with the page header. Where the server hook itself fails, such as when the database can't be read, a request for a page gets an error page of the tool's own, 500, in the user's language and drawn without the app's style sheet, and where even the error page can't be drawn, SvelteKit's static fallback page, which is the tool's own too. No error page shows what went wrong, which goes to the log, but the page of an unexpected error shows its error ID, as [Error IDs](#error-ids) says.
- **The Overview** takes everything it shows from the metrics module. Its state lives in its query string, with short keys, so that a view can be bookmarked or sent. A key is left out at its default, and an invalid value falls back to the default. The sort order and the side sheet are not kept there.

  | Key | Holds | Left out when |
  | --- | --- | --- |
  | `p` | a preset: `28`, `tq`, `lq`, `ytd` or `12m` | the last 90 days |
  | `from`, `to` | a period of the user's own, as `YYYY-MM-DD` | the period is a preset |
  | `cmp` | `year`, `prev` or `none` | the fallback decides |
  | `prov` | provider names, comma-separated | all providers |
  | `q` | a question's id | no single question |
  | `g` | groups, as `Area:Payroll\|Tax;Place:Leeds` | `q` is set |
  | `show` | the ids of the competitors shown in the charts, comma-separated, in the order of their colours | none |
  | `m` | the tables' metric: `M` or `C` | exposure |
  | `t` | the table tab: `brand`, `provider` or `group` | by question |
  | `grp` | the grouping of the group table | the first grouping |

  A name in `prov` or `g` that holds a character that separates names there, `,`, `:`, `;` or `|`, or `%`, has it written as `%` and its code, such as `%3A`, so that any name the settings allow round-trips.

  A download takes the same keys, as [Exports](#exports) says, so that it holds what the Overview shows.
- **The page header** links to Settings and Status for administrators, and to Destinations for administrators and integrators.
- **The links to the guides:** **Help** in the user menu opens the guide to using the tool, Destinations links to the guide to writing a receiver, and the pages that say the tool isn't set up, or that the installation must be split, link to their sections of the guide to running the tool. Each links to the guide on GitHub at the tag of the release that runs, such as `v0.7.0`, through one constant that holds the repository's address, so that nobody reads about another release. A build between releases links to the last release's tag, which its version names. No such link is printed.
- **The warning about a failing destination** shows at the top of every page, to every user, as [Destinations and deliveries](#destinations-and-deliveries) says. The root layout's reading of it can't fail the page: if it fails, the page shows without the warning, and the failure is logged.

- **Charts** are built with shadcn-svelte's chart component, on LayerChart. Each can show as a table, and be read a day at a time with the arrow keys. While any competitor's curve is shown, they draw neither the comparison's curve nor the own brand's band, and the value axis no longer makes room for the band, but the tooltip and the table still give the comparison's values and the own brand's interval.
- **An answer's Markdown** is turned into a syntax tree that keeps each node's offsets in the text, with `mdast-util-from-markdown` and GFM, and the marks of the hits go in by those offsets. Where marks overlap, the longest wins. Rendering happens on the server:
  - headings move down one level;
  - raw HTML becomes text;
  - links may point only to `http`, `https` and `mailto`, and open in a new tab with `noopener noreferrer`;
  - the result passes through a sanitiser before the page shows it.

  Raw text is wrapped monospace, with the same marks.
- **Language:** Paraglide finds the language in a cookie, then in the browser's preferred languages, and falls back to British English. Addresses get no language prefix, so the URL strategy and the reroute that removes the prefix go. Paraglide's languages are `en` and `sv`, the language alone, so that it finds them among the browser's languages from any variant, such as `sv-FI` or `en-US`. The switch in the user menu sets the cookie, and the page's `lang` is `en-GB` or `sv-SE`. Numbers and dates are written with `Intl` in the language, as British English and as Swedish in Sweden write them, through shared functions in `src/lib/format.ts`. Every source text is in British English and has a Swedish translation in the glossary's Swedish terms.
- **Look and theme:** shadcn-svelte's components, with their theme variables set to the project's colours, in which every text has a contrast of at least 4.5:1 and every chart mark at least 3:1. The tests check every tracked brand's curve, not only the own brand's, against the card, and every mark drawn with the band against the band too, in both themes. The choice of light, dark or auto is kept in the cookie `kav-theme` for a year, and the server draws the right theme from it, so there is no flash. Auto follows the system's setting.
- **Accessibility:** the goal is WCAG 2.2 AA, and every view is checked with axe-core, in both themes.

### Error IDs

- **SvelteKit's `handleError` hook** gives every unexpected error an error ID of eight characters, letters and digits. It logs a line with the error ID, the method, the route, the user's role, or none, and the error's message and stack, without the values of a database query. It gives the page the generic message and the error ID, never the error itself.
- **The page shows the error ID,** as "Error ID: 7F3A9C2D": the error pages, the messages of failed actions and the hook's own failure page alike, in both languages, so that the user has something to quote and whoever runs the tool finds the line.
- **SvelteKit's static fallback page,** shown when even the error page can't be drawn, is the tool's own. It holds its text in British English and Swedish, and the error ID where SvelteKit gives it one, in both, as "Error ID: 7F3A9C2D · Fel-ID: 7F3A9C2D", which the message of an unexpected error carries for it, without the app's style sheet.

### A request's outcome

- **One module decides how a page treats the outcome of a request,** whether an enhanced form action or a fetch. It sorts each outcome into one of these:
  - success;
  - a refusal with errors at their fields, as before;
  - the sign-in has ended;
  - access refused;
  - an unexpected error, with its error ID;
  - no answer, from a network error or a time limit.

  Every page that makes requests of its own uses it, so that Settings, its users forms, Destinations, Status, the Download menu, the side sheet and the set-up and password pages behave alike.
- **No page is replaced by an error page** when an action fails. The message shows where the user is, as a toast or inline, with the error ID of an unexpected error, and what was typed stays, the draft in Settings among it, also when one of the users forms fails. Nor is it where the page's data can't be loaded again after an action that succeeded: Settings loads it only once a request has shown that the tool can be reached, and Destinations and Status from an action of their own, and the page otherwise stays as it is. A load that fails as the user arrives still gives the error page.
- **The time limits** of the requests, in one table, `timeLimits` in `src/lib/outcome.ts`, which every page takes them from:
  - a review, the check of the draft, and asking whether a save whose answer was lost was saved, 30 seconds;
  - a save, 10 minutes, since it may make test calls and recalculate;
  - the forms of the Users section, and changing one's own password, 30 seconds;
  - a test delivery, 45 seconds, and Destinations' other actions, loading the page again among them, 30 seconds;
  - **Start a run**, 30 seconds, and Status's update, 10 seconds, which is how often it updates;
  - the answers behind a figure, 30 seconds;
  - an Excel download, 10 minutes;
  - signing in again in the dialog, and opening a set-up or password link, 30 seconds;
  - the check, before a page's data is loaded again, that the tool can be reached, 30 seconds.

  A request that passes its limit is an outcome with no answer.
- **An outcome that isn't known,** where no answer came, is said to be so:
  - **A save:** the page says that it can't yet tell whether the settings were saved, and asks the tool every three seconds, or at once when the browser is back online, until it can be reached. The app keeps the saves under way in its memory, and waits up to 20 seconds for one of the organisation's to end, since a save goes on when the connection to its page is lost. It then reviews the draft's edits against the settings as they are. If the review finds none of the draft's changes left to make, the page says that the settings were saved and clears the draft. Otherwise it says that nothing was saved, shows the new review and keeps the draft.
  - **A new secret:** the message says that the tool can't tell whether a new secret was made, and to show the secret to see which is in force.
  - **The other actions** in Destinations and Users: the page reloads its data and says what it now shows. A new password link that got no answer can't be shown, so the page says to ask for another, which voids any made meanwhile.
- **Destinations' messages** say what happened: refused for the key secret, refused for access, the destination gone, only where the server says it is, or an unexpected error, with its error ID. The test delivery and **Show the secret** say when they fail, the test delivery in the card and in the dialog alike, and a dialog keeps what was typed.
- **The set-up and password pages** tell apart a link that is used, expired or unknown, which is the page they have; an unexpected error, with its error ID; and no answer, with a button to try again, so that they never stay on "opening".
- **Every message** is in both languages, in `messages/en.json` and `messages/sv.json`.

### When the sign-in has ended

- **The server tells the page.** A request made by a page's own script without a valid session gets 401, which the module for a request's outcome tells apart from any other refusal. Such a request is an enhanced form's, which SvelteKit marks, or a fetch that asks for no page, such as of a file. A navigation, a request for a page's data that following a link makes among them, still goes to sign-in, as before, and so does an action sent from a page without its script.
- **The sign-in dialog:** the page then opens a dialog that says the sign-in has ended, and takes the email and password, with the user's own email filled in. The root layout holds it for every page that a user signed in sees, and one dialog serves every request that finds the sign-in ended meanwhile. Only signing in closes it.
  - It signs in through the same action and Better Auth handler as the sign-in page, under the same rate limiting and with the same message for a wrong email or password, so that it opens no way round them.
  - It keeps the page and its state: the draft, a dialog's fields, such as Destinations', and the section shown.
  - The background check of Settings' draft pauses while the dialog is open, so that no prompt appears unasked.
- **After signing in again,** the page repeats each request that found the sign-in ended, such as the review. Status's update is not repeated, since the next one covers it.
  - If the user who signed in may no longer make it, the page says so and keeps the draft in the tab.
  - If another user signs in, the dialog asks before it reloads the page, since the draft is the first user's: the first user signs in again, or the page is reloaded, with no question from the leave guard.
- **The leave guard** asks only when the user leaves Settings themselves, never because a request found the sign-in ended.
- **The draft** still lives only in the browser tab's memory, as [ADR 0003](adr/0003-save-the-settings-as-one-draft.md) says.

### Security

The tool sends its own security headers, so that they hold behind a shared web server too.

- **The Content Security Policy** is set through SvelteKit's own option, with nonces on dynamic pages and hashes on the inline scripts and styles of pages built ahead, so that an answer or a name with a script in it, if it ever got past the sanitiser, still couldn't run it:
  - `script-src` allows only the tool's own scripts;
  - `style-src` allows inline styles, which the components, the charts and the print preview set;
  - `img-src` allows the tool and `data:`;
  - `connect-src` allows the tool;
  - `object-src` is `'none'`, and `base-uri` and `form-action` allow the tool;
  - `frame-ancestors` is `'none'`, so that no other site can frame the tool.
- **The other headers:** the app's web server, `src/server.ts`, which runs the handler that SvelteKit's adapter-node builds in place of the adapter's own server, sets `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, and `Strict-Transport-Security` for a year where the public address is HTTPS, on every response, before the handler: the static files, SvelteKit's refusal of a form sent from another site and its own response where the hooks fail, which never reach the hooks, among them. It sets the policy too, which the one that SvelteKit gives a page, with its nonces, replaces, so that the hook's own failure page has it, with the inline styles that it allows. A redirect that a hook throws, such as to sign-in, is SvelteKit's own, so that a cookie that a hook set before it goes with it, as when Better Auth deletes the cookie of a session that has ended.
- **The cookies:** the theme cookie and the language cookie are `SameSite=Lax`, and `Secure` where the public address is HTTPS. The session cookie stays as it is.
- **The open routes:** sign-in, set-up, set-password, `/health`, the error pages and the static files alone can be reached without a session. Every other page sends a visitor to sign-in, and every other action and endpoint refuses one. A browser test lists the app's routes and checks each one outside the open list, so that a new route is never open by mistake.

## Editing the settings

From pass 3b, an administrator changes the settings in the interface's Settings, beside the settings file. What they change is kept as a draft and saved together, after a review, as [ADR 0003](adr/0003-save-the-settings-as-one-draft.md) records.

- **One module** reviews and saves every change to the settings, for the interface and the import alike, so that they can never apply different rules. It has two operations:
  - **review** takes the organisation and a set of edits, and gives what saving them would do, against the settings as they are now: the change records, what changes without a change record, such as the organisation's name, the order or an API key, the edits that can no longer be made, whether the hits must be worked out again and in how many answers, which providers will get a test call, the calls a month before and after, and any errors;
  - **save** takes the same edits and who makes them, and writes them in one transaction, with their change records and the recalculation, or refuses with errors and writes nothing.
- **Edits:** an edit names an item by its id and gives only the fields it changes: a provider by its name, a tracked brand, domain, grouping, group or question by its id, and the organisation and the schedule as single items. Adding an item, removing it, archiving a question or bringing it back, and making a competitor the own brand are edits too. A question's changed text carries the choice between a correction and a new question. Only the fields the edits give are written, so what someone else changed meanwhile stays, and the last write wins only where two change the same field. A tracked brand's name variant and an ending are each added or removed by an edit of its own, never written as a whole list, so a save keeps those another session added or removed meanwhile. One there already is not added again, and one gone already is not removed.
- **The locks** are the ones the import has taken until now: the organisation table `in share row exclusive mode`, and the organisation's row `for no key update`, so that two saves, or a save and an import, never interleave, as [the known catches](#known-catches) say.
- **Confirming what was reviewed:** the review gives a fingerprint of the changes it would make, with and without change records. Saving works them out again inside the transaction, and if they differ from the fingerprint, nothing is saved, and the interface shows the new review.
- **Edits that can no longer be made,** to an item removed or archived since the draft began, are listed in the review and left out of the save, so that the save neither fails on them nor brings the item back.
- **The checks** are the import's: names unique, patterns valid, a provider's settings checked by its adapter, and so on. They are made on the items and fields that a save changes, so a provider that is only switched off isn't checked by its adapter. The interface shows each error at its field.
- **The order:** a new item goes last in its list. Only the settings file changes the order.
- **The own brand:** the first tracked brand added is the own brand, and the own brand can't be removed. Making a competitor the own brand makes the former own brand a competitor, with one change record, and recalculates nothing.
- **Renames:** renaming a tracked brand, grouping or group keeps its id, its contents and its hits, recalculates nothing, and makes one change record of the renaming. An address of the Overview that names a group by its old name falls back as it does for any group that no longer exists.
- **The draft** lives in the browser tab's memory, as the fields changed per item, never as copies of whole lists. Each changed field is marked, and a field that breaks a rule shows its error there before the review.
- **The bar** shows the number of unsaved changes, **Review and save**, and **Discard**, which asks before it throws the draft away. Leaving Settings by a link or the browser's back button asks first, and reloading or closing the tab gets the browser's own question.
- **The sections** show one at a time, chosen in a menu at their side, a `nav` that moves above them below the `lg` breakpoint. Each of its items is a plain link to the section's fragment of the address, such as `/settings#questions`, which `src/lib/settings/sections.ts` reads, so that a reload, the back button and a link keep the section, and no fragment, or one that names no section, shows the first. SvelteKit treats a change of the fragment alone as no navigation: it runs no `load` and calls no `beforeNavigate`, so switching sections never meets the leave guard. Shallow routing would avoid the load too, but it leaves `page.url` as it was and needs a handler on every link, where a link to a fragment needs none. Every section stays on the page, hidden by a class while another is chosen, so that what is typed in it and its own state, such as a domain's Advanced, stay as they are, and on paper every section prints. The menu marks a section that holds a change in the draft, or an error from the draft's check, by the item each edit or error is at, and Users where adding a user failed.
- **The review** is a dialog with the change records in the reader's language, then what changes without a change record, then what is slow or costly, such as "Recalculating the hits in 31,204 answers" or "Testing Claude with a short call", then the calls a month if they change, then any edits left out. One button saves.
- **While saving,** the dialog says what is happening, such as "Testing Claude with a short call…" and "Recalculating the hits in 31,204 answers…". It then shows what was saved, and, when the hits were worked out again, the table of each tracked brand's answers with a mention and with a citation, before and after.
- **The test call** is the call `check` makes, with the settings in the draft, and the key entered there or else the key that a call would use, from `.env` or as stored. The app makes it for every provider in the draft that is switched on and whose settings or key changed, in parallel, each limited to two minutes, and before the transaction, so that no lock is held while a provider answers.
  - If any fails, nothing is saved, and the review shows that provider's error and whether trying again may help.
  - If all succeed, each provider's setting stores when it was tested and which model answered, and the card shows "Tested 14 Dec 2026, 10:14: gpt-6.2-astra answered."
  - The test call's answer is not stored as an answer and changes no reported model.
  - An import makes no test call: `check` tests the providers after it.
- **The providers' cards:** Settings shows only the providers added, each card built from what its adapter declares: the model as free text, the effort from the adapter's list, the country from a list of ISO 3166-1 countries with names in the reader's language, web search, the longest answer, whether the provider is switched on, the model last reported, and the key, as [API keys](#api-keys) says. A provider can be added, but never removed: **Add provider** lists the adapters not yet added, and a provider switched off is shown dimmed.
- **Domains:** a domain's pattern is shown in a simple mode, with three choices: the whole domain and its subdomains, which is the default; the domain only, with or without www; or only under a path. Under **Advanced**, the pattern is shown and edited as the regular expression. A pattern the simple mode can't show is shown there as "Custom pattern". In both modes, a box tests a web address against the pattern, such as "https://shop.example.com/offer counts as a citation of Example Ltd".
- **Calls a month** = active questions × providers switched on × times a week × 52 ÷ 12, rounded. The Schedule section shows it with its parts, and the review shows it before and after when it changes.
- **From empty:** an installation set up with `link` has an organisation and no other settings, and every section can be filled in, in any order. The planner starts no run until a schedule is saved, as before.
- **The Overview's note** shows while any of these is missing: a provider switched on with a key, the own brand, an active question, and the schedule. It lists what is missing. For an administrator it links to Settings, to the section that sets it where one thing is missing, and for an observer or an integrator it says that an administrator must finish the settings. The `import` command is no longer shown there, and the printed report leaves the note out.
- **Users** stay outside the draft, as in pass 3a, and **Settings stays for administrators only:** the server refuses an observer or an integrator every action in it.

## Questions, corrections and archived questions

A question is known by its text, and from pass 3b an administrator who changes the text in Settings chooses whether it is a correction or a new question, as [ADR 0004](adr/0004-let-an-administrator-correct-a-question.md) records.

- **"Deleted" becomes "archived"** in the database's question status, the code, the interface, the Overview's mark on a question, the settings file's comments, the new change records and the documentation. The migration renames the value, and the change records stored before keep their words.
- **Bringing an archived question back** makes it active with new days, the same question with its answers.
- **A correction** keeps the question, with its answers and its days, under its new text. Its change record gives the text before and after.
- **A new question for a changed text** archives the old question and adds the new one in its place in the order, with the old one's groups and its status, active or paused, and new days.
- **The correction rule:** a pure function compares the text before and after, and gives one of three verdicts:
  - **Only case and punctuation differ:** the texts are equal once lower-cased and stripped of punctuation, with runs of white space as one. **Small correction** is preselected and no warning is shown.
  - **Within the rule:** the same words in the same order, with at most two words that differ. Each differs by at most one letter added, removed, replaced or swapped with its neighbour, or by two in a word of eight letters or more, before or after the change. **New question** is preselected, and choosing a correction shows an orange warning.
  - **Outside the rule:** anything else, such as a word added or removed. **New question** is preselected, and choosing a correction shows a red warning and needs the box "I know this is more than a correction" ticked. The settings module refuses such a correction unless its edit says that the box is ticked.
- **The distance** is the Damerau–Levenshtein distance, with adjacent transpositions, from an established package with a permissive licence, named in `ACKNOWLEDGEMENTS.md`. No dictionary is used, and no provider is asked.
- **The text asked:** each call stores the question's text as it asked it. The side sheet shows "Asked as: …" under an answer whose call's text differs from its question's text now. The answers are not changed.
- **In the settings file,** a question has no id and is known by its text, so a changed text there is a new question. Corrections are made in the interface, where their warnings are shown.

## Change records

- **Stored as data,** from release 0.4.0: a change record holds its kind, what changed, the item it changed, such as a tracked brand, a group or a question, and its values before and after. Records from before keep their English description, which new records don't have.
- **Who made it** is stored with it: a user, with their id and their name as it was then, so that it survives the user's removal; the import; or the provider, for a model it reported. Only Status shows it.
- **One module makes the words** from the data: in the reader's language, through Paraglide, for the Overview, Status and the report, and in English for the commands, as before.
- **New kinds of change:** a tracked brand, grouping or group renamed, the own brand swapped, a question corrected, and a question archived and brought back. Every change that can affect the metrics still gets a change record, and only those, so a change to the organisation's name gets none. A change of time zone is recorded with the schedule, as it has been, once there is a schedule.

## Status

- **A view of its own,** `/status`, for administrators only, which the server refuses to an observer or an integrator with 403, as it does Settings.
- **What it shows:**
  - the release that runs, such as "Konzilo AI Visibility 0.8.0", and beside it a newer release, where one is out, as [Operation](#operation) says;
  - the runs of the last 14 days, with when and how each started, its status and its calls done, failed and waiting;
  - the calls of the last 14 days still being tried, while there are any, and those that failed, each with the question, the provider, the attempts and the latest error, so that a provider's outage shows while it lasts. A call still being tried has failed at least once, and waits for another attempt or is making it;
  - the analysis: how many answers await it, and its latest error while it keeps failing;
  - this month's use per provider: calls, attempts, tokens in, tokens out and searches;
  - every change record, newest first, with who made it, filtered by kind, 50 at a time, with a button that shows the next 50. The Overview's period is not marked here. The page's address keeps the kind and how many are shown, so that the page keeps them as it updates itself.
- **The queries** are those of the `status` command, moved where both can use them.
- **Start a run** confirms with the number of calls, such as "24 questions × 3 providers = 72 calls", and starts a run by hand as `run` does: the app puts the run's jobs on the worker's queue, and the worker makes the calls, as [ADR 0001](adr/0001-run-the-background-jobs-in-a-worker-of-their-own.md) has it. With no active question or no provider switched on, the button says why it can't start. A run that fails to start says so where the user is, with the error ID of an unexpected error, rather than replacing the page.
- **While a run is going,** the page updates itself every ten seconds. An update that fails keeps the page as it is, shows "Couldn't update at 10:14. Trying again.", and tries again at the next update.

## Printing

- **Every page** has print CSS:
  - **Paper:** A4 portrait, white, always in the light theme.
  - **Margins:** 14 mm at the sides and 10 mm at the bottom, where "Page X of Y" sits in the bottom right margin box. Chrome and Edge then leave out their own footer.
  - **The tool's own header** (tool, organisation and view) and **footer** (the reminder of what the tool measures, and the date printed) repeat on every page, as a table header and footer group.
  - **Hidden:** the page header, the warning about a failing destination, the filter bar, the page footer, the side sheet and every control, the Download menu among them.
  - **Tab panels** all print, each headed.
  - **Destinations** prints each destination with what the view shows of it, but never its secret.
  - **Settings** prints every section, whichever is chosen, each field as a line with its value, an API key only as where it comes from or by its last four characters, and neither the menu of its sections, the draft's bar nor the forms that add an item.
  - **The Overview** prints as a report that stands on its own: it is headed "AI visibility of {organisation}", with the filters it shows, prints the table of each grouping, and ends with "How to read this report". These parts are `hidden print:block`.
- **Page breaks:** blocks never split, except tables. Tables break between rows, keep at least three rows on a page, and repeat their header, and a continued table is headed "(continued)".
- **How every page prints:** the print rules are CSS alone, in `src/routes/layout.css`, so that a paged-media library can lay out the same pages.
  - **The frame:** the root layout sets every page in a frame that is a table only in print, whose header and footer groups the browser repeats on each page. Chrome repeats such a group only where it may not break inside it, as it repeats a table's header.
  - **The page number:** a margin box takes no text from the page, so the root layout writes "Page X of Y" in the page's language, with its look, into a style element of its own (`pageNumbering` in `src/lib/print.ts`).
  - **The light theme:** Tailwind's dark variant applies on screen only.
  - **What prints of a page** is chosen in the markup: shadcn-svelte's button and a form's fields leave themselves out, a panel, or a section of Settings, not chosen is hidden by a class rather than the `hidden` attribute, and a part such as the filter bar has `print:hidden`.
  - **The charts** are drawn to the width they measure, so from `beforeprint` to `afterprint` they are drawn to the paper's width instead.
- **The Overview's print preview** lays out its pages with Paged.js, from the same print CSS, never with a paginator of the project's own, and its Print prints those pages with no page margin. In Firefox and Safari on a Mac only, it shows a tip on switching off the browser's own headers and footers (`printsLinesOfItsOwn` in `src/lib/print.ts`).
  - **How it works** (`src/lib/print-preview.ts`, `src/lib/components/overview/print-preview.svelte`): the preview copies the page's `main` and the print frame's header and footer, as they print, into a full-screen dialog, and Paged.js lays the copy out as A4 pages. The copy's ids get a prefix, and its controls become text. Paged.js converts the document's style sheets, with their print rules applying on screen, and the preview switches the document's own off while it shows, so the page behind it is unstyled, and the preview's bar has a style of its own. The tool's header and footer are running elements in the page box's margins (`previewPageBox`), and Paged.js's `@page { margin: 0 }` keeps Chrome and Edge from printing lines of their own.
  - **Paged.js 0.5 is a beta,** chosen as the version that lays out tables in Firefox and WebKit. Its handlers in `print-preview.ts` add what it lacks: a table continued on a page shows its header and a heading "{heading} (continued)"; a break moves so that at least three rows stay and go, or before the table and its heading; a break after a heading, or a fold's summary, moves before it. It loops forever in WebKit on the rows' `break-before`/`break-after: avoid`, so the handler drops those, and it writes a `width` to SVG elements, which refuse it, so they get one of their own.
  - **Paged.js reads the print CSS its own way.** It parts a break rule's selector at each comma, even within `:is()`, so those are written out whole; it takes a margin box from the last `@page` rule that sets it, whole; it drops `position: fixed`; and while it lays out, it switches off the top-level rules on `overflow` and `break-inside`, but not Tailwind's, which are in a layer. A table's container therefore stops scrolling on paper by its class, `print:overflow-visible`, since a scrolling one would move whole.
  - **The tests** run the preview in Chromium, Firefox and WebKit, as the Playwright projects say. Firefox's page crashes as axe-core reads the preview dialog's `ariaLabelledByElements`, so its accessibility check runs in Chromium and WebKit.

## Destinations and deliveries

PostgreSQL is the tool's own database and does not count as a destination. Everything is written there first, and the destinations get copies. A destination thus complements the database and can never replace it, since the tool reads the answers from there.

- **A single mechanism:** the core app has one mechanism for destinations, namely signed deliveries over HTTP to an address that a user states. It is, in other words, a webhook.
- **Receivers:** a receiver is a stand-alone program that takes the deliveries and writes them to a particular store, such as BigQuery. Receivers are projects of their own, never part of the core app. This project supplies none, but documents the delivery format, with an example, in [the guide to writing a receiver](receivers.md), so that anyone can write one.
- **Several at once:** zero, one or several destinations can be connected, each with its own progress and its own retries. Each gets the whole organisation's data, never only some providers, groups or questions.

### Destinations

- **A view of their own,** Destinations, at `/destinations`, linked in the page header for administrators and integrators. The server refuses the view and its actions to an observer with 403. One check says who connects the destinations, which the server's access check, the header and the warning ask alike.
- **Outside the draft:** adding, changing, switching off and on, sending again and removing a destination take effect at once and make no change records. Destinations are no part of the settings, so the settings file and the `settings` command hold none.
- **A destination holds:**
  - a name, unique in the organisation, and an address;
  - its secret;
  - its first day, and whether it gets the answers and the revisions;
  - whether it is switched on;
  - its progress;
  - who changed it last, and when.
- **The address:**
  - It must be https, with no user name or password in it.
  - Its host must resolve to public addresses only, in IPv4 or IPv6: never loopback, private, link-local, unique local or otherwise reserved.
  - It is checked when saved and again at each delivery. The delivery connects to the address the check found, so that a name that later resolves elsewhere is still refused.
  - Redirects are not followed.
  - A variable in `.env`, `AI_VISIBILITY_ALLOW_PRIVATE_DESTINATIONS`, allows http and addresses in the server's own network. It is for testing, and for whoever runs a receiver beside the tool. Compose passes it to the app and the worker, and `.env.example` explains it.
- **The secret:**
  - The tool makes it when the destination is added, as Standard Webhooks makes one: `whsec_` followed by 32 random bytes in base64.
  - It is stored encrypted with the key secret, as an API key entered in Settings is, and shown to administrators and integrators when they ask. It is never printed or logged.
  - **Make a new secret** replaces it at once, and ends the pause of a destination that fails, as [When a receiver fails](#when-a-receiver-fails) says.
  - Without a key secret, **Add destination** is disabled, and the view says that whoever runs the server must set `AI_VISIBILITY_KEY_SECRET`.
  - When the secret can't be read, the view says so and asks for a new one, and each delivery fails with an error that says so, until a new secret is made.
- **The first day** is chosen when the destination is added: today, which is preselected, a day of one's choice, or the first day with an answer.
- **The choices:** whether the destination gets the answers, on by default, and **Send revisions**, preselected, or **Keep what was delivered**.
- **Send everything again from a day** sets the progress back to a chosen day, no earlier than the first day with an answer and no later than the next day to deliver, so that nothing is skipped, and the days from it are sent again: each day sent before as `again`, and each day never sent, such as one before the first day, as `day`. It sets aside the delivery being made, with its id, its body and its attempts, so that the next delivery is made anew, with an id of its own, and is tried at once. It can't start after the next day to deliver, which a destination that fails holds where it is, since the days from there have not been sent.
- **The test delivery** is sent when someone asks for it.
  - It goes to the address and with the secret as saved, or as entered, if they have changed.
  - It is signed as any delivery is, and is of the kind `test`, with no data.
  - The view shows the status code, or the network's error, and how long it took.
  - Saving needs no test that succeeds.
- **What the view shows for each destination:**
  - its name, address and choices, and whether it is switched on;
  - the last day delivered, how many days wait, and when it last delivered;
  - whether it is failing, since when, and the latest error, which is the receiver's status code or the network's error, never what the receiver answered;
  - who changed it last, and when.

### Deliveries

- **A day is complete** when it is before today in the organisation's time zone, all its runs have ended, and all its answers have a current analysis. Each destination gets every complete day from its first day, in order and one delivery at a time, also a day with no answers.
- **A delivery** is a JSON body, POSTed to the address with the Standard Webhooks headers, `webhook-id`, `webhook-timestamp` and `webhook-signature`, and signed with the destination's secret by the standardwebhooks package. It is made once, read in one snapshot, so that its counts, answers and settings agree, and the destination keeps its body, as the JSON first sent, with its id, until the receiver takes it. Each attempt sends that body unchanged, with the same id, so that a receiver may discard a delivery whose id it has taken already. It holds:
  - the format's version, 1;
  - why it is sent: `day` for a day sent for the first time, `revision`, `again` for a day sent again on request, or `test`. A revision also gives its causes: the change records made since the day was last sent of the kinds that can change hits or counts, and whether the version of the rules changed;
  - the organisation: its slug, name, time zone and measurement start;
  - the day;
  - the settings as they are when it is sent:
    - the tracked brands, with their ids, names, whether each is the own brand, their name variants, and their domains with their patterns;
    - the groupings with their groups;
    - the questions, with their ids, texts, statuses and groups;
  - the day's daily counts, from the same function of the metrics module as the daily counts file, read in the delivery's snapshot;
  - the day's change records, with their kind, when they were made, who made them, their data and their words in English;
  - unless the destination leaves them out, every answer of the day, counted or not. Each answer gives:
    - its id, its call, how its run was started, and its time;
    - its provider, its models and the settings it was asked with;
    - the text it was asked as, its text, and its source references, with the addresses that redirects led to;
    - how it ended, and whether it counts, that is, whether it is on or after the measurement start;
    - its hits: mentions by tracked brand and name variant, and citations by tracked brand, domain and address, in the order that [the exports](#exports) give them, from the same reading in the metrics module.
- **Never delivered:** the providers' raw responses and the failed calls.
- **The JSON Schema** of a delivery, version 1, by the JSON Schema specification of 2020-12, is a file beside the guide to writing a receiver. It covers every kind of delivery, `day`, `revision`, `again` and `test`, and every kind of change record, with the shape of its data before and after. The deliveries' tests validate every body that the fake receiver takes against it, with an established validator under a permissive licence, so that the schema can never drift from the code. Whoever adds a kind of change record must add it to the schema, since the tests fail otherwise.
- **The next delivery** is the next complete day, if there is one; otherwise the oldest day due a revision.
- **The worker** works the deliveries in a queue of their own, of policy `stately`, keyed by destination, so that a destination has at most one job waiting and one being worked, and a job waiting is not worked while its destination's other is. It works four destinations at once.
  - The planner sends a job every minute for each destination that is switched on and has something to send. It plans the deliveries after the runs, so that the collection never waits for them, and in any case, so that a failure to plan the runs leaves the deliveries planned; a failure to plan the deliveries is logged and fails nothing else.
  - The job goes on day after day while there is more to send, so that a destination catches up on its history. Once it has delivered for its turn, as long as the worker waits between looks for a job, 15 seconds, it sends its destination's next job, behind those of the other destinations waiting, and ends; having run that long, it lets the worker look again at once. So destinations catching up, or slow to answer, take turns, and none waits for another to catch up.
  - A failing destination holds up neither the others nor the collection.

### Revisions

- **Digests:** for each destination and each day it has been sent, the tool keeps a digest of what was sent: one of the day's counts, and one of its answers' hits, or none where the destination got no answers. Each delivery of a day that the receiver takes, of whatever kind, replaces them. A digest sorts what it covers, so that the order of the settings changes none.
- **Noting days:** some events note the days whose content may have changed, in the transaction that makes the change:
  - the analysis, in the worker or in a save's recalculation, from the interface or an import, notes the days of the answers it analysed;
  - a change of the measurement start notes the days with runs between its old and its new place, or before the other, where it is set or removed.

  A noted day counts how many times it has been noted, and each day delivered keeps the count as it was when the day was sent, or last compared. A day noted since is compared again, so that a change made while a day is being sent is never missed.
- **Sending:** the delivery job compares a day noted since with what each destination got. A day that is the same is kept as compared. The days that differ go to each destination that gets revisions, as revisions, oldest first, after any complete day not yet sent. Where a destination doesn't get the answers, only the digest of the counts is compared. A noted day that is not complete, as while its answers are analysed again after a new version of the rules, waits, and the days after it with it.
- **Causes:** a revision's change records are those after the organisation's latest change record as the day was sent, of the kinds that can change hits or counts: a change to a tracked brand, other than a rename or which brand is the own, to a domain, to the endings or to the measurement start. The rules have changed where the version the day was sent with is not the current one.
- **A revision that fails** is tried again, as it was first made and with the same id, before anything else, as any delivery is. It is dropped where the destination comes to keep what was delivered meanwhile, or is sent everything again from its day or before.
- **What was sent:** a day delivered keeps the digests of the body that the receiver took, as first made, so that a change made while a delivery was tried again follows as a revision.
- **No revisions:** a destination that keeps what was delivered gets none, and can ask for everything again from a day. A rename changes no digest, since the digests cover counts and hits that know the tracked brands, groupings and groups by their ids, not their names, and the next delivery carries the new name.

### When a receiver fails

- **Success** is any 2xx status within 30 seconds, `deliveryTimeout` in `src/lib/destinations.ts`, which the words of a timeout take their seconds from. Anything else is a failure: another status, a timeout, a redirect or a network error, and also a secret that can't be read or an address that no longer passes the check. The same delivery is then tried again after 1, 2, 4… minutes, at most an hour apart, for as long as it fails: the destination keeps its attempts and when it is tried again, and the planner sends it no job until then. A destination sends nothing else while a delivery fails, a revision neither, so that no day is skipped. Each failure is logged, with its destination, its day, its kind and its status or the network's error, so that a failing receiver shows in the log too.
- **Mending:** a new address, a new secret or switching a destination on ends the pause, so that the next minute's planning tries the delivery again; a new name or new choices alone keep it.
- **Failing:** a destination has been failing since the first failure after a delivery that succeeded, and its latest error is the last failure's status or the network's error, never what the receiver answered. A delivery that succeeds clears both, with the attempts. A destination switched off keeps them, and goes on where it stopped, with the delivery it was making, when switched on.
- **The warning:** while a destination switched on has failed for an hour or more, every page shows a warning to every user, observers too, since the store is the organisation's. A destination switched off gives none, even while it keeps its failure. It names the destination, says since when, and says that the data is waiting and nothing is lost. For administrators and integrators it links to Destinations. It isn't printed. Every page, the error pages too, reads it as it is loaded, and again at each page the user goes to.
- **`/health`** still ignores the destinations, since it is about the collection.

## Settings from a file, and the commands

An administrator can give the installation its settings in a file and import them with a command, beside the interface's Settings, and from pass 3b the `settings` command writes the settings out as such a file.

- **One file per installation:** a TOML file of the organisation's settings, kept outside the repository and mounted read-only into the worker's container. The repository holds an example. The file names the organisation by its slug, which must be that of the installation's organisation. When the installation holds none, the import creates it. A file with another slug is refused, with a message such as "This installation holds Example Ltd (example). The file is for demo. An installation holds one organisation." In an installation with several, the import updates any of them and creates none.
- **The file's keys:** the tracked brands are `[[tracked_brands]]`, and `[[tracked_brands.domains]]` is allowed under any of them. A provider's country is `country`. The old keys, `[[tracked_companies]]` and `location`, are an error that names the new one, so that an old file is never half read.
- **Importing:** the command `import` turns the file into edits against the current settings, and reviews and saves them through [the settings module](#editing-the-settings), as the interface does: it checks the file, shows what it changes, writes the settings to the database and a change record for each change, made by the import, works out the hits again when the changes affect them, as [the analysis](#the-analysis) says, and says how many calls a month the settings give. What it does stays as before: a provider left out of the file is switched off, a question left out is archived, and items are known by name, except where the file gives an id. The runs read the settings from the database alone, so a broken file never stops the collection.
- **Beside the interface:** the import and the interface go through the same module, with the same checks, change records and recalculation. An import sets the settings to what its file says, so it overwrites what was changed in the interface wherever the file says otherwise, and [the guide to using the tool](using.md#the-settings-file) says to write the settings out with `settings` before editing a file.
- **Optional ids:** in a file, every tracked brand, grouping and group can have an `id`, and `settings` writes them. A group is then written as `{ id = "…", name = "Leeds" }`, and a plain name still works.
  - **With an id,** the item is that one, under whatever name the file gives, so a new name is a rename.
  - **Without one,** the item is known by name, as before, and a new item gets an id.
  - **An id the installation doesn't know,** or one given to an item of another kind, makes the import refuse the file and save nothing.
- **A question is known by its text.** The file gives questions no ids. Any change to the text, beyond spaces at either end, makes a new question; a question left out of the file is archived, and keeps its answers, and one whose text comes back is brought back. Corrections are made in the interface, where their warnings are shown. Groupings and their groups are declared, so that a misspelt group is an error, not a new group.
- **Writing the settings out:** `settings` prints the organisation's settings as a settings file, to standard output, so that it can be written to a file on the host, since the worker's settings folder is mounted read-only. It writes every item in the settings' order, with the ids of the tracked brands, groupings and groups, leaves out the archived questions, so that importing the file keeps them archived, and never writes a key. Importing a file written by `settings` changes nothing and makes no change record. Settings that lack what a settings file must give, a schedule or an own brand, as settings built in Settings may until they are done, give no file: `settings` refuses them, names what they lack, prints nothing to standard output and exits with an error, so that it never writes a file that `import` refuses.
- **The endings and the measurement start** are keys of the organisation in the file, and are stored with it, as its time zone is. The endings are a list of letters, the genitive s when the key is left out and none when the list is empty. The measurement start is a day, as `YYYY-MM-DD`, in the organisation's time zone, and there is none when the key is left out. The import checks both, and a change to either is a change record of a kind of its own.
- **The schedule:** one run a day, at a fixed time in the organisation's time zone. A question is put to every provider in the same run. Each question has days of the week of its own, spread as evenly as can be, and keeps them; a new question goes on the days with the fewest. A question can be asked one to seven times a week. A run missed because the tool was down starts when it is back, on the same day; days that have passed are not made up.
- **The commands** work on the installation's one organisation and name none. In an installation with several, they take `--organisation <slug>`, and refuse without it, listing the slugs.
  - `import <file>` reads the settings file.
  - `settings` prints the settings as a settings file, as above.
  - `link [<email>]` prints a set-up link, or a set-password link for a user, as [Setting up with `link`](#setting-up-with-link) says.
  - `run` puts every active question to every provider once, as Status's **Start a run** does, and its answers count like any others.
  - `check` makes one short call per provider to test the key, the model and the web search, with each key looked up as a call looks it up, and stores nothing.
  - `status` names the release on its first line, such as `Konzilo AI Visibility 0.8.0`, and then shows the latest runs, the failed calls, the calls still being tried, where there are any, how many answers await analysis, with the analysis's latest error while it keeps failing, and the month's use of calls, tokens and searches per provider, from the queries that Status uses. The lines after the first are as before, so that a script that reads them still finds them. Where a newer release is out, it says so on a line of its own, after all the others, as [Operation](#operation) says.
  - `metrics [--day YYYY-MM-DD] [--window <days>] [--compare year|previous|none] [--provider <name>]… [--group <name>]…` prints the metrics of the window that ends on the day, yesterday unless given, as the period: the own brand's exposure rate, mention rate and citation rate, in total, by provider and by group; the three rates of all the tracked brands; each with its change; and the change records. Without `--compare`, the comparison is the fallback, and the heading says which one it chose.
  - `export <answers|figures|daily-counts> [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--compare year|previous|none] [--provider <name>]… [--group <name>]… [--question <id>] [--format csv|xlsx|json]` writes the file that a download from the Overview gives, through [the export module](#exports), to standard output, so that a script on the server can fetch it. It writes CSV by default, with headings in English, in Excel too. Without `--from` and `--to`, it uses the Overview's default period, and either one replaces that period's end with the day it gives, as it is: unlike the Overview's, the days are not moved inside those with answers, so that a script gets the days it asks for. The period ends yesterday at the latest, as a download's does, so that no file holds a day still being collected. It refuses to write Excel to a terminal, refuses an Excel file over the writer's limit of memory with the download's message in English, and refuses a provider that the tool can't ask, a group or question that the organisation doesn't have, `--question` with `--group`, since the Overview chooses a question in place of groups, a `--to` of today or later, and a period that ends before it begins, each with a message that says why. A command writes a file through its context, which gives it standard output as bytes and says whether that is a terminal.

  The commands stay beside Settings and Status, and print change records in English, as before, with their days and countries as stored, such as `2027-01-01` and `GB`; the interface writes them as the reader's language does, such as "1 Jan 2027" and "United Kingdom".
- **A command's error is one line.** A command does everything inside its handling of errors, starting the queue among it. An error that isn't one of the commands' own prints one line, `Error: <message>`, a database error by the driver's message, with no stack trace, and the command exits with an error. The exit codes stay: 0 for success and 1 for any failure. A database that can't be reached, or one without the migrations of the command's release, gives one line too, as [Starting](#starting) says.

## Operation

The project supplies a Docker image with everything the tool needs and a Compose file that runs it together with PostgreSQL and the web server Caddy. Several things follow [Konzilo](https://github.com/konzilo/konzilo), although its stack is a different one: images pinned by digest, hardened containers, Caddy as the only container with ports, health checks, and one-shot services that the others wait for.

- **Services:** one image runs three services. `migrate` applies the database migrations once; `app` is SvelteKit and answers the web; `worker` runs the scheduled runs, the calls, the analysis, the deliveries and the commands. [ADR 0001](adr/0001-run-the-background-jobs-in-a-worker-of-their-own.md) says why the jobs have a process of their own.
- **The same everywhere:** the same set-up runs locally and on a server of one's own, and `docker compose up` should be enough to start it. Where the server stands is not the project's concern.
- **Web server:** Caddy is the only container with ports to the outside, as in Konzilo. A server that has a web server shared by several projects leaves the tool's own Caddy out with an override file of its own. That web server must then set `X-Forwarded-For` to the client's address, replacing any that the client sent, as Caddy does, and the tool's public address must still be given, so that sign-in's rate limiting and the checks of a request's origin hold.
- **The public address:** Compose gives the app and the worker the installation's public address, made from `AI_VISIBILITY_ADDRESS` and the HTTPS port, for the links that `link` prints and for the checks of a request's origin. Compose passes the two on, and the code makes the address of them, since the port may have the host's IP before it, as `127.0.0.1:8443`, which Compose cannot take off; the app's server gets it as `ORIGIN` before it starts. Where `ORIGIN` is set already, as in development and the tests, it wins. `BETTER_AUTH_SECRET`, already required, signs the sessions. `.env.example` explains both.
- **The key secret:** Compose passes the optional `AI_VISIBILITY_KEY_SECRET` to the app and the worker, for the API keys entered in the interface, as [API keys](#api-keys) says, and for the destinations' secrets, and `.env.example` explains it. It passes the keys in `.env` to both, too.
- **Private destinations:** Compose passes the optional `AI_VISIBILITY_ALLOW_PRIVATE_DESTINATIONS` to the app and the worker, which allows a destination with http or an address in the server's own network, as [Destinations and deliveries](#destinations-and-deliveries) says, and `.env.example` explains it.
- **Pinned versions:** the images are pinned to definite versions, and the packages to exact ones, so that every installation runs the same thing. GitHub Actions builds the image and publishes it on GitHub's container registry for each release, for amd64 and arm64. The app is built once, on the builder's own platform, since it is the same JavaScript on both, and only the packages are installed for each platform. CI builds the image for both platforms too, but publishes nothing.
- **Hardened containers:** as in Konzilo, the containers have read-only file systems, drop every capability and cannot gain new privileges.
- **Backup:** `bin/backup` writes a complete dump of the database to standard output, and `bin/restore` restores one, so that any backup tool can take the dump. Both run `pg_dump` and `pg_restore` in the database's container, whose versions match the server's, so the host needs only Docker. The restore goes into a new database, which takes the old one's place only once the restore has succeeded, so a failed restore loses nothing. Since an installation holds one organisation, a dump is the whole of its measurement, which can be moved by restoring it elsewhere. A dump holds the API keys entered in the interface only encrypted, and [the guide to running the tool](running.md#backups) says to keep the key secret apart from the backup, so that a lost backup gives no key away. The project is tied to no storage. How often and where to is a matter for whoever runs it. The guide says clearly that it must be done, since the answers cannot be collected again, and shows an example with restic.
- **Upgrade:** `bin/upgrade <version>` upgrades an installation on the server, never from inside the tool, as [ADR 0006](adr/0006-upgrade-on-the-server-never-from-inside-the-tool.md) records. It fetches the tags and runs the new release's own `bin/upgrade`, from a copy outside the checkout, so that a check that a release adds applies already when upgrading to it, and a checkout never changes the script that runs; the options keep their names, since an earlier release's script passes them on. The new script writes a file that the earlier one names when the switch begins, so that where the new one is killed before it can say how it went, the earlier one still exits with `3` or `5`, as it is before the switch or after. That changes nothing until its checks pass: the checkout has no changes of its own, the tag and the image are there, and `.env` passes the new release's check of the environment, `src/worker/check-environment.ts`, which runs `mistakesIn` for the app and the worker in containers of the new image, with the environment that the new `compose.yaml` gives each, and the installation's `compose.override.yaml` where it has one, as the switch does, without a database. It reads whether the releases between ask for steps of whoever runs the server from the fixed first line of their *Upgrading* sections, which a test holds every release after 0.7.0 to. Then it backs up to `backups/`, checks the release out, sets its version in `.env`, runs `docker compose up -d --wait`, and reads the version on the first line of `status`, which names the release even where no organisation is found. It reads only the version, not the product's name before it, so that a release under another name, such as one it goes back to, doesn't make a switch or a going back that succeeded look as if it failed. Where the switch fails, it prints the new release's `warn` and `error` lines from the containers of its image, and goes back by restoring the backup where whoever runs it agrees. Its exit codes tell a script that runs it whether anything changed.
- **Health:** `/health` answers whether the day's scheduled run has been made and how many of its calls failed, so that a monitor outside the server can raise an alarm. It ignores the destinations, so that an organisation's broken store sets off no alarm of whoever runs the tool.
- **`/health`'s reasons:** it answers 503, each reason on a line of its own, when:
  - the day's scheduled run is missing;
  - the share of failed calls in the latest scheduled run reaches `AI_VISIBILITY_HEALTH_THRESHOLD`. A call of that run that still waits for another attempt two hours after the run started counts as failed, so that a provider's outage still sets off the alarm two hours after the run started, but a call that waits for its first attempt doesn't;
  - the worker has done nothing for five minutes, "The worker has done nothing for 5 minutes.": its heartbeat, which the planner notes each minute before it plans anything, is older than five minutes, or missing while the installation has a schedule;
  - the analysis has failed for an hour, "The analysis has failed for an hour.": its failure, as [the analysis](#the-analysis) keeps it, has lasted an hour or more.

  Anyone can reach `/health`, so the response names neither an organisation nor the release. The log line of each reason names the organisation, as before.
- **The worker's health check:** Compose gives the worker a health check that reads the same heartbeat and fails when it is older than five minutes, so that `docker compose ps` shows the worker as unhealthy. Docker doesn't restart an unhealthy container, so the alarm stays with `/health`.
- **The release:** one function gives it, from the version that the release writes into `package.json`. The app takes it when it is built, and the worker and the commands when they start, from the `package.json` in the image. It shows in three places only, the first two with a newer release, where one is out, as [the latest release](#operation) below says:
  - in Status, for administrators, such as "Konzilo AI Visibility 0.8.0";
  - on the first line that `status` prints;
  - on the app's and the worker's start lines, such as `info worker: Konzilo AI Visibility 0.8.0 started`.

  It is written nowhere else: not in `/health`, which anyone can reach, not to observers and integrators, and not in the printed report. Its version is in the addresses of [the links to the guides](#the-interface), though, which lead to the guides at the release's tag: every user signed in has them, and so does a visitor to the page that says the tool isn't set up, or that the installation must be split.
- **The latest release:** the tool never upgrades itself, as [ADR 0006](adr/0006-upgrade-on-the-server-never-from-inside-the-tool.md) records, but tells administrators when a newer release is out.
  - **The worker asks GitHub,** `GET https://api.github.com/repos/konzilo/konzilo-ai-visibility/releases/latest`, an address built from the repository's that the links to the guides use, at most once in 24 hours, also across restarts. The planner, each minute, sends a job of a queue of its own once 24 hours have passed since the worker last asked, by the row of the latest release, so that the question holds up neither the planner, nor the heartbeat, nor any other job. The job notes that it asks, where it is due to, in one statement, before it asks, so that GitHub is asked once however many jobs run. The request has 10 seconds, sends `User-Agent: Konzilo-AI-Visibility`, which names the tool but not its release, and no token, and goes through a fetch that the worker's services give, which the tests replace, since no test reaches GitHub. The browser never asks GitHub: the Content Security Policy forbids it, and it would tell GitHub the users' addresses.
  - **The row** keeps the answer's `tag_name`, whatever its form, and when the worker last asked. A failure to reach GitHub, a time-out, a status other than 2xx, or an answer that is no JSON or holds no `tag_name` as text, logs one `info releases:` line with the reason, and keeps the tag learnt before, so that Status and `status` go on showing what the last answer said.
  - **Only a newer release counts,** read as the app and `status` read the row: a tag of `v` and three numbers with no leading zeros, whose version is higher than the one that runs, compared number by number, so that 0.10.0 is higher than 0.9.0. Any other tag, the same version or a lower one shows nothing. GitHub's latest release already leaves out drafts and pre-releases. An installation upgraded to the release it learnt of shows nothing, without asking again.
  - **Status,** for administrators, says beside the release that runs: "Release 0.9.0 is out. Ask whoever runs the server to upgrade the tool.", in Swedish "Version 0.9.0 finns. Be den som driver servern att uppgradera verktyget.", with one link, to `CHANGELOG.md` at the new release's tag, built from the repository's address and the version, never from an address in GitHub's answer. The changelog at the latest release's tag holds the notes of every release between. `status` prints, last, `Release 0.9.0 is out: <the changelog's address> says what it changes.`
  - **The log** has one `info releases:` line the first time the worker learns of a given newer release, `Release 0.9.0 is out; this installation runs 0.8.0.`, and none when it learns of the same one again.
  - **The switch:** `AI_VISIBILITY_CHECK_FOR_RELEASES` is on when not set; `false`, `0` or `no`, in any case, switches it off, and `true`, `1` or `yes` on, and any other value is a mistake in the environment, as [Starting](#starting) says. Switched off, the worker never asks GitHub, and neither Status nor `status` shows a newer release, not even one stored before.
  - **Nowhere else:** not in `/health`, in its status or its text, not in the printed report, and not to observers and integrators.

### Starting

- **One module checks the environment** of the app, the worker, the commands and `migrate`, before anything else starts. It checks the variables that each needs: the database's address, which is all that `migrate` needs, `BETTER_AUTH_SECRET`, the public address and port, the key secret's length, `AI_VISIBILITY_ALLOW_PRIVATE_DESTINATIONS`'s value and `AI_VISIBILITY_CHECK_FOR_RELEASES`'s. It gives every mistake at once, each as a line that names the variable, says what is wrong and says what to do, such as `AI_VISIBILITY_KEY_SECRET has 20 characters; it needs at least 32. Make one with openssl rand -base64 32.`, and the process then exits with an error, without a stack trace. So one edit of `.env` can put every mistake right, and the tool doesn't start until it is.
- **The database:** when it can't be reached at start, the worker, the commands and `migrate` say so in one line, with the driver's reason and the host, never the password, and exit with an error. Compose restarts the worker, as before, and starts neither the app nor the worker until `migrate` has succeeded. A migration that the database refuses gives one line too, with the database's reason and not the query.
- **The migrations:** at start, the worker and every command compare the migrations applied in the database with those that their release carries, so that they never fail silently every minute or write to tables they don't know.
  - A database that lacks some is refused, with a line that says to run `docker compose up`, which runs `migrate` first.
  - A database migrated by a later release is refused too, with a line that says so.
- **The app's web server,** `src/server.ts`, checks the environment and gives SvelteKit the public address as `ORIGIN` before any of SvelteKit's code runs, and writes the app's start line once it listens, through the log module, so that every line that the app writes begins with its level.
- **Stopping:** the worker handles the signals to stop from the moment it begins, so that one sent while it starts stops it at once. The app takes no more requests once told to stop, and exits once those under way have finished, within ten seconds. Compose runs the app and the worker with an init process, so that the signals reach Node.

### The log

- **One logging module** writes every line of the app, the worker and the commands. A line is its level, `info`, `warn` or `error`, the part of the tool, such as `app`, `planner`, `calls`, `analysis`, `deliveries`, `health`, `notes` or `releases`, a colon and its message, and an error ID in brackets where the line has one. `info` goes to standard output, and `warn` and `error` to standard error. Docker gives each line its time. The format stays plain text, with no logging package.
- **What is logged:**
  - the start of the app and the worker, with the release;
  - every failed attempt of a call, with its provider, question, run and whether it will be tried again;
  - every failed delivery, with its destination, day, kind and status or network error;
  - a failure to plan the runs or the deliveries;
  - every job that fails in a queue, by the error its handler throws, but not one that pg-boss fails by itself, as [the known catches](#known-catches) say;
  - pg-boss's warnings;
  - Better Auth's warnings and errors, through its `logger` option, as the app's lines;
  - every unexpected error in the app, with its error ID. An error that Better Auth's handler meets, such as the database's, it throws to the app's code that called it, which logs it so, by the database's own reason; Better Auth would otherwise write the failed query to standard error, with its values, a session's token among them;
  - every reason that `/health` gives, with the organisation it is for;
  - the first time the worker learns of a given newer release, and every failure to learn the latest release from GitHub, at `info`.
- **Never logged:**
  - an API key;
  - a destination's secret;
  - a session, set-up or password token;
  - a password;
  - the values of a database query. A database error is logged by the driver's own message, not by the query that Drizzle wraps it in.
- **A failure that repeats,** such as the database's errors while it is down, is logged at most once a minute for each kind, and the next line says how many times it repeated, so that it never fills the disk.
- **A command's output,** such as what `status` prints or the file that `export` writes, is no log line, and stays as it is. So are its refusals, such as of a mistake in `.env` or of a database without its migrations, and its error, `Error: <message>`, which are what the command answers whoever ran it, on standard error: `src/worker/cli.ts` writes them itself, not through the log module, so that they carry no level and no part.
- **Compose's log options** bound each service's log, with a size and a number of files for Docker's default driver, which whoever runs the tool can change with an override file.

## Prepared for SaaS

An installation holds one organisation, as [ADR 0002](adr/0002-hold-one-organisation-per-installation.md) records, so whoever measures several, such as an agency or a host, runs one installation for each, and a service for many customers would start as one installation per customer. The first version should still not need rewriting if several organisations in one installation come later. Only what is cheap now and expensive to change later is done from the start.

| Area | Done now | Waits until the SaaS stage |
| --- | --- | --- |
| Organisations | Every row keeps its `organisation_id`, and Better Auth's organisation plugin stays, with one organisation, so that several could come by changing where a request finds its organisation, not every query | Several organisations in one installation, with sign-ins shared across them and a role above the administrator |
| Users | Made by the set-up page and by administrators, and every user has a role | Self-registration and invitations |
| Payment | Nothing | Subscriptions through Stripe |
| API keys | Each installation's own, from `.env` or, from pass 3b, stored encrypted in its database | A decision on whether the service should provide the keys |
| Cost control | Every call's use of tokens and searches is logged | Quotas per organisation |
| Operation | Docker Compose with the app, the worker, PostgreSQL and Caddy, one stack per installation | More workers, if needed, and the running of many installations |

## Known catches

Checked on 9 December 2026:

- **SvelteKit 3 is new.** Version 3.0 came on 1 October 2026. [Remote functions](https://svelte.dev/docs/kit/remote-functions), a new way of calling server code from components, are still experimental. Build on load functions and form actions.
- **Drizzle has not reached 1.0.** Version 1.0 is still a [release candidate](https://releasebot.io/updates/drizzle). Start on the stable 0.x line and pin the version.
- **AI SDK moves fast.** Version 7 came on 25 June 2026. Pin the version and put the calls behind an interface of the project's own for each provider.
- **SvelteKit 3 has new imports.** `$lib` has become Node's own `#lib`, and imports need file extensions. Code that the worker shares with the app reads its configuration from `process.env`, not from `$app/env/private`, which exists only inside SvelteKit.
- **shadcn-svelte shows `$lib`.** Its documentation still does, but it installs cleanly on SvelteKit 3 with `#lib`: the aliases in `components.json` point there, so `shadcn-svelte add` writes `#lib` imports. It writes the packages it adds as ranges, which must then be pinned, and the components it adds must be formatted with Prettier. ESLint's rule against links without `resolve()` is off for them.
- **Gemini's model and Claude's pauses.** The AI SDK reports the model asked for, not the one Gemini used; that is in the raw response's `modelVersion`. It reports a turn that Claude paused as finished; the raw finish reason, `pause_turn`, tells them apart.
- **Better Auth's dates are timestamps.** The organisation's own columns, such as its time zone, endings and measurement start, are declared as additional fields in Better Auth's configuration, from which `pnpm auth:schema` writes their schema. Its `date` type is a timestamp, not a day, so the measurement start is text, as `YYYY-MM-DD`.
- **A long save delays the analysis and the note of the model.** A save of the settings, from an import or the interface, that changes what counts as a hit works out the hits of every answer of the organisation inside its own transaction, which takes longer the more answers the organisation has. Until it commits, it holds the organisation's row `for no key update`, as each batch of the worker's analysis does, so the analysis of the organisation's answers waits for it. A run that starts does not wait, since the checks of its foreign keys take the organisation's row and its questions' rows only `for key share`, which the save's locks allow; nor does a call that stores its answer, which touches nothing the save holds. A run that falls due meanwhile therefore starts at once, but with the questions and providers from before the save. The save also holds its provider settings, and the model each provider last reported is kept with them, so the note of that model waits for the save. The call does not: it sends the note as a job with its answer and is done, so it never holds one of the provider's calls at once while the note waits. The notes are made one at a time, in a queue of their own, so in an installation that still holds several organisations, those of the others wait behind the note that waits, and all are made once the save is done. A note's job that a worker stopped meanwhile cuts short is run again when the worker is back.
- **Two saves never run at once.** A save of the settings, from an import or the interface, first locks the organisation table `in share row exclusive mode`, so that a second save waits until the first has committed, and two first imports cannot each create an organisation: the second then finds the first's and refuses its file. The mode lets rows that refer to an organisation be written, and the analysis take its organisation's row, so it holds back nothing that the save's other locks allow.
- **Bun is not the runtime.** [Bun's own guide](https://bun.sh/guides/ecosystem/sveltekit) points to the adapter svelte-adapter-bun, which is not one of SvelteKit's official ones. The code should be kept free of Bun-specific APIs, so that the switch can be made later.
- **Better Auth's rate limiting skips its API.** Its documentation says that calls to its API made on the server are not rate-limited, and it has no setting that changes it, so sign-in goes through its HTTP handler instead, which the form action calls. Its rate limiting is on by default only where `NODE_ENV` is production, so the tool switches it on. Each other behaviour that [sign-in](#sign-in-users-and-roles) names has a setting of its own in Better Auth 1.7.

Checked on 16 December 2026:

- **pg-boss fails some jobs by itself, unlogged.** A job still being worked after its queue's time limit, 15 minutes by default, or whose worker has stopped beating, pg-boss fails in its own maintenance, and runs again as the queue's options say, with no event that the worker could log it by. Its only other trace is the job's row in `pgboss.job`, whose output says `job timed out`, and logging it from there would need a note of which were logged, kept across restarts, or a dead-letter queue for every queue, which would get every job that fails for good, one whose handler threw too, already logged. In the tool, such a job is rare and its effect is logged all the same: a call's attempt has a time limit of 10 minutes of its own, and one left running is ended and logged by the planner, the planner sends the analysis and the deliveries new jobs every minute, and a note's job is run again.

Checked on 13 December 2026:

- **Paged.js's tables work only from 0.5, a beta.** Paged.js is maintained, its repository active, but its last stable release, 0.4.3, cuts rows off in Firefox, so the preview uses 0.5.0-beta.2, pinned, which the tests show to work in Chromium, Firefox and WebKit. Vivliostyle, the other maintained library, is under the AGPL, which the core can't take in.

## Development

Claude Code writes the code; it is not written by hand.

- **Conventions:** the project's conventions for Claude Code are in [`AGENTS.md`](../AGENTS.md), which `CLAUDE.md` links to.
- **Svelte's plugin:** [Svelte's official plugin for Claude Code](https://svelte.dev/docs/ai/mcp) should be installed. It provides current documentation and checks of the Svelte code, which makes up for SvelteKit 3 being new.
- **Tests:** the analysis and the metrics must have automated tests, since the metrics are the core of the tool. The analysis is tested as the pure function it is, on answers made up in the forms the providers actually write, with no database. The metrics, the settings module's review and save, and the rest are tested against a real PostgreSQL. The calls to providers are tested against real responses recorded once, and the tests never call the providers. GitHub Actions runs the linting, the type check, the tests, the measurement of the Excel writer's memory and the audit of the dependencies for every pull request.
- **The audit of the dependencies:** CI runs pnpm's audit of the dependencies and fails on a vulnerability of high or critical severity, so that one never slips into a release. A vulnerability that can't affect the tool is set aside by its identifier in pnpm's configuration in the repository, each with a comment that says why.
- **The documents' links:** a test, which `pnpm test` runs, checks every relative link in the README, `CONTRIBUTING.md`, the changelog, the guides, the product requirements, the technical design, the glossary and the ADRs. Each must lead to a file that exists, and each anchor to a heading in it, by GitHub's rules for anchors, from an established package, so that the documentation never sends a reader astray.
- **The interface's tests:** Playwright runs against the built app and a real PostgreSQL. A global set-up migrates a template database and fills it through the real import, with answers stored and analysed on fixed days over two years, so that both kinds of comparison have answers. Each Playwright worker runs the built app on a port of its own, against a copy of the template. The tests use no fake clock but give explicit periods in the address, and the figures they expect come from their own description of the answers stored, not from the metrics module.
  - **No test reaches a provider.** Each adapter's API address can be set from the environment, `AI_VISIBILITY_<PROVIDER>_API_ADDRESS`, which only the browser tests do. The harness runs a playback server that answers with a recording from `test/recordings`, chosen by the key the test enters or gives the app as `.env` would, such as one that gives a refused key or an unknown model. Every app the tests start asks the playback server in place of every provider, with none of the keys of the shell the tests run in.
  - **No test reaches the internet.** A fake receiver in the harness, built like the playback server, takes the deliveries. It checks their signatures with the standardwebhooks package and answers as each test asks: with a 2xx status, with an error, or not at all. The apps and workers that the tests start allow private addresses.
  - **No page breaks the Content Security Policy.** The harness fails a test when its page reports a violation of the policy, so that the policy is proven on every page the tests visit, the print preview among them.
