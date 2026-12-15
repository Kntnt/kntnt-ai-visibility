# Kntnt AI Visibility – product requirements

Version 0.10 · 14 December 2026 · Thomas Barregren

This document says what the first version of Kntnt AI Visibility is to do, for whom and why. [The technical design](technical-design.md) says how it is built, and [the glossary](../GLOSSARY.md) defines the words both use. The document sets out goals and direction. Whoever builds the tool may choose how to work, and may depart from it where the project's actual state requires.

## Purpose and background

Kntnt AI Visibility regularly puts questions to AI assistants and measures how often a brand and its website appear in the answers. The purpose is to give a company a recurring measure of its visibility in those answers. To start with, the AI assistants are Claude, Gemini and ChatGPT, which the tool reaches through their APIs and calls providers. Others can be added.

- **First use:** Kntnt measures for its customers, from 1 January 2027, in an installation for each.
- **In time:** a paid SaaS service for many customers.
- **Form:** an open-source web app.
- **Name:** Kntnt AI Visibility.

## How the tool works

At every run the questions go to every provider that is switched on. The answers are stored unchanged, and everything that is shown, exported or printed is worked out from them.

An installation of the tool holds one organisation, the body whose measurement it is, with its users, settings and answers. Whoever measures several, such as an agency or a host, runs one installation for each, each with a database of its own. A backup of that database is then the complete extraction of one measurement, and one organisation's data never meets another's. [ADR 0002](adr/0002-hold-one-organisation-per-installation.md) records why. An installation that already holds several, from before the third stage, goes on collecting for all of them until it is split, and its interface says that it must be.

## Goals

The first version should do its job and not much more. It should let a user:

- connect their own API keys for Claude, Gemini and ChatGPT
- set up questions that are asked on a schedule, and sort them into groups
- measure how often the own brand appears in the answers at all, how often it is mentioned and how often its domains are cited
- measure the same for the competitors, in the same answers
- follow the metrics over any period, and compare them with the year before or with the period before
- see the results in a modern interface, in British English and Swedish, that can be translated
- let the customer in as an observer, with the right to see but not to change
- export both raw and processed data, and have them delivered automatically to stores outside the tool
- print any page straight from the browser, and the Overview as a report

Three quality goals carry as much weight as the features:

- **Appearance:** the interface should be modern and fresh.
- **Code:** well written, built on stable and reliable components.
- **Contributions:** as little home-made as possible, so that others can contribute easily.

## Out of scope

The first version leaves out the following:

- **Analytics and search engines:** the tool should not become a full-blown AI analytics tool or a SERP tool, that is, a tool that tracks positions in search engines.
- **The SaaS stage:** payment, self-registration and customer administration belong to it.
- **Several organisations in one installation:** an installation holds one, and there is no role above the administrator.
- **Email:** the tool sends no email. An administrator passes on the links for choosing a password that the tool gives.
- **Other ways to sign in:** passkeys, and signing in through Google or Microsoft.
- **Receivers:** a receiver for a particular store, such as BigQuery, is a project of its own. This project supplies none, and the tool is tied to no particular store.
- **A PDF file:** no finished PDF file is produced. Printing from the browser takes its place. A PDF file, for example for automatic mailings, can be added later if printing is not enough.
- **Tone and position:** the tone of a mention and its position in the answer are not measured.
- **Retention:** answers are not cleared out of the tool's database after a set time. A retention period can be added later.

The large, flexible solution is not built now. The choices should still hold for it.

## A typical measurement

Kntnt runs the tool for a company that wants to know how often AI assistants mention or cite its brand and its competitors when buyers ask them for help. The measurement follows the company for a year and compares each value with the year before, and in its first year, before there is a year to compare with, with the period before. A typical measurement looks like this:

