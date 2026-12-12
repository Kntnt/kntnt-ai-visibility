# Kntnt AI Visibility – product requirements

Version 0.8 · 9 December 2026 · Thomas Barregren

This document says what the first version of Kntnt AI Visibility is to do, for whom and why. [The technical design](technical-design.md) says how it is built, and [the glossary](../GLOSSARY.md) defines the words both use. The document sets out goals and direction. Whoever builds the tool may choose how to work, and may depart from it where the project's actual state requires.

## Purpose and background

Kntnt AI Visibility regularly puts questions to AI assistants and measures how often a company and its website appear in the answers. The purpose is to give a company a recurring measure of its visibility in those answers. To start with, the AI assistants are Claude, Gemini and ChatGPT, which the tool reaches through their APIs and calls providers. Others can be added.

- **First use:** Kntnt measures for its customers, from 1 January 2027.
- **In time:** a paid SaaS service for many customers.
- **Form:** an open-source web app.
- **Name:** Kntnt AI Visibility.

## How the tool works

At every run the questions go to every provider that is switched on. The answers are stored unchanged, and everything that is shown, exported or printed is worked out from them.

## Goals

The first version should do its job and not much more. It should let a user:

- connect their own API keys for Claude, Gemini and ChatGPT
- set up questions that are asked on a schedule, and sort them into groups
- measure how often the own company is mentioned in the answers and how often its domains are cited
- measure how often competitors are mentioned in the same answers
- follow the metrics over time and compare them with the year before
- see the results in a modern interface that can be translated
- let the customer in as an observer, with the right to see but not to change
- export both raw and processed data, and have them delivered automatically to stores outside the tool
- print a simple report straight from the browser

Three quality goals carry as much weight as the features:

- **Appearance:** the interface should be modern and fresh.
- **Code:** well written, built on stable and reliable components.
- **Contributions:** as little home-made as possible, so that others can contribute easily.

## Out of scope

The first version leaves out the following:

- **Analytics and search engines:** the tool should not become a full-blown AI analytics tool or a SERP tool, that is, a tool that tracks positions in search engines.
- **The SaaS stage:** payment, self-registration and customer administration belong to it.
- **Receivers:** a receiver for a particular store, such as BigQuery, is a project of its own. This project supplies none, and the tool is tied to no particular store.
- **A PDF file:** no finished PDF file is produced. Printing from the browser takes its place. A PDF file, for example for automatic mailings, can be added later if printing is not enough.
- **Tone and position:** the tone of a mention and its position in the answer are not measured.
- **Retention:** answers are not cleared out of the tool's database after a set time. A retention period can be added later.

The large, flexible solution is not built now. The choices should still hold for it.

## A typical measurement

Kntnt runs the tool for a company that wants to know how often AI assistants mention it and its competitors when buyers ask them for help. The measurement follows the company for a year and compares each value with the year before. A typical measurement looks like this:

| Aspect | In a typical measurement |
| --- | --- |
| Questions | About 50 questions, phrased as the company's buyers would ask them and asked word for word. They are spread over the company's areas, target groups and places, and some start from a problem the buyer has. No question names the own company or a competitor |
| Groupings | Area and place. A question can name a town, ask about the whole country or name no place at all |
| Providers | ChatGPT, Claude and Gemini, each with a model close to the one most of its users meet in the provider's app, and a medium reasoning effort |
| Settings | Web search on where the provider's terms allow the answers to be stored and analysed, the company's country as the location where the provider allows it, and a new conversation for every question. The settings stay fixed during the year |
| Volume | Every question is asked twice a week of every provider. That gives 300 answers a week, spread over the days of the week, and about 1,200 in a 28-day window. The margin of error is then two to three percentage points, so a change of one or two points says little |
| Tracked companies | The own company and about a dozen competitors, each with its name variants, including common misspellings |
| Metric | The mention rate of the own company, with the mention rates of the competitors on the same answers beside it |
| Reporting | By group, such as area or place, but not by question |
| Storage | The answers are kept word for word for years, both in the tool and in a store outside it. The company owns its data and must be able to get it out |
| Report | The company's own reports are produced by other tools. They read the tool's data and combine it with other measurements, such as visibility in Google's search results |
| Operation | Kntnt runs the tool, holds the accounts with the providers and lets the company in as an observer |

