# Contributing to Kntnt AI Visibility

Contributions are welcome, of every kind: a bug you report, an idea, a correction to a document, a translation, a test, a fix, a feature, or a receiver of your own.

There are two kinds, and they differ in whose the work is afterwards.

| | A receiver | Work that goes into the core |
|---|---|---|
| What it is | A program of its own, in a repository of its own, that receives the tool's deliveries | A change to the files of this repository |
| Whose it is | Yours alone | Yours, with a licence to Kntnt Sweden AB |
| Its licence | Any you choose | Kntnt AI Visibility's, when it is released |
| What you agree to | Nothing | The contributor agreement, once |

## Receivers

A receiver takes the tool's deliveries over HTTP and writes them to a store, such as a data warehouse, as the README's [Extending](README.md#extending) describes. It talks to the tool only through the deliveries and holds none of its code, so it is a program of its own. It is yours: you choose its licence, its name and where it is published, and Kntnt asks for no rights in it and for no agreement.

For its name, [`TRADEMARKS.md`](TRADEMARKS.md) holds: *for Kntnt AI Visibility* is free to say, and Kntnt AI Visibility in the receiver's own name takes permission.

If a receiver needs something the deliveries do not carry, open an issue and say what it would take. A change to the delivery format is a contribution to the core, and a welcome one.

## Work that goes into the core

Everything that is to become part of this repository is a contribution to the core: a pull request, a patch, or code or text in an issue that is meant to be used.

You keep the copyright in what you contribute. Before it goes in, you agree once to [the contributor agreement](CONTRIBUTOR-AGREEMENT.md). It gives Kntnt Sweden AB a licence to release your contribution with Kntnt AI Visibility and to license it on other terms. It is of the same kind as the Apache Software Foundation's agreement.

The reason is this. Kntnt AI Visibility is released under the AGPL. Kntnt wrote it, and can therefore change those terms or license the tool otherwise. A contribution taken in under the AGPL alone would end that for the whole tool, since no part of it could move without that contribution's author. The agreement keeps the tool's terms in one hand.

It takes nothing from you. Your contribution stays yours to use as you like. What has been released under the AGPL stays available under it, since a release cannot be taken back.

### How to agree

In your first pull request, add a line about yourself to [`CONTRIBUTORS.md`](CONTRIBUTORS.md). The commit that adds it is your agreement, and it covers what you contribute from then on.

If you contribute as part of your work, or someone else has rights in what you write, name them on your line. The agreement's section 4 says what you assure about them.

### What is checked before a contribution goes in

1. **Its author is in `CONTRIBUTORS.md`,** by a commit of their own.
2. **It is its author's own work.** Where a part is someone else's, the pull request says whose it is and under which licence. Such a part comes in only if it leaves the rest of the core free: under a permissive licence, such as MIT, BSD, ISC or Apache-2.0, or as a file of its own that keeps its licence and binds no other file, which [`ACKNOWLEDGEMENTS.md`](ACKNOWLEDGEMENTS.md) then names. Code under the GPL, the AGPL or another licence that binds the work it is built into cannot be built into the tool's own code, whoever sends it.
3. **A new dependency has a permissive licence,** or is under the MPL or the LGPL and used as a library, unchanged. One that the code uses directly is named in `ACKNOWLEDGEMENTS.md`.
4. **It comes with tests, and the project's checks pass.** A change to the analysis or the metrics always comes with tests, since the metrics are the core of the tool.

Work by Kntnt's own people is Kntnt's, and needs no line.

## Before you start

- For anything larger than a fix, open an [issue](https://github.com/Kntnt/kntnt-ai-visibility/issues) first, so that the work fits where the tool is going. Search the existing issues before you open one.
- Use the words as [`GLOSSARY.md`](GLOSSARY.md) defines them, in code, comments and documentation alike.
- What people read is written in British English: the interface's source texts, the README, the documentation, the decision records, the changelog and the glossary. Code, comments and commit messages may use ordinary programming English, and a name that comes from a library keeps its spelling.
- Every source text of the interface is written in British English, in `messages/en.json`, and has a Swedish translation in `messages/sv.json`, which uses the Swedish terms that the glossary gives. A test fails where a text lacks its translation. Numbers and dates are written with the functions in [`src/lib/format.ts`](src/lib/format.ts), which write them as the language does.
- Nothing particular to one customer goes into the repository. Questions, tracked companies and API keys are settings, and code for one customer belongs in a private repository.
- A notable change gets a line under *Unreleased* in [`CHANGELOG.md`](CHANGELOG.md).

## The checks

GitHub Actions runs the project's checks for every pull request. Run them yourself first, with pnpm:

| Command | What it checks |
|---|---|
| `pnpm lint` | The formatting and the code; `pnpm format` formats it |
| `pnpm check` | The types |
| `pnpm test` | The analysis, the metrics and the commands, with Vitest |
| `pnpm test:e2e` | The interface, in a browser, with Playwright |

The tests start their own PostgreSQL in Docker, so Docker must be running. They need no database of yours and never read `.env`.

### The browser tests

`pnpm test:e2e` installs Playwright's browsers if they are missing, and runs the files that end in `.e2e.ts`, which lie beside what they test. Before the tests, it starts PostgreSQL in a container, migrates a template database, makes the other templates that [`test/browser/templates.ts`](test/browser/templates.ts) lists, and builds the app once, into a temporary folder. Each Playwright worker then runs the built app on a free port of its own, against a copy of a template, so that workers never see each other's writes. When the run ends, the container and the folder are removed. Runs in several checkouts can go on at once.

- **A test** imports `test` and `expect` from [`test/browser/test.ts`](test/browser/test.ts). It starts from an empty installation, unless its file names another template at its top, such as `test.use({ template: 'example' })`.
- **The client's address.** A test reaches the app directly and gives the client's address in `X-Forwarded-For`, as Caddy does, an address of the test's own, so that Better Auth's rate limiting, three sign-ins from one address in ten seconds, counts each test's sign-ins alone. A test that signs in more often gives its page another address with `newClientAddress()`. A file with `test.use({ behindCaddy: true, ignoreHTTPSErrors: true })` at its top reaches the app through Caddy instead, in a container of its own, from the image and with the Caddyfile of an installation.
- **The accessibility check,** `await expect(page).toBeAccessible()`, checks the page as it is with axe-core, in the light theme and in the dark, and fails on any violation of WCAG 2.2 AA in either.
- **Playwright's own options** go after the command, such as `pnpm test:e2e src/routes/page.svelte.e2e.ts` for one file, or `--headed` to watch the browser.

## Security

A security vulnerability does not belong in an issue. Report it privately, through the repository's **Security** tab and **Report a vulnerability**.