| Aspect | In a typical measurement |
| --- | --- |
| Questions | About 50 questions, phrased as the company's buyers would ask them and asked word for word. They are spread over the company's areas, target groups and places, and some start from a problem the buyer has. No question names the own brand or a competitor |
| Groupings | Area and place. A question can name a town, ask about the whole country or name no place at all |
| Providers | ChatGPT, Claude and Gemini, each with a model close to the one most of its users meet in the provider's app, and a medium reasoning effort |
| Settings | Web search on where the provider's terms allow the answers to be stored and analysed, the company's country as the country the web search acts from where the provider allows one, and a new conversation for every question. The settings stay fixed during the year |
| Volume | Every question is asked twice a week of every provider. That gives 300 answers a week, spread over the days of the week, and about 1,200 in a 28-day window. The margin of error is then two to three percentage points, so a change of one or two points says little |
| Tracked brands | The own brand and about a dozen competitors, each with its name variants, including common misspellings, and its domains |
| Metrics | The exposure rate of the own brand, with its mention rate and citation rate, and the same rates of the competitors on the same answers beside them |
| Reporting | For a period, such as a quarter, and within it by provider, by group, such as area or place, and by question, where a single question's margin of error is wide |
| Storage | The answers are kept word for word for years, both in the tool and in a store outside it. The company owns its data and must be able to get it out |
| Reporting elsewhere | The company's own reporting is done in other tools. They read the tool's data and combine it with other measurements, such as visibility in Google's search results |
| Operation | Kntnt runs an installation of the tool for the company, holds the accounts with the providers and lets the company's people in as observers |

A measurement can rest on mentions alone, but the tool counts citations, and with them exposure, all the same. Getting the answers into a store such as BigQuery is the work of a receiver, a project of its own outside this one, which takes the tool's deliveries at a destination.

## Providers and API keys

The tool puts the questions to the providers through their APIs, with the user's own keys. A provider is an AI service, such as Claude from Anthropic, Gemini from Google or ChatGPT from OpenAI. The first version has these three, and others can be added.

- **Adding a provider:** Settings shows only the providers that have been added, and offers the others that the tool can ask. A provider is switched off rather than removed, so that its answers keep their provider, and one that is switched off is shown dimmed. Each provider's card shows the settings that provider takes, and nothing it lacks, such as a country for one that takes none.
- **Plug-ins, in time:** the providers are to become plug-ins, with Claude, ChatGPT and Gemini shipped with the tool, so that another can be added without changing the tool. That is the direction beyond the third stage, not part of it: until then, every provider is built into the tool's own code.
- **Own keys:** one API key per provider, from the user's own account with it, so that the cost of the calls falls on that account. A key comes from the server's `.env` or is entered by an administrator on the provider's card in Settings, and a key entered there is used from the next call, without a restart. Where both give one, the key in `.env` wins, so that whoever runs the server keeps the last word, and the card says that the key comes from `.env` and can't be changed in Settings.
- **Safe storage:** a key entered in the interface is stored encrypted with a secret of its own, `AI_VISIBILITY_KEY_SECRET`, which is set in `.env` and kept apart from the backup, so that a copy of the database alone gives no key away. Once saved, a key is never shown again, only its last four characters and when it was saved. The secret is optional: without it, keys are given in `.env` alone, and the card says how to set one. A key that can no longer be read, such as after the secret has changed or the database was restored elsewhere, must be entered again, and a call without a readable key fails with an error that says so.
- **Tested before saving:** saving, in Settings, a provider that is switched on, with new settings or a new key, first makes a short test call with them, which gives up after two minutes. If it fails, nothing is saved, and the administrator sees the provider's error and whether trying again may help. The card then says when the provider was last tested and which model answered. A provider that is switched off gets no test call, so that one can be prepared without a key. An import makes no test call: the `check` command tests the providers after it.
- **Model:** the model used with each provider is set as free text, so that a new model can be used the day it is released, and it is stored with every answer. The card shows the model the provider last reported beside the one asked for, so that a model the provider has moved is noticed.
- **Web search:** by default the calls should be made with the provider's own web search tool switched on. Without it the models seldom give links, and the citation rate is then almost empty. It can be switched off for each provider.
- **The providers' terms:** they differ, they change, and some limit what may be done with the answers. The tool does not judge them; the README warns that whoever runs the tool must check them.
- **Country:** where the provider allows it, a country can be given for the web search to act from, chosen from a list with the countries' names in the reader's language.
- **Effort:** where a model has a setting for how much it reasons, it is set explicitly, chosen from the efforts the provider offers, never left to the provider's default, and stored with every answer.
- **New conversation:** every question is asked in a new conversation, with no earlier messages.
- **Fixed settings:** model and settings stay fixed for as long as the metrics are to be compared. If a provider stops offering the model, its successor takes over. Every change is saved with its date as a change record, so that the interface and its printouts can state it.
- **Errors:** a call that fails is retried a limited number of times. Failed calls are logged and are not counted in the metrics.

