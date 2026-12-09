# Kntnt AI Visibility – technical design

Version 0.8 · 9 December 2026 · Thomas Barregren

This document says how the first version of Kntnt AI Visibility is to be built. [The product requirements](product-requirements.md) say what it is to do and why, and [the glossary](../GLOSSARY.md) defines the words both use. The technical choices are proposals that whoever builds the tool may revisit in the light of the project's actual state.

## Overview

The stored answers are the only source of what the tool shows, exports, prints and delivers. The flow runs from the settings to the metrics and on to the output:

```mermaid
flowchart LR
    settings["Settings:<br>questions, tracked companies,<br>domains, schedule,<br>provider settings"]
    run["Run"]
    providers["Providers:<br>Claude, Gemini, ChatGPT"]
    answers[("Answers,<br>stored unchanged")]
    analysis["Analysis:<br>hits and metrics"]
    output["Interface, report<br>and exports"]
    deliveries["Deliveries<br>to destinations"]

    settings --> run
    run -->|calls| providers
    providers -->|answers| answers
    answers --> analysis
    settings -->|name variants and domains| analysis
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
| Runtime | [Node.js](https://nodejs.org/en/about/releases/) 24 or 26, both LTS | SvelteKit's official adapter for self-hosting targets Node, and the other libraries are tested there first |
| Framework | [SvelteKit 3](https://svelte.dev/blog/sveltekit-3-is-here) with Svelte 5 and runes | A full-stack framework with one convention for pages, forms and server code |
| Interface | [shadcn-svelte](https://shadcn-svelte.com) with Tailwind 4 | The components are copied into the project and can be given a look of their own |
| Charts | shadcn-svelte's chart component, built on LayerChart | The same look as the other components |
| Translation | Paraglide | The command-line tool's ready-made choice for translation |
| Database | PostgreSQL with [Drizzle ORM](https://orm.drizzle.team) | Handles several organisations and also carries the job queue |
| Sign-in and roles | [Better Auth](https://better-auth.com/docs/plugins/organization) | Has ready-made modules for organisations with members and roles, and for Stripe |
| Scheduled runs | [pg-boss](https://github.com/timgit/pg-boss) | A job queue with cron schedules and automatic retries, stored in the same PostgreSQL |
| Calls to providers | [AI SDK 7](https://vercel.com/blog/ai-sdk-7) | One call for all three providers, with their own web search tools and [the source references as a list](https://ai-sdk.dev/docs/ai-sdk-core/generating-text) |
| Printing | Print CSS | The report page is printed from the browser, with no PDF engine on the server |
| Validation, tests, code style | Zod, Vitest, Playwright, ESLint, Prettier | The command-line tool's default choices |
| Package manager | pnpm | The most common in the Svelte world |
| Web server | Caddy | The same web server as in Konzilo |
| Operation | A Docker image run with Docker Compose, together with PostgreSQL and Caddy | The same set-up locally and on a server of one's own |

## Providers and metrics

- **A common interface:** every provider sits behind a common interface, so that a fourth can be added without changing other code. The AI SDK is used behind it, as [the known catches](#known-catches) say.
- **Margin of error:** the proposal is a 95% confidence interval by Wilson's method, which holds even with few answers and with shares close to zero.

## Data model

All data belongs to an organisation, and the answers are the only source of the metrics. The table shows the most important objects; names and details are settled during the build.

| Object | Holds | Belongs to |
| --- | --- | --- |
| Organisation | The body whose measurement the tool holds, and which owns all other data | Top of the model |
| User | Sign-in, name and role | Organisation |
| Provider setting | Provider, encrypted API key, model, web search on or off, and location | Organisation |
| Tracked company | Name, name variants and whether it is the own company. The own company also has domains, each with its pattern | Organisation |
| Question | Question text, status (active or paused) and groups | Organisation |
| Schedule | How many times a week every question is put to every provider | Organisation |
| Run | Start time, status and whether it was started by the schedule or by hand | Organisation |
| Answer | Provider, model, time, answer text, source references and the provider's raw response | Run and question |
| Hit | Kind (mention or citation), tracked company and which name variant or domain matched | Answer |
| Change record | Date, kind and description of a change to questions, name variants, schedule or model | Organisation |
| Destination | Name, address, signing secret and progress | Organisation |

- **Answers never change** once they have been stored.
- **Hits and metrics are derived** and can be recalculated from the answers.
- **The settings at the time of the call**, that is, model and web search, are stored with every answer. Old and new answers can then be compared.

## Destinations and deliveries

PostgreSQL is the tool's own database and does not count as a destination. Everything is written there first, and the destinations get copies. A destination thus complements the database and can never replace it, since the tool reads the answers from there.

- **A single mechanism:** the core app has one mechanism for destinations, namely signed deliveries over HTTP to an address that the user states. It is, in other words, a webhook.
- **Receivers:** a receiver is a stand-alone program that takes the deliveries and writes them to a particular store, such as BigQuery. Receivers are projects of their own, never part of the core app. This project supplies none, but documents the delivery format in the README's section on extending, so that anyone can write one.
- **Several at once:** zero, one or several destinations can be connected. Each has its own progress and its own retries. A destination that is down affects neither the collection nor the others.
- **Content:** answers and hits are delivered together with the questions, the groups and the tracked companies, so that the receiver can calculate by group.
- **At least once:** every record has a stable id and is delivered at least once, so that the receiver can discard duplicates. A new or reset destination can be given the whole history.
- **Delivery format:** the format is versioned and documented, since the receivers depend on it.

## Operation

The project supplies a Docker image with everything the tool needs and a Compose file that runs it together with PostgreSQL and the web server Caddy. The arrangement follows [Konzilo](https://github.com/konzilo/konzilo).

- **The same everywhere:** the same set-up runs locally and on a server of one's own, and `docker compose up` should be enough to start it. Where the server stands is not the project's concern.
- **Web server:** Caddy is the only container with ports to the outside, as in Konzilo.
- **Pinned versions:** the images are pinned to definite versions, as in Konzilo, so that every installation runs the same thing.
- **Backup:** the project has commands for backing up and restoring the database. How often and where to is a matter for whoever runs it. The README says clearly that it must be done, since the answers cannot be collected again.

## Prepared for SaaS

The first version is built for one customer but should not need rewriting for many. Only what is cheap now and expensive to change later is done from the start.

| Area | Done now | Waits until the SaaS stage |
| --- | --- | --- |
| Several organisations | All data is marked with its organisation, and every user has a role | Self-registration and invitations |
| Payment | Nothing | Subscriptions through Stripe |
| API keys | Encrypted storage, own keys per organisation | A decision on whether the service should provide the keys |
| Cost control | The number of calls per run is logged | Quotas per organisation |
| Operation | Docker Compose with the app, PostgreSQL and Caddy | The background jobs move to a process of their own if needed |

## Known catches

Checked on 9 December 2026:

- **SvelteKit 3 is new.** Version 3.0 came on 1 October 2026. [Remote functions](https://svelte.dev/docs/kit/remote-functions), a new way of calling server code from components, are still experimental. Build on load functions and form actions.
- **Drizzle has not reached 1.0.** Version 1.0 is still a [release candidate](https://releasebot.io/updates/drizzle). Start on the stable 0.x line and pin the version.
- **AI SDK moves fast.** Version 7 came on 25 June 2026. Pin the version and put the calls behind an interface of the project's own for each provider.
- **Bun is not the runtime.** [Bun's own guide](https://bun.sh/guides/ecosystem/sveltekit) points to the adapter svelte-adapter-bun, which is not one of SvelteKit's official ones. The code should be kept free of Bun-specific APIs, so that the switch can be made later.

## Development

Claude Code writes the code; it is not written by hand.

- **Conventions:** the project's conventions for Claude Code are in [`AGENTS.md`](../AGENTS.md), which `CLAUDE.md` links to.
- **Svelte's plugin:** [Svelte's official plugin for Claude Code](https://svelte.dev/docs/ai/mcp) should be installed. It provides current documentation and checks of the Svelte code, which makes up for SvelteKit 3 being new.
- **Tests:** the analysis and the metrics must have automated tests, since the metrics are the core of the tool.
