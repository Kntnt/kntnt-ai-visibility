# Kntnt AI Visibility

Kntnt AI Visibility puts questions to AI services on a schedule and measures how often their answers mention a company and its competitors, and cite the company's own domains. These are the words the project uses for it, in code, documents and the interface.

## Language

### Asking

**Settings**:
Everything an administrator sets up: the providers with their keys, models, web search and locations, the questions and groupings, the tracked companies with their name variants and domains, the endings, the measurement start, the schedule, the destinations and the users.
_Avoid_: configuration, config, setup

**Provider**:
An AI service that the tool puts questions to through its API, such as Claude, Gemini or ChatGPT.
_Avoid_: engine, LLM, vendor, platform

**Model**:
The particular model of a provider that answers the questions.
_Avoid_: version, engine

**Location**:
The country that a provider's web search acts from, where the provider allows one to be set.
_Avoid_: region, market, locale

**Question**:
A plain-text question, asked word for word, whose answers the tool measures. A reworded question is a new question.
_Avoid_: prompt, query, keyword

**Grouping**:
A way of sorting the questions, such as area or place.
_Avoid_: dimension, category, tag type

**Group**:
One value of a grouping, such as one place. A question belongs to at most one group in each grouping.
_Avoid_: tag, segment, cluster

**Schedule**:
How many times a week each question is put to each provider, spread evenly over the week.
_Avoid_: frequency, cadence, plan

**Run**:
One occasion on which the tool puts questions to the providers, either by the schedule or started by hand.
_Avoid_: batch, job, crawl, scan

**Call**:
One question put to one provider at a run. A call gives an answer or fails.
_Avoid_: request, query, occasion

**Answer**:
The text and source references that a provider gives to a question in a call. An answer never changes once stored.
_Avoid_: reply, result, output, completion

**Source reference**:
A link that a provider gives with an answer as one of its sources.
_Avoid_: source, annotation, reference

**Web address**:
The address of a web page or site written in an answer's text, such as `https://example.com/page` or `example.com`, whether as a link's target or on its own. An email address is not one, nor is a domain name that is a name variant, with or without an ending, such as Example.com, written on its own.
_Avoid_: URL, link

### Tracking

**Tracked company**:
A company whose mentions the tool counts: the own company or a competitor.
_Avoid_: brand, entity, target

**Own company**:
The tracked company whose visibility the organisation measures. It alone has domains.
_Avoid_: client, customer, brand

**Competitor**:
A tracked company that is not the own company.
_Avoid_: rival

**Name variant**:
A form of a tracked company's name that counts as a mention, such as another spelling or the name written as two words.
_Avoid_: alias, synonym, keyword, search term

**Ending**:
Letters that the language adds to a name, such as the genitive s, after which a name variant still counts as a mention.
_Avoid_: suffix, inflection

**Domain**:
A web domain of the own company's, with the rule that decides which links to it count as citations.
_Avoid_: web address, URL

### Measuring

**Visibility**:
How often a company appears in the providers' answers, as the metrics measure it.
_Avoid_: ranking, position, presence

**Hit**:
A mention or a citation found in an answer.
_Avoid_: match, occurrence, finding

**Mention**:
A tracked company named in the text of an answer, in one of its name variants, with or without an ending, outside any web address or email address. A link's text counts, unless it is itself a web address.
_Avoid_: reference, appearance

**Citation**:
A web address or source reference in an answer that points to one of the own company's domains.
_Avoid_: backlink, reference

**Measurement start**:
The first day whose answers count in the metrics. Answers from before it are kept, but count in none.
_Avoid_: start date, cut-off

**Window**:
The days that a metric value is worked out over, ending with a given day: 28 by default.
_Avoid_: period, rolling period

**Metric**:
The share of the answers in a window that hold a hit: the mention rate or the citation rate.
_Avoid_: figure, score, KPI, index

**Mention rate**:
The share of the answers in a window that mention a given tracked company.
_Avoid_: share of voice, visibility score

**Citation rate**:
The share of the answers in a window that cite the own company's domains at least once.
_Avoid_: link rate, citation share

**Basis**:
The number of answers that a metric value rests on.
_Avoid_: sample size, n

**Margin of error**:
The range within which the true value of a metric value, or of a year-on-year change, lies at 95% confidence.
_Avoid_: uncertainty, error

**Year-on-year change**:
The difference, in percentage points, between a metric value and the value for the window that ended 365 days earlier.
_Avoid_: growth, trend, comparison, YoY

**Change record**:
A dated record of a change to the settings that can affect the metrics, such as a new model, question or name variant.
_Avoid_: change, audit entry, event

### Output

**Period**:
The days that a view, a report or an export covers, as the user chooses them.
_Avoid_: window, date range

**Report**:
The page that sums up the metrics for a period, made to be printed.
_Avoid_: dashboard, PDF

**Export**:
A download of raw or processed data as a file.
_Avoid_: dump, report

**Delivery**:
A batch of new answers and hits, with what they refer to, that the tool sends to a destination.
_Avoid_: push, sync, export, event

**Destination**:
An address outside the tool that the tool sends deliveries to, each with its own progress.
_Avoid_: target, sink, integration, endpoint

**Receiver**:
A program outside the tool that takes the deliveries at a destination and writes them to a store of its own, such as a data warehouse.
_Avoid_: add-on, plugin, consumer, connector, extension

### People

**Organisation**:
The body whose measurement the tool holds, and which owns its users, settings, questions, answers and all that is derived from them.
_Avoid_: account, customer, tenant, workspace, client

**User**:
A person who signs in to an organisation, as an administrator or an observer.
_Avoid_: member, account

**Administrator**:
A user who may change everything in the organisation.
_Avoid_: admin, owner, editor

**Observer**:
A user who sees all results but changes nothing, and sees neither settings, API keys nor secrets.
_Avoid_: viewer, guest, read-only user