The tool measures what the APIs answer. That is not identical to what a person sees in the ChatGPT, Claude and Gemini apps, and every page with results and every printout says so.

## Questions, tracked brands and schedule

The user sets four things: which questions are asked, what counts as a hit, how often the questions are asked and from which day the answers count. An administrator changes these settings in the interface's Settings, or in a settings file that the `import` command reads, and the `settings` command writes the current settings out as such a file. In Settings, the changes are kept as a draft and saved together, after a review that says in plain words what saving will do: the change records it makes, and anything slow or costly, such as working out the hits again or a test call to a provider. [ADR 0003](adr/0003-save-the-settings-as-one-draft.md) records why. Settings and the import go through the same rules, so they check the same things, write the same change records and work out the hits again alike. Saving writes only the fields that were changed, so the last write wins only where two people change the same field, and a tracked brand's name variants, like the endings, are one field. An import sets the settings to what its file says, so it overwrites what was changed in the interface wherever the file says otherwise.

- **Questions:** free text, asked word for word. An administrator can add questions, pause and resume them, and archive them, but never delete them: an archived question is no longer asked, keeps its answers and can be brought back, as the same question with its answers. A reworded question is a new question, since the old answers were given to the old wording and cannot be worked out again, and the old question is archived with its answers. A corrected question, such as one with a spelling put right, stays the same question. When an administrator changes a question's text in Settings, they choose which it is, and a rule makes the safe choice the default and warns them when they call more than a small change a correction, as [ADR 0004](adr/0004-let-an-administrator-correct-a-question.md) records. In a settings file, where a question is known by its text alone, a changed text is always a new question. Every answer keeps the text its question was asked with, so that an answer from before a correction shows how its question was worded. The questions should be phrased as buyers would ask them and should name no tracked brand, since a name in the question steers the answer.
- **Groupings:** every question can be placed in one or more groupings, such as area and place, in at most one group in each. The metrics are reported by group. A grouping or a group can be renamed and keeps its questions.
- **Tracked brands:** the own brand and any number of competitors. Every brand has one or more name variants, such as different spellings, common misspellings and the name written as two words. The name variants should give no false hits: a brand whose name is also an everyday word, or is used about a whole trade, is tracked by a longer form of the name only. The first tracked brand added is the own brand, which can't be removed, only swapped, by making a competitor the own brand, so that the measurement always has one. A tracked brand can be renamed and keeps its hits.
- **Endings:** letters that the language adds to a name, such as the Swedish genitive s in "Examples tjänster", after which a name variant still counts as a mention. They are a setting of the organisation and go with every tracked brand alike. They are the genitive s unless the user gives others, or none. A form that no ending gives, such as an irregular one, is given as a name variant of its own.
- **Domains:** every tracked brand, the own brand and each competitor alike, can have one or more domains. For every domain there is a pattern, a regular expression, that decides which links to it count as citations. The tool proposes a pattern that covers the domain and all its subdomains, and the administrator can change it. In Settings, a pattern is set in a simple mode, as the whole domain and its subdomains, the domain only, with or without www, or only under a path, or, under Advanced, as the regular expression itself, and a web address can be tested against it before it is saved. A domain may be given under more than one brand, and an address that matches both is a citation of each.
- **Schedule:** the user states how many times a week every question is asked of every provider, and at what time of day. The calls are spread evenly over the days of the week. No run is made until a schedule is saved. An administrator can also start a run by hand, in the Status view.
- **Measurement start:** the user can give the organisation a measurement start, the first day whose answers count in the metrics, so that the answers collected while the settings were still being tried out count in none. The answers from before it are kept, so that the start can be moved. Without one, every answer counts.
- **Change records:** changes to the settings that can affect the metrics, such as questions and their corrections, name variants, endings, any brand's domains, the measurement start, the schedule and the providers' models and web search, are saved with their dates, since they affect comparability over time. Changes that cannot affect them, such as the organisation's name, get none. A change of time zone is recorded with the schedule, since it moves the runs and the day each answer belongs to. Renaming a tracked brand, grouping or group makes one change record that says so, and a correction's change record gives the text before and after. Change records are shown in the reader's language, except those from before pass 3b, which keep their English wording. From pass 3b, each also records who made it: a user, by name, the import, or the provider, for a model it reported. Only Status shows who, so that the Overview and the report stay about the measurement.