A measurement can rest on mentions alone, but citations are part of the tool all the same. Getting the answers into a store such as BigQuery is the work of a receiver, a project of its own outside this one, which takes the tool's deliveries at a destination.

## Providers and API keys

The tool puts the questions to the providers through their APIs, with the user's own keys. A provider is an AI service, such as Claude from Anthropic, Gemini from Google or ChatGPT from OpenAI. The first version has these three, and others can be added.

- **Own keys:** the user enters one API key per provider. The cost of the calls falls on the user's own account with the provider.
- **Safe storage:** the keys are stored encrypted and are never shown in plain text once saved.
- **Model:** which model is used with each provider should be configurable, and it is stored with every answer.
- **Web search:** by default the calls should be made with the provider's own web search tool switched on. Without it the models seldom give links, and the citation rate is then almost empty. It can be switched off for each provider.
- **The providers' terms:** they differ, they change, and some limit what may be done with the answers. The tool does not judge them; the README warns that whoever runs the tool must check them.
- **Location:** where the provider allows it, a country can be given as the location for the web search.
- **Effort:** where a model has a setting for how much it reasons, it is set explicitly, never left to the provider's default, and stored with every answer.
- **New conversation:** every question is asked in a new conversation, with no earlier messages.
- **Fixed settings:** model and settings stay fixed for as long as the metrics are to be compared. If a provider stops offering the model, its successor takes over. Every change is saved with its date as a change record, so that it can be stated in reports.
- **Errors:** a call that fails is retried a limited number of times. Failed calls are logged and are not counted in the metrics.

The tool measures what the APIs answer. That is not identical to what a person sees in the ChatGPT, Claude and Gemini apps, and the interface and the report should say so.

## Questions, tracked companies and schedule

The user sets four things: which questions are asked, what counts as a hit, how often the questions are asked and from which day the answers count.

- **Questions:** free text, asked word for word. The user can create, pause and delete questions. A question that is reworded is treated as a new question, since the old answers were given to the old wording and cannot be worked out again. The questions should be phrased as buyers would ask them and should name no tracked company, since a name in the question steers the answer.
- **Groupings:** every question can be placed in one or more groupings, such as area and place, in at most one group in each. The metrics are reported by group.
- **Tracked companies:** the own company and any number of competitors. Every company has one or more name variants, such as different spellings, common misspellings and the name written as two words. The name variants should give no false hits: a company whose name is also an everyday word, or is used about a whole trade, is tracked by a longer form of the name only.
- **Endings:** letters that the language adds to a name, such as the Swedish genitive s in "Examples tjänster", after which a name variant still counts as a mention. They are a setting of the organisation and go with every tracked company alike. They are the genitive s unless the user gives others, or none. A form that no ending gives, such as an irregular one, is given as a name variant of its own.
- **Domains:** one or more domains of the own company's. For every domain there is a pattern, a regular expression, that decides which links count as citations. The tool proposes a pattern that covers the domain and all its subdomains, and the administrator can change it.
- **Schedule:** the user states how many times a week every question is asked of every provider. The calls are spread evenly over the days of the week. It should also be possible to start a run by hand.
- **Measurement start:** the user can give the organisation a measurement start, the first day whose answers count in the metrics, so that the answers collected while the settings were still being tried out count in none. The answers from before it are kept, so that the start can be moved. Without one, every answer counts.
- **Change records:** changes to the settings that can affect the metrics, such as questions, name variants, endings, domains, the measurement start, the schedule and the providers' models and web search, are saved with their dates, since they affect comparability over time.

The answers vary from one time to the next, so every metric rests on many answers. The number of questions and calls drives the cost with the providers directly, and the interface should show how many calls a setting gives per month.

