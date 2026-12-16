# Contributing to Konzilo AI Visibility

Contributions are welcome, of every kind: a bug you report, an idea, a correction to a document, a translation, a test, a fix, a feature, or a receiver of your own.

There are two kinds, and they differ in whose the work is afterwards.

| | A receiver | Work that goes into the core |
|---|---|---|
| What it is | A program of its own, in a repository of its own, that receives the tool's deliveries | A change to the files of this repository |
| Whose it is | Yours alone | Yours, with a licence to Kntnt Sweden AB |
| Its licence | Any you choose | Konzilo AI Visibility's, when it is released |
| What you agree to | Nothing | The contributor agreement, once |

## Receivers

A receiver takes the tool's deliveries over HTTP and writes them to a store, such as a data warehouse, as [the guide to writing a receiver](docs/receivers.md) describes. It talks to the tool only through the deliveries and holds none of its code, so it is a program of its own. It is yours: you choose its licence, its name and where it is published, and Kntnt asks for no rights in it and for no agreement.

For its name, [`TRADEMARKS.md`](TRADEMARKS.md) holds: Konzilo is Kntnt's trademark, so *for Konzilo AI Visibility* is free to say, but Konzilo in the receiver's own name takes permission.

If a receiver needs something the deliveries do not carry, open an issue and say what it would take. A change to the delivery format is a contribution to the core, and a welcome one.

## Work that goes into the core

Everything that is to become part of this repository is a contribution to the core: a pull request, a patch, or code or text in an issue that is meant to be used.

You keep the copyright in what you contribute. Before it goes in, you agree once to [the contributor agreement](CONTRIBUTOR-AGREEMENT.md). It gives Kntnt Sweden AB a licence to release your contribution with Konzilo AI Visibility and to license it on other terms. It is of the same kind as the Apache Software Foundation's agreement.

The reason is this. Konzilo AI Visibility is released under the AGPL. Kntnt wrote it, and can therefore change those terms or license the tool otherwise. A contribution taken in under the AGPL alone would end that for the whole tool, since no part of it could move without that contribution's author. The agreement keeps the tool's terms in one hand.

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

- For anything larger than a fix, open an [issue](https://github.com/konzilo/konzilo-ai-visibility/issues) first, so that the work fits where the tool is going. Search the existing issues before you open one.
- Use the words as [`GLOSSARY.md`](GLOSSARY.md) defines them, in code, comments and documentation alike.
- What people read is written in British English: the interface's source texts, the README, the documentation, the decision records, the changelog and the glossary. Code, comments and commit messages may use ordinary programming English, and a name that comes from a library keeps its spelling.
- Every source text of the interface is written in British English, in `messages/en.json`, and has a Swedish translation in `messages/sv.json`, which uses the Swedish terms that the glossary gives. A test fails where a text lacks its translation. Numbers and dates are written with the functions in [`src/lib/format.ts`](src/lib/format.ts), which write them as the language does.
- Nothing particular to one customer goes into the repository. Questions, tracked brands and API keys are settings, and code for one customer belongs in a private repository.
- A notable change gets a line under *Unreleased* in [`CHANGELOG.md`](CHANGELOG.md).

## The checks

GitHub Actions runs the project's checks for every pull request. Run them yourself first, as [the guide to developing the tool](docs/developing.md#the-checks) describes.

## Security

A security vulnerability does not belong in an issue. Report it privately, through the repository's **Security** tab and **Report a vulnerability**.