The answers vary from one time to the next, so every metric rests on many answers. The number of questions and calls drives the cost with the providers directly, so Settings shows how many calls a month the settings give, such as "About 1,248 calls a month: 24 questions, 3 providers, 4 times a week", and the review before saving shows how a change alters that.

## Measurement and metrics

The metrics are worked out from the stored answers, never the other way round. They can then be worked out again when the settings for hits or the rules for hits change.

The analysis looks for two kinds of hit in every answer:

- **Mention:** a tracked brand, in one of its name variants, with or without one of the endings, appears in the text of the answer, outside any web address or email address.
- **Citation:** a web address or source reference in the answer matches the pattern for one of a tracked brand's domains. It is a citation of the brand whose domain it matched.

The rules for a hit:

- **Method:** hits are found by text matching, not by a language model. That makes the result repeatable and cheap.
- **Beside the collection:** the hits of an answer are found after it is stored, in a step of its own, so that an error in the analysis can never cost an answer.
- **Whole words:** a name variant counts only as a whole word, ignoring upper and lower case. Letters, combining marks and digits of any alphabet, å, ä and ö among them, make up words. Spaces, hyphens, apostrophes, colons, punctuation and Markdown's marks for emphasis and tables separate them. So "Example-appen", "**Example**", "Example:s", "Example's" and a name in a table cell count, but "Exampleappen" does not.
- **Endings:** a name variant also counts with one of the endings directly after it, as in "Examples tjänster", but only together with it as a whole word, so "Examplesjour" does not count. In a name variant of several words, the ending follows the last word.
- **Spaces and invisible characters:** a space in a name variant matches any run of whitespace, such as a line break or a no-break space. Invisible characters inside a word, such as a soft hyphen, are ignored, and the text and the name variants are compared in the same Unicode normal form.
- **Web addresses:** a web address is the target of a link, an address that begins with `http://`, `https://` or `www.`, or a domain name whose last part is a top-level domain in the public list of them, such as `example.com`. An abbreviation such as "t.ex." is not one, and nor is a name followed by a full stop and a word that is no top-level domain, or a domain name that is a name variant, as below. The list comes from an established, maintained package, not from one of the project's own.
- **What is not a mention:** a name inside a web address, a link's target or an email address. A link's text counts as text, unless it is itself a web address, so `[Example](https://example.com)` is a mention and `([example.com](https://example.com/page))` is not. The titles of source references are not searched.
- **A name that is a domain name:** a domain name written on its own in the text, with no `www.`, scheme or path, that is, as written, one of a tracked brand's name variants, with or without one of the endings, is a mention of that brand, whether the own brand or a competitor. It is not a web address, and so no citation. So with Example.com as a name variant, "Example.com", "**Example.com**", `` `example.com` `` and "Example.com:s" are mentions, while `www.example.com`, `https://example.com` and `example.com/page` are web addresses. So it is in a link's text too, where the name is as visible as anywhere else: with Example.com as a name variant, `([example.com](https://example.com/page))`, as ChatGPT writes its sources, is a mention, and its target a citation, just as `[Example](https://example.com)` is.
- **Where citations are found:** in every source reference, by the address it led to where it was a provider's redirect that was followed; in every link's target; and in every web address in the text, with `https://` put before one that has no scheme. The patterns are tested ignoring upper and lower case. An email address is never a citation.
- **Once per answer:** an answer has one mention per tracked brand and name variant, and one citation per domain and address, however often each occurs.
- **Overlapping names:** each tracked brand is looked for on its own, so where one brand's name lies inside another's, both are mentioned. The name variants should avoid that.

