# Konzilo AI Visibility

A web app that puts the same questions to Claude, Gemini and ChatGPT, week after week, and measures how often their answers mention your brand and your competitors, and how often they cite your websites and theirs. You run it yourself, with your own API keys. It keeps every answer word for word, so that every metric can be traced to the answers behind it and worked out again.

## Status

**Built, and being tried.** The work went in five stages: collecting answers, measuring them, the interface, export and deliveries, and hardening, and all five are built. The tool puts the questions to the providers on a schedule, keeps every answer and finds the hits in it. Users sign in as administrators, integrators or observers, follow the metrics on the Overview, read the answers behind every figure, download the answers, the figures and the daily counts, and print any page, in British English or Swedish. Administrators change the settings and the API keys in Settings, and follow the runs, the failed calls and the use in Status. Administrators and integrators connect destinations in Destinations, and the tool delivers each complete day to them, signed, as [the guide to using the tool](docs/using.md) describes. When something fails, the tool says so, loses nothing typed and logs what went wrong, and `/health` tells a monitor whether the collection is running. The releases stay below 1.0 while the tool is tried further, but the settings file, the delivery format, the export files and the commands are meant to hold as a 1.0 would. [`CHANGELOG.md`](CHANGELOG.md) says what each release holds.

## Description

Konzilo AI Visibility asks a fixed set of questions through the providers' APIs on a schedule, stores each answer as it came, and finds in the answers the mentions of the brands you track and the citations of their domains. It reports the share of answers that hold such a hit over a period you choose, compared with the same dates a year earlier or with the period before.

### Key features

- **Claude, Gemini and ChatGPT, your own keys.** Each through its API with a key of yours, so that the calls are charged to your own accounts. You choose the model for each, and whether it searches the web, and both are stored with every answer. Other providers can be added.
- **Asked the same way every time.** Each question is asked word for word, in a new conversation, with the provider's own web search switched on by default and, where the provider allows it, a country set for the search to act from.
- **Mentions and citations.** A mention is a tracked brand named in an answer. A citation is a web address or source reference in an answer that points to one of a tracked brand's domains, yours or a competitor's. The two are counted apart, and once together, as exposure: an answer that mentions or cites a brand, or both.
- **Competitors in the same answers.** Your brand and any number of competitors are measured in the same answers, so that their metrics compare directly.
- **Metrics you can judge.** Every value comes with the number of answers behind it and a 95% confidence interval, so that a change resting on few answers looks as uncertain as it is.
- **Any period, against last year or the period before.** A value covers the period you choose, such as a quarter, and a chart shows the value of the 28 days up to each of its days. Each value is compared with the same dates a year earlier or with the previous period, and in the first year, before there is a year to compare with, the tool turns to the previous period by itself. The change is given in percentage points, with a margin of error of its own. Every metric can be broken down by question, by brand, by provider and by group of questions.
- **The answers behind every figure.** Every count of answers on the Overview's cards and tables opens the answers it counts, with the mentions and citations marked in them.
- **Answers kept as they came.** Answers never change. Hits and metrics are worked out from them, and are worked out again when you add a name variant or an ending or change what counts as a brand's website.
- **Set up in the browser.** Administrators change the settings in Settings, as a draft that a review lists in plain words before one confirmation saves it, and follow the collection in Status, with no shell on the server. A settings file, imported with a command, does the same.
- **The organisation's people can watch.** Administrators set everything up. Observers see all results, read the answers, download and print, but change nothing and never see the keys. Integrators, such as a technician at the organisation or a consultant it hires, do the same, and also connect the organisation's store, but change nothing else.
- **Your data, out when you want it.** Raw and processed data download as CSV, Excel and JSON, are delivered a day at a time, signed, to receivers that write them to stores of your own, such as a data warehouse, and can be taken out in full.
- **A report on paper.** Every page prints cleanly from the browser, which can also save it as a PDF, and the Overview prints as a report that stands on its own, after a preview of its pages.
- **In English and Swedish.** The interface is in British English with a Swedish translation, and can be translated into other languages.

### The problem

When someone asks an AI assistant which supplier to choose, or how to solve a problem your company solves, the answer may name you, a competitor or nobody. You do not see it happen. Web analytics records a visit only when the person follows a link, and the answer differs from one time to the next, so asking the question yourself now and then says little. A company that wants to know whether AI assistants bring it up needs the same questions, asked the same way, many times, over a long period.

### How this tool helps

The tool turns the answers into a share that can be followed over time. It asks every question of every provider as many times a week as the schedule says, spread over the days of the week, and finds a mention of a brand in each answer that names it. Over 28 days or more the share of answers with a hit becomes a metric that moves when the visibility does, not when one answer happens to differ. Because the answers are stored as they came, the metrics can be checked against them, worked out again when the rules for a hit change, and handed over in full to whoever takes over the measurement.

### Limitations