## Measurement and metrics

The metrics are worked out from the stored answers, never the other way round. They can then be worked out again when the settings for hits or the rules for hits change.

The analysis looks for two kinds of hit in every answer:

- **Mention:** a tracked company, in one of its name variants, with or without one of the endings, appears in the text of the answer, outside any web address or email address.
- **Citation:** a web address or source reference in the answer matches the pattern for one of the own company's domains.

The rules for a hit:

- **Method:** hits are found by text matching, not by a language model. That makes the result repeatable and cheap.
- **Beside the collection:** the hits of an answer are found after it is stored, in a step of its own, so that an error in the analysis can never cost an answer.
- **Whole words:** a name variant counts only as a whole word, ignoring upper and lower case. Letters, combining marks and digits of any alphabet, å, ä and ö among them, make up words. Spaces, hyphens, apostrophes, colons, punctuation and Markdown's marks for emphasis and tables separate them. So "Example-appen", "**Example**", "Example:s", "Example's" and a name in a table cell count, but "Exampleappen" does not.
- **Endings:** a name variant also counts with one of the endings directly after it, as in "Examples tjänster", but only together with it as a whole word, so "Examplesjour" does not count. In a name variant of several words, the ending follows the last word.
- **Spaces and invisible characters:** a space in a name variant matches any run of whitespace, such as a line break or a no-break space. Invisible characters inside a word, such as a soft hyphen, are ignored, and the text and the name variants are compared in the same Unicode normal form.
- **Web addresses:** a web address is the target of a link, an address that begins with `http://`, `https://` or `www.`, or a domain name whose last part is a top-level domain in the public list of them, such as `example.com`. An abbreviation such as "t.ex." is not one, and nor is a name followed by a full stop and a word that is no top-level domain, or a domain name that is a name variant, as below. The list comes from an established, maintained package, not from one of the project's own.
- **What is not a mention:** a name inside a web address, a link's target or an email address. A link's text counts as text, unless it is itself a web address, so `[Example](https://example.com)` is a mention and `([example.com](https://example.com/page))` is not. The titles of source references are not searched.
- **A name that is a domain name:** a domain name written on its own in the text, with no `www.`, scheme or path, that is, as written, one of a tracked company's name variants, with or without one of the endings, is a mention of that company, whether the own company or a competitor. It is not a web address, and so no citation. So with Example.com as a name variant, "Example.com", "**Example.com**", `` `example.com` `` and "Example.com:s" are mentions, while `www.example.com`, `https://example.com` and `example.com/page` are web addresses. So it is in a link's text too, where the name is as visible as anywhere else: with Example.com as a name variant, `([example.com](https://example.com/page))`, as ChatGPT writes its sources, is a mention, and its target a citation, just as `[Example](https://example.com)` is.
- **Where citations are found:** in every source reference, by the address it led to where it was a provider's redirect that was followed; in every link's target; and in every web address in the text, with `https://` put before one that has no scheme. The patterns are tested ignoring upper and lower case. An email address is never a citation.
- **Once per answer:** an answer has one mention per tracked company and name variant, and one citation per domain and address, however often each occurs.
- **Overlapping names:** each tracked company is looked for on its own, so where one company's name lies inside another's, both are mentioned. The name variants should avoid that.

The metrics are shares of the answers in a window:

| Metric | Definition |
| --- | --- |
| Mention rate | The share of answers that mention the company. It is worked out for every tracked company, on the same answers |
| Citation rate | The share of answers with at least one citation of the own company's domains |