The metrics are shares of the answers in a window, worked out for every tracked brand on the same answers:

| Metric | Definition |
| --- | --- |
| Exposure rate | The share of answers that mention or cite the brand, or both, each answer counted once |
| Mention rate | The share of answers that mention the brand |
| Citation rate | The share of answers with at least one citation of the brand's domains |

- **Three metrics:** the exposure rate says how often the brand appears at all, and the mention rate and the citation rate how it appears. An answer that both mentions and cites the brand counts once in its exposure, so the exposure rate is not the sum of the other two.
- **Period:** the user chooses a period by its first and last day, and its values are worked out with the whole period as their window, so that a quarter gives one value with a small margin of error.
- **Daily values:** for every day of a period, the value of the 28-day window that ends that day, as a moving average, so that a curve shows how the visibility develops. A window of 28 days holds four of each day of the week, so the rhythm of the week does not move the value.
- **The answers counted:** an answer belongs to the day of its run, in the organisation's time zone. Every answer counts, however it ended, and so do the answers of runs started by hand, of questions since paused or archived and of providers since switched off. Failed calls never count, nor do the answers from before the measurement start. An answer whose hits have not yet been found by the current rules counts in no value, and the user is told how many such answers there are.
- **The comparison:** a period's values are compared with those of the same dates a year earlier, that is, the window of the same length that ended 365 days earlier; with those of the previous period, the window of the same length that ended the day before the period began; or with none. The difference, the year-on-year or the period-on-period change, is given in percentage points, with its own margin of error at 95% confidence. A change is clear when its margin of error leaves out zero. Only a clear change is coloured, and any other is shown in grey and in parentheses, so that chance is never taken for a change. Where either window has no answers, there is no change.
- **The fallback:** unless the user chooses, the comparison is a year earlier where that window has answers under the same filters, otherwise the previous period where it has, and otherwise none, so that the first year still shows a change. The user is told why the comparison is what it is, when a comparison they chose has no answers, and when it begins before the first day with answers.
- **Breakdown:** by provider, by tracked brand, by group and by question. A breakdown by a grouping has a row for the answers to questions in no group of it, so that its rows add up to the total. A question counts in the groups it is in now. A single question gets few answers, so its margin of error is wide, but its values are shown all the same, since the margin of error shows how certain each is, and together they show which questions the brand does well in.
- **Filters:** the values can be narrowed to some providers, and to some groups or a single question. Groups of the same grouping are taken together, and groups of different groupings narrow each other.
- **Basis and margin of error:** every value is shown with its basis, the number of answers it rests on, and with its margin of error at 95% confidence. The margin of error must hold even with few answers and with shares close to zero. There is no fixed limit for how few answers will do; the margin of error shows how certain the value is.
- **Changed settings:** when the tracked brands, the name variants, the endings, the domains or their patterns change, the hits of every stored answer are worked out again at once, a single time however many such changes are saved together, and the user sees how many answers held a mention and a citation of each brand before and after. Renaming a tracked brand, or making a competitor the own brand, changes no hit and works nothing out again. When a release changes the rules for a hit, the stored answers are analysed again by themselves. A reworded question cannot be worked out again backwards.

