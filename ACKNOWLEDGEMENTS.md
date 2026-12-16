# Acknowledgements

Konzilo AI Visibility stands on the work of others. This file names what it is built on, with thanks to those who made it, and says under which licence each part comes. While the tool is under construction, it names the planned stack, and it changes as the packages are installed.

## What the tool is made of

Without these there would be no Konzilo AI Visibility.

| Part | What it does in the tool | Licence |
|---|---|---|
| [SvelteKit](https://svelte.dev/docs/kit) (`@sveltejs/kit`) and [Svelte](https://svelte.dev) (`svelte`) | The framework for the pages, the forms and the server code | MIT |
| [SvelteKit's Node adapter](https://svelte.dev/docs/kit/adapter-node) (`@sveltejs/adapter-node`) | Makes the app a Node.js server | MIT |
| [Vite](https://vite.dev) (`vite`) | Builds the app | MIT |
| [shadcn-svelte](https://shadcn-svelte.com) (`shadcn-svelte`), on [Bits UI](https://bits-ui.com) (`bits-ui`) | The components of the interface, copied into the project | MIT |
| [Tailwind Variants](https://github.com/heroui-inc/tailwind-variants) (`tailwind-variants`), [cn](https://github.com/shadcn-ui/cn) (`cn`) and [tw-animate-css](https://github.com/Wombosvideo/tw-animate-css) (`tw-animate-css`) | Give shadcn-svelte's components their variants, their merged classes and their animations | MIT |
| [Lucide](https://lucide.dev) (`@lucide/svelte`) | The icons of shadcn-svelte's components | ISC |
| [Svelte Sonner](https://github.com/wobsoriano/svelte-sonner) (`svelte-sonner`) | The toasts, through shadcn-svelte's sonner component | MIT |
| [Tailwind CSS](https://tailwindcss.com) (`tailwindcss`, `@tailwindcss/vite`) | The styling of the interface | MIT |
| [LayerChart](https://layerchart.com) (`layerchart`) | The charts, through shadcn-svelte's chart component | MIT |
| [Paged.js](https://pagedjs.org) (`pagedjs`) | Lays out the pages of the Overview's print preview from the print CSS | MIT |
| [Paraglide JS](https://github.com/generaltranslation/paraglide-js) (`@inlang/paraglide-js`), with inlang's plugins for its messages (`@inlang/plugin-message-format`, `@inlang/plugin-m-function-matcher`) | The translation of the interface | MIT |
| [Drizzle ORM](https://orm.drizzle.team) (`drizzle-orm`) | Reads and writes the database | Apache-2.0 |
| [Postgres.js](https://github.com/porsager/postgres) (`postgres`) | Connects to PostgreSQL, for Drizzle ORM | Unlicense |
| [Better Auth](https://better-auth.com) (`better-auth`) | Signs people in, and holds the organisations, their members and their roles | MIT |
| [pg-boss](https://github.com/timgit/pg-boss) (`pg-boss`) | The job queue for the calls, the scheduled runs and the analysis, kept in PostgreSQL | MIT |
| [AI SDK](https://ai-sdk.dev) (`ai`, `@ai-sdk/anthropic`, `@ai-sdk/google`, `@ai-sdk/openai`) | Puts the questions to Claude, Gemini and ChatGPT, with their web search | Apache-2.0 |
| [Zod](https://zod.dev) (`zod`) | Checks data where it enters the tool | MIT |
| [smol-toml](https://github.com/squirrelchat/smol-toml) (`smol-toml`) | Reads the settings files | BSD-3-Clause |
| [mdast-util-from-markdown](https://github.com/syntax-tree/mdast-util-from-markdown) (`mdast-util-from-markdown`), with its GFM extension (`micromark-extension-gfm`, `mdast-util-gfm`) and the types of its syntax tree (`@types/mdast`) | Reads an answer's Markdown as GitHub writes it into a syntax tree that keeps where each part is in the text, so that the hits are marked where the analysis found them | MIT |
| [sanitize-html](https://github.com/apostrophecms/sanitize-html) (`sanitize-html`), with its types (`@types/sanitize-html`) | Cleans the HTML of an answer's formatted text before the page shows it, keeping only the elements and attributes the tool writes | MIT |
| [tldts](https://github.com/remusao/tldts) (`tldts`) | Tells a domain name in an answer from other words with a full stop in them, by the top-level domains in the [Public Suffix List](https://publicsuffix.org) | MIT, with the Public Suffix List under MPL-2.0 |
| [csv-stringify](https://csv.js.org/stringify/) (`csv-stringify`) | Writes the files of the exports as CSV, by RFC 4180, as a stream | MIT |
| [write-excel-file](https://gitlab.com/catamphetamine/write-excel-file) (`write-excel-file`) | Writes the files of the exports as Excel, with numbers, days, times and rates as such | MIT |
| [damerau-levenshtein](https://github.com/tad-lispy/node-damerau-levenshtein) (`damerau-levenshtein`), with its types (`@types/damerau-levenshtein`) | Counts the letters added, removed, replaced or swapped between a word of a question's text and the word that replaces it, for the rule that guards a correction | BSD-2-Clause, with its types under MIT |
| [Standard Webhooks](https://www.standardwebhooks.com) (`standardwebhooks`) | Signs each delivery to a destination with its secret, so that the receiver can check the signature with a library of Standard Webhooks in its own language; the tests check the signatures with it too | MIT, with the parts it bundles under MIT |
| [Node.js](https://nodejs.org) | Runs the tool | MIT, with parts under licences of their own |

## What runs beside it

The Compose project runs these as programs of their own. The tool talks to them and holds none of their code.

| Program | What it does for the tool | Licence |
|---|---|---|
| [PostgreSQL](https://www.postgresql.org) | Holds all the data, and the job queue | PostgreSQL License |
| [Caddy](https://caddyserver.com) | Serves the tool, with HTTPS | Apache-2.0 |

The images are built on those of Node.js, PostgreSQL and Caddy, and on the Linux distributions below them, each with the licences of what it holds.

## Tools for development

| Tool | What it does | Licence |
|---|---|---|
| [Vitest](https://vitest.dev) (`vitest`) | Runs the unit tests | MIT |
| [Testcontainers](https://node.testcontainers.org) (`testcontainers`, `@testcontainers/postgresql`) | Starts a throwaway PostgreSQL in Docker for the tests, and Caddy in front of the app for the browser tests | MIT |
| [Drizzle Kit](https://orm.drizzle.team/docs/kit-overview) (`drizzle-kit`) | Writes the database migrations from the schema | MIT |
| [Better Auth CLI](https://better-auth.com/docs/concepts/cli) (`auth`) | Writes Better Auth's tables into the schema | MIT |
| [Playwright](https://playwright.dev) (`@playwright/test`) | Runs the end-to-end tests in real browsers | Apache-2.0 |
| [PDF.js](https://mozilla.github.io/pdf.js/) (`pdfjs-dist`) | Reads the pages of a PDF that the browser tests print | Apache-2.0 |
| [read-excel-file](https://gitlab.com/catamphetamine/read-excel-file) (`read-excel-file`) and [fflate](https://github.com/101arrowz/fflate) (`fflate`) | Read back the Excel files that the tests write, their cells and their number formats | MIT |
| [github-slugger](https://github.com/Flet/github-slugger) (`github-slugger`) | Gives the documents' headings their anchors as GitHub does, for the test of the documents' links | ISC |
| [Ajv](https://ajv.js.org) (`ajv`), with its formats (`ajv-formats`) | Validates every body that the tests' fake receiver takes against the JSON Schema of a delivery, its days, times and ids included | MIT |
| [axe-core](https://github.com/dequelabs/axe-core) (`axe-core`), with its [Playwright integration](https://github.com/dequelabs/axe-core-npm/tree/develop/packages/playwright) (`@axe-core/playwright`) | Checks the pages for accessibility in the browser tests | MPL-2.0, used unchanged |
| [TypeScript](https://www.typescriptlang.org) (`typescript`), with Node.js's types (`@types/node`), and [svelte-check](https://svelte.dev/docs/cli/sv-check) (`svelte-check`) | Check the types of the code | Apache-2.0 and MIT |
| [ESLint](https://eslint.org) and [Prettier](https://prettier.io) (`eslint`, `prettier`), with their rules and plugins for JavaScript, TypeScript, Svelte and Tailwind (`@eslint/js`, `typescript-eslint`, `eslint-plugin-svelte`, `eslint-config-prettier`, `globals`, `prettier-plugin-svelte`, `prettier-plugin-tailwindcss`) | Check and format the code | MIT |
| [Svelte CLI](https://github.com/sveltejs/cli) (`sv`) | Sets up the project | MIT |

Each of these stands on many more.

## How the licences fit

Konzilo AI Visibility is released under the AGPL, version 3 or later, and Kntnt Sweden AB stays free to license its own code otherwise. What the tool takes from others must allow both.

- **Built into the tool:** only what is under a permissive licence, or under the MPL or the LGPL as a library used as it is. None binds the tool's code, though most ask for their notice to be kept.
- **Run beside the tool:** a program of its own keeps its own licence, whichever it is. The tool's licence does not reach it, and its licence does not reach the tool.

[`CONTRIBUTING.md`](CONTRIBUTING.md) says on which terms material of others comes in.