- **Two metrics:** mention rate and citation rate are reported separately. There is no combined value.
- **Window:** a value covers the days ending on a given day, 28 days by default. That gives one value per day, as a moving average. A window of 28 days holds four of each day of the week, so the rhythm of the week does not move the value.
- **The answers counted:** an answer belongs to the day of its run, in the organisation's time zone. Every answer counts, however it ended, and so do the answers of runs started by hand, of questions since paused or deleted and of providers since switched off. Failed calls never count, nor do the answers from before the measurement start. An answer whose hits have not yet been found by the current rules counts in no value, and the user is told how many such answers there are.
- **Year-on-year change:** a value is compared with the value for the window of the same length that ended 365 days earlier. The difference is given in percentage points, with its own margin of error at 95% confidence. Where either window has no answers, there is no change.
- **Breakdown:** by provider, by tracked company and by group, but not by question, since a single question gets too few answers for its value to be relied on. A breakdown by a grouping has a row for the answers to questions in no group of it, so that its rows add up to the total. A question counts in the groups it is in now.
- **Filters:** the values can be narrowed to some providers and some groups. Groups of the same grouping are taken together, and groups of different groupings narrow each other.
- **Basis and margin of error:** every value is shown with its basis, the number of answers it rests on, and with its margin of error at 95% confidence. The margin of error must hold even with few answers and with shares close to zero. There is no fixed limit for how few answers will do; the margin of error shows how certain the value is.
- **Changed settings:** when the tracked companies, the name variants, the endings, the domains or their patterns change, the hits of every stored answer are worked out again at once, and the user sees how many answers had a hit before and after. When a release changes the rules for a hit, the stored answers are analysed again by themselves. A reworded question cannot be worked out again backwards.

## Interface

The interface should feel modern and fresh, and it is where the user sees their data. This applies to the whole of it:

- **Administrator:** the role that can do everything: settings, keys, questions, tracked companies, schedule, destinations and users.
- **Observer:** the customer's role. An observer can see all results, filter them, read individual answers, download exports and print. An observer cannot change anything and sees neither settings, API keys nor the destinations' secrets.
- **Translation:** the interface should be translatable. The source language is British English, and the project supplies a Swedish translation, sv_SE.

Proposed views:

| View | Shows |
| --- | --- |
| Overview | The mention rate over time, compared with the year before, in total and by provider |
| Competitors | The share of answers that mention each of the tracked companies |
| Questions | All questions with their groups, and the metrics by group |
| Answers | Individual answers in plain text, with the hits marked and the source references as links that can be clicked |
| Report and export | A print-friendly report for a chosen period, and download of data |
| Settings | Providers and keys, tracked companies, domains, schedule, destinations and users. For administrators only |

The views with results can be filtered by period, provider, group and company.

## Export and deliveries

The tool hands out data as files, CSV and JSON, and as deliveries to destinations outside the tool:

- **Raw data:** every answer with its question, provider, model, time, answer text and source references.
- **Processed data:** hits per answer and daily metric values by company, provider and group.
- **Destinations:** new answers and hits should be delivered automatically to destinations, addresses outside the tool where a receiver writes them to a store of its own. Several destinations can be connected at once. The data then exists both in the tool's own database and in those stores. A destination connected later can be given the whole history.
- **Complete extraction:** all collected data must be extractable, so that the measurement can be moved to someone else.

## Report

The first version produces no PDF file. Instead, the report page should print well straight from the browser, which can also save it as a PDF.

- **Content:** the mention rate in total, by provider and by group, the development over time and the comparison with the competitors, for a chosen period.
- **Appearance:** a white background with colour only as an accent. Navigation and buttons are not printed.

## Stages

Collection must be running by 31 December 2026, so that measurement can start on 1 January 2027, since answers cannot be collected after the fact. Everything else can be built afterwards, on top of the stored answers.

1. **Collection running:** the project is created with the whole stack and runs with Docker Compose, but without an interface. Questions, tracked companies and schedule are read from a file, which is kept outside the repository. The answers are stored word for word in PostgreSQL, and commands for backup and restore are there from the start.
2. **Measurement:** hits and metrics by company, provider and group, with windows, year-on-year change, margin of error and tests.
3. **Interface:** sign-in with two roles, overview, competitors, questions, answers and settings. The interface is in British English and Swedish and has print-friendly pages.
4. **Export and deliveries:** download as CSV and JSON, and deliveries to destinations.
5. **Hardening:** error handling and documentation.