## Interface

The interface should feel modern and fresh, and it is where the user sees their data. This applies to the whole of it:

- **Signing in:** users sign in with their email and a password of at least 12 characters, and stay signed in for 30 days, renewed whenever they use the tool. Every page but those for signing in, setting up and choosing a password needs sign-in.
- **Setting up:** whoever runs the server makes a one-time set-up link with a command. Whoever opens it becomes the first administrator, and gives the organisation its name and time zone, unless an import has already created it. The same command makes a link for choosing a new password, to rescue an administrator who has lost theirs. The rest of the settings can then be built in Settings, in any order, without a settings file. Once the tool is installed, its users need no shell.
- **Users:** an administrator adds users as administrators or observers, passes on the link for choosing a password that the tool gives each, and can change their roles and remove them. The organisation keeps at least one administrator.
- **Administrator:** the role that can do everything: settings, keys, questions, tracked brands, schedule, destinations, users and Status.
- **Observer:** the customer's role. An observer can see all results, filter them, read the answers behind them, see the change records and the models, download exports and print. An observer cannot change anything and sees neither settings, Status, API keys nor the destinations' secrets, and the server refuses an observer whatever an observer may not see.
- **Settings' sections:** Settings shows one section at a time, chosen in a menu at its side, or above it on a phone, and the page's address keeps the one chosen, so that reloading, the back button and a link keep it. Switching sections loses nothing typed and leaves the draft as it is, and the menu marks each section that holds changes not saved or a field that breaks a rule, so that they can be found from any section. On paper, every section prints, without the menu.
- **Editing the settings:** every section of Settings but Users can be edited. The changes are kept as a draft in the browser tab, each changed field marked, and a bar says how many are unsaved, with **Review and save** and **Discard**. The review is worked out against the settings as they are when it opens. It lists every change record that saving will make, what it changes without a change record, such as the organisation's name or a new API key, anything slow or costly, how the calls a month change, and any change that can no longer be made, since its item has been removed or archived meanwhile, which is left out. One confirmation saves the whole draft at once. If the settings change between the review and the confirmation, the administrator is asked again, with the new review, and if any part of the save fails, nothing is saved and the draft stays. Leaving Settings, by a link or the browser's back button, reloading or closing the tab with changes unsaved asks first. Users are added, changed and removed at once, outside the draft, so that a link for choosing a password is never held back.
- **Language:** the source language is British English, and the project supplies a Swedish translation, sv_SE, in the glossary's Swedish terms. Others can be added. The language is chosen from the browser at the first visit and can be changed in the user menu, and numbers and dates are written as the language writes them.
- **Look:** built from shadcn-svelte with one accent colour, in light, dark or auto, which follows the system. Rises are shown in blue and falls in orange, so that colour-blind readers can tell them apart. The own brand's curve is drawn with a band that shows its margin of error while no competitor's curve is shown. Every tracked brand's curve stands out at a contrast of at least 3:1 against the card, and the own brand's against the band too, in both themes.
- **Reach:** the interface meets WCAG 2.2 AA, works in current Chrome, Edge, Firefox and Safari, and can be read on a phone.

The views:

| View | Shows |
| --- | --- |
| Overview | The own brand's exposure rate, mention rate and citation rate for a chosen period, compared with a year earlier or with the previous period: as cards, as curves of the daily values with any competitor's a click away, and in tables by question, brand, provider and group, the brand table with every tracked brand |
| Settings | Providers and keys, questions and groupings, with the archived questions apart, tracked brands with their name variants and domains, the endings, the measurement start, the schedule, destinations and users, one section at a time, every section but Users edited as one draft. For administrators only |
| Status | The runs and the failed calls of the last 14 days, the answers that await analysis with the analysis's latest error, this month's use of calls, tokens and searches per provider, every change record with who made it, and a button that starts a run by hand. It updates itself while a run is going. For administrators only |