- **What the APIs answer, not what people see.** The tool asks through the providers' APIs. The ChatGPT, Claude and Gemini apps add instructions, memory and personalisation of their own, so a person in an app may get another answer. The interface and the printed report say so.
- **Text matching, not understanding.** A mention is a name variant found as a whole word, on its own or with one of the organisation's endings, such as the genitive s, directly after it. A name that is also an ordinary word gives false hits, and so does a name that lies inside another tracked brand's, since both brands are then mentioned. A spelling that is not on the list of name variants is missed, and so is a form that no ending gives, such as an irregular one, unless it goes on the list as a name variant of its own. A mention counts whether the answer praises the brand or warns against it. The tone of a mention and its position in the answer are not measured.
- **A web address is not a mention.** A brand named only inside a web address, a link's target or an email address is not mentioned, while the text of a link counts, unless it is itself a web address. A brand whose name is a domain name, such as Example.com, is mentioned where the answer writes that name on its own, if it is one of the brand's name variants, but the name is then not a web address, and so no citation. Written with `www.`, `https://` or a path, it is a web address and no mention.
- **The past cannot be collected.** An answer not asked for today cannot be had later, and a question reworded, rather than corrected, is a new question, with no history.
- **The cost is yours.** Every call to a provider is paid for, and the questions, the providers and the schedule decide how many calls there are. Settings shows how many calls a month the settings give, and the review before a save how a change alters that.
- **Not a search-engine tracker.** The tool measures neither positions in search engines nor traffic from AI assistants, and it is not a full AI analytics tool.
- **No PDF file.** The Overview is printed as a report from the browser, which can save it as a PDF.

## Quick start

The tool runs with Docker and Compose, on a server with a domain name that points to it or on your own machine, as [Requirements](docs/running.md#requirements) says. `<version>` is the release to install, such as `0.7.0`:

```bash
git clone --branch v<version> https://github.com/konzilo/konzilo-ai-visibility.git
cd konzilo-ai-visibility
cp .env.example .env    # and fill it in, as The environment describes
mkdir settings          # the folder of the settings files
docker compose up -d
docker compose exec worker node src/worker/cli.ts link
```

1. **Install it,** as [Installation](docs/running.md#installation) describes, with the variables in `.env` that [The environment](docs/running.md#the-environment) lists.
2. **Become the first administrator** with the link that `link` prints, as [The first administrator](docs/running.md#the-first-administrator) describes.
3. **Set up the measurement** in Settings: the providers and their API keys, the own brand and its competitors, the questions and the schedule, as [Setting it up](docs/using.md#setting-it-up) describes.
4. **Back up the database,** as [Backups](docs/running.md#backups) describes, since the answers cannot be collected again.

## Documentation

- **[Running the tool](docs/running.md),** for whoever installs and runs it: the requirements, the server's size and the cost, a walk from an empty server to the first run, the installation, the environment, the commands, the users, a shared web server, backups, upgrading, health, the log and troubleshooting.
- **[Using the tool](docs/using.md),** for its users, which **Help** in the user menu opens: what it measures, setting it up in Settings or a settings file, signing in, the roles, the Overview, Status, the downloads, Destinations, printing, what the tool does when something fails and the frequently asked questions.
- **[Writing a receiver](docs/receivers.md),** for whoever writes a program that takes the tool's deliveries into a store of the organisation's own: a delivery, its kinds, its change records, its JSON Schema, its signature, replacing a day and the versions.
- **[Developing the tool](docs/developing.md),** for whoever works on its code: the checks, the browser tests, the layout of the code, adding a language or a provider, making a release and the technical documents.

## Contributing

Contributions are welcome, and [`CONTRIBUTING.md`](CONTRIBUTING.md) says how. A receiver is a program of its own, and its author's alone. Work that goes into this repository comes in under [the contributor agreement](CONTRIBUTOR-AGREEMENT.md), by which its author keeps the copyright and gives Kntnt Sweden AB a licence to it.

## Acknowledgements

Konzilo AI Visibility is built on SvelteKit, shadcn-svelte, Drizzle ORM, Better Auth, pg-boss and the AI SDK, runs beside PostgreSQL and Caddy, and uses many libraries. [`ACKNOWLEDGEMENTS.md`](ACKNOWLEDGEMENTS.md) names them, with thanks, and says how their licences fit.

## Licence

Copyright (C) 2026 Kntnt Sweden AB

Konzilo AI Visibility is free software: you can redistribute it and/or modify it under the terms of the GNU Affero General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version.

Konzilo AI Visibility is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the GNU Affero General Public License for more details.

[`LICENSE`](LICENSE) holds the licence's text. Its identifier is `AGPL-3.0-or-later`. Whoever runs a changed version of the tool for others over a network must offer them its source, as the licence's section 13 says.

## Name

The licence covers the code, not the trademark. Konzilo is a trademark of Kntnt Sweden AB, and every use of it, alone or in a name such as Konzilo AI Visibility, is protected. Anyone may say truthfully that they use, build on or host Konzilo AI Visibility; other uses of Konzilo take Kntnt's permission, as [`TRADEMARKS.md`](TRADEMARKS.md) says.

## Changelog

All notable changes are recorded in [`CHANGELOG.md`](CHANGELOG.md), which follows [Keep a Changelog](https://keepachangelog.com/) and [Semantic Versioning](https://semver.org/). Each release is also on the [GitHub releases page](https://github.com/konzilo/konzilo-ai-visibility/releases).