- **The answers behind a figure:** every count of answers on the Overview, a basis among them, opens exactly the answers it counts, newest first. An answer shows as formatted Markdown, as the provider's app would show it, or as raw text, with its hits marked: the own brand's mentions and citations apart from the competitors', and other web addresses and email addresses as neither. It also shows the model asked for and the model that answered, the settings it was asked with, how it ended, how its run was started, and its source references as links that can be clicked. An answer from before a correction of its question shows how the question was asked. HTML in an answer is shown as text and never run.
- **Filters:** the Overview can be narrowed to a period, to some providers, and to some groups or a single question. Its filters are kept in the page's address, so that a view can be bookmarked or sent to someone with access.
- **Notes:** the Overview says how many answers await analysis and lists the period's change records. While the settings lack a provider switched on with a key, the own brand, an active question or the schedule, it lists what is missing, with a link to Settings for an administrator, to the section that sets it where one thing is missing, while an observer is told that an administrator must finish the settings.

## Export and deliveries

The tool hands out data as files, CSV and JSON, and as deliveries to destinations outside the tool:

- **Raw data:** every answer with its question, provider, model, time, answer text and source references.
- **Processed data:** hits per answer and daily metric values by brand, provider and group.
- **The Overview's figures:** a button on the Overview downloads what it shows as CSV.
- **Destinations:** new answers and hits should be delivered automatically to destinations, addresses outside the tool where a receiver writes them to a store of its own. Several destinations can be connected at once. The data then exists both in the tool's own database and in those stores. A destination connected later can be given the whole history.
- **Complete extraction:** all collected data must be extractable, so that the measurement can be moved to someone else. Since an installation holds one organisation, a backup of its database is such an extraction.

## Printing

The first version produces no PDF file. Instead, every page prints well straight from the browser, which can also save it as a PDF. The Overview, printed, is the report.

- **Appearance:** A4 portrait, on white with colour only as an accent, with the tool's own header and footer on every page, and page numbers where the browser allows them. Navigation and buttons are not printed, nor the browser's own header and footer where the browser allows that. In Firefox and Safari, which do not, the user gets a tip on switching them off.
- **The report:** a Print button on the Overview first shows a preview of the pages. The printed Overview stands on its own: it holds the filters it was printed with, the cards, the charts, every table, the period's change records and a short guide to reading it.
- **Tables:** a table that runs over a page repeats its header and never leaves a lone row.

## Stages

Collection must be running by 31 December 2026, so that measurement can start on 1 January 2027, since answers cannot be collected after the fact. Everything else can be built afterwards, on top of the stored answers.

1. **Collection running:** the project is created with the whole stack and runs with Docker Compose, but without an interface. Questions, tracked brands and schedule are read from a file, which is kept outside the repository. The answers are stored word for word in PostgreSQL, and commands for backup and restore are there from the start.
2. **Measurement:** hits and metrics by brand, provider and group, with windows, year-on-year change, margin of error and tests.
3. **Interface,** in two passes:
   - **3a, reading:** sign-in with two roles, setting up and rescue with a command, users, the Overview with the answers behind each figure, the interface in British English and Swedish, and printing on every page. The measurement gets what the Overview needs: periods, the comparison with the previous period, the exposure rate, every brand's domains and the breakdown by question. Brand and country replace company and location, and an installation holds one organisation.
   - **3b, editing:** the settings edited in Settings, from empty, and saved as one draft through the same rules as the import; tracked brands, groupings and groups that keep their contents when renamed; questions archived rather than deleted, and corrected; providers added in Settings and tested before they are saved; API keys entered in the interface and stored encrypted; change records in the reader's language, with who made them; the Status view, with a run started by hand; the `settings` command, which writes the settings out as a settings file; and every competitor's curve at the same contrast as the own brand's.
4. **Export and deliveries:** download as CSV and JSON, the Overview's CSV button among them, and deliveries to destinations.
5. **Hardening:** error handling and documentation.
