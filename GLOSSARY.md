# Konzilo AI Visibility

Konzilo AI Visibility puts questions to AI services on a schedule and measures how often their answers mention a brand and its competitors, and cite their domains. These are the words the project uses for it, in code, documents and the interface, each with the word the Swedish translation uses.

## Language

### Asking

**Settings**:
Everything an administrator sets up: the providers with their keys, models, web search and countries, the questions and groupings, the tracked brands with their name variants and domains, the endings, the measurement start, the schedule and the users.
_Avoid_: configuration, config, setup
_Swedish_: inställningar

**Settings file**:
A file of an organisation's settings, apart from its API keys and users, that the import reads and the tool can write out.
_Avoid_: config file, configuration file
_Swedish_: inställningsfil

**Provider**:
An AI service that the tool puts questions to through its API, such as Claude, Gemini or ChatGPT.
_Avoid_: engine, LLM, vendor, platform
_Swedish_: leverantör

**API key**:
A provider's key to its API, which the tool asks it with: from `.env`, or entered in Settings and stored encrypted with the key secret. A key in `.env` wins.
_Avoid_: token, credential
_Swedish_: API-nyckel

**Key secret**:
The secret in `.env`, `AI_VISIBILITY_KEY_SECRET`, that encrypts the API keys entered in Settings, so that a copy of the database alone gives no key away.
_Avoid_: encryption key, master key
_Swedish_: nyckelhemlighet

**Model**:
The particular model of a provider that answers the questions.
_Avoid_: version, engine
_Swedish_: modell

**Country**:
The country that a provider's web search acts from, where the provider allows one to be set.
_Avoid_: location, region, market, locale
_Swedish_: land

**Question**:
A plain-text question, asked word for word, whose answers the tool measures. A reworded question is a new question, but a corrected one stays the same question.
_Avoid_: prompt, query, keyword
_Swedish_: fråga

**Correction**:
A change to a question's text that an administrator records as keeping it the same question, such as a spelling put right.
_Avoid_: edit, rewording, fix
_Swedish_: rättelse

**Archived question**:
A question that is no longer asked, but keeps its answers and can be brought back.
_Avoid_: deleted question, removed question
_Swedish_: arkiverad fråga

**Grouping**:
A way of sorting the questions, such as area or place.
_Avoid_: dimension, category, tag type
_Swedish_: gruppering

**Group**:
One value of a grouping, such as one place. A question belongs to at most one group in each grouping.
_Avoid_: tag, segment, cluster
_Swedish_: grupp

**Schedule**:
How many times a week each question is put to each provider, spread evenly over the week.
_Avoid_: frequency, cadence, plan
_Swedish_: schema

**Run**:
One occasion on which the tool puts questions to the providers, either by the schedule or started by hand.
_Avoid_: batch, job, crawl, scan
_Swedish_: körning

**Call**:
One question put to one provider at a run. A call gives an answer or fails.
_Avoid_: request, query, occasion
_Swedish_: anrop

**Answer**:
The text and source references that a provider gives to a question in a call. An answer never changes once stored.
_Avoid_: reply, result, output, completion
_Swedish_: svar

**Source reference**:
A link that a provider gives with an answer as one of its sources.
_Avoid_: source, annotation, reference
_Swedish_: källhänvisning

**Web address**:
The address of a web page or site written in an answer's text, such as `https://example.com/page` or `example.com`, whether as a link's target or on its own. An email address is not one, nor is a domain name that is a name variant, with or without an ending, such as Example.com, written on its own.
_Avoid_: URL, link
_Swedish_: webbadress

### Tracking

**Tracked brand**:
A name whose mentions and citations the tool counts, with its name variants and domains: the own brand or a competitor.
_Avoid_: tracked company, entity, target
_Swedish_: bevakat varumärke

**Own brand**:
The tracked brand whose visibility the organisation measures.
_Avoid_: own company, client, customer
_Swedish_: eget varumärke

**Competitor**:
A tracked brand that is not the own brand.
_Avoid_: rival
_Swedish_: konkurrent

**Name variant**:
A form of a tracked brand's name that counts as a mention, such as another spelling or the name written as two words.
_Avoid_: alias, synonym, keyword, search term
_Swedish_: namnvariant

**Ending**:
Letters that the language adds to a name, such as the genitive s, after which a name variant still counts as a mention.
_Avoid_: suffix, inflection
_Swedish_: ändelse

**Domain**:
A web domain of a tracked brand's, with the rule that decides which links to it count as citations.
_Avoid_: web address, URL
_Swedish_: domän

### Measuring

**Visibility**:
How often a brand appears in the providers' answers, as the metrics measure it.
_Avoid_: ranking, position, presence
_Swedish_: synlighet

**Hit**:
A mention or a citation found in an answer.
_Avoid_: match, occurrence, finding
_Swedish_: träff

**Mention**:
A tracked brand named in the text of an answer, in one of its name variants, with or without an ending, outside any web address or email address. A link's text counts, unless it is itself a web address.
_Avoid_: reference, appearance
_Swedish_: omnämnande

**Citation**:
A web address or source reference in an answer that points to one of a tracked brand's domains.
_Avoid_: backlink, reference, link
_Swedish_: hänvisning

**Exposure**:
A tracked brand's mention or citation in an answer, or both, counted once.
_Avoid_: presence, visibility, reach
_Swedish_: exponering

**Measurement start**:
The first day whose answers count in the metrics. Answers from before it are kept, but count in none.
_Avoid_: start date, cut-off
_Swedish_: mätstart

**Window**:
The days that a metric value is worked out over, ending with a given day: 28 by default.
_Avoid_: period, rolling period
_Swedish_: mätfönster

**Metric**:
The share of the answers in a window that hold a hit, each answer counted once: the exposure rate, the mention rate or the citation rate.
_Avoid_: figure, score, KPI, index
_Swedish_: mätetal

**Exposure rate**:
The share of the answers in a window that mention or cite a given tracked brand.
_Avoid_: visibility score, share of voice
_Swedish_: exponeringsgrad

**Mention rate**:
The share of the answers in a window that mention a given tracked brand.
_Avoid_: share of voice, visibility score
_Swedish_: omnämnandegrad

**Citation rate**:
The share of the answers in a window that cite a given tracked brand's domains at least once.
_Avoid_: link rate, citation share
_Swedish_: hänvisningsgrad

**Basis**:
The number of answers that a metric value rests on.
_Avoid_: sample size, n
_Swedish_: underlag

**Margin of error**:
The range within which the true value of a metric value, or of its change, lies at 95% confidence.
_Avoid_: uncertainty, error
_Swedish_: felmarginal

**Year-on-year change**:
The difference, in percentage points, between a metric value and the value for the window that ended 365 days earlier.
_Avoid_: growth, trend, comparison, YoY
_Swedish_: förändring mot året innan

**Period-on-period change**:
The difference, in percentage points, between a metric value and the value for the window of the same length that ended the day before it began.
_Avoid_: growth, trend, comparison, PoP
_Swedish_: förändring mot perioden innan

**Change record**:
A dated record of a change to the settings that can affect the metrics, such as a new model, question or name variant.
_Avoid_: change, audit entry, event
_Swedish_: ändringspost

### Output

**Period**:
The days that a view, a report or an export covers, as the user chooses them. Its metric values are worked out with the whole period as their window.
_Avoid_: window, date range
_Swedish_: period

**Report**:
The Overview as printed: it stands on its own, with the filters it was printed with, its figures and tables, the period's change records and a guide to reading it.
_Avoid_: dashboard, PDF, printout
_Swedish_: rapport

**Daily counts**:
For each day, provider, question and tracked brand, the number of answers counted and how many of them mention, cite or expose the brand. Unlike metric values, they add up over any period or group.
_Avoid_: daily values, daily metrics
_Swedish_: antal per dag

**Export**:
A file of a period's answers, figures or daily counts, under the Overview's filters, as CSV, Excel or JSON, that a user downloads.
_Avoid_: dump, report
_Swedish_: export

**Delivery**:
What the tool sends to a destination for a day once the day is complete: its daily counts, with the questions, groups, tracked brands and change records they refer to, and, unless the destination leaves them out, its answers with their hits.
_Avoid_: push, sync, export, event
_Swedish_: leverans

**Revision**:
A delivery of a day already delivered, sent again since its hits or daily counts have changed, such as after a new name variant. A destination gets revisions unless it keeps what was delivered.
_Avoid_: correction, update, redelivery
_Swedish_: revidering

**Destination**:
An address on the internet, outside the tool, that the tool sends deliveries to, from a first day of its own.
_Avoid_: target, sink, integration, endpoint
_Swedish_: destination

**Receiver**:
A program outside the tool that takes the deliveries at a destination and writes them to a store of its own, such as a data warehouse. The store itself is not the receiver.
_Avoid_: add-on, plugin, consumer, connector, extension
_Swedish_: mottagare

### People

**Installation**:
One running copy of the tool, with a database of its own, that holds one organisation.
_Avoid_: instance, deployment, site, tenant
_Swedish_: installation

**Organisation**:
The body whose measurement an installation holds, and which owns its users, settings, questions, answers and all that is derived from them. An installation holds one.
_Avoid_: account, customer, tenant, workspace, client
_Swedish_: organisation

**User**:
A person who signs in to an organisation, as an administrator, an integrator or an observer.
_Avoid_: member, account
_Swedish_: användare

**Administrator**:
A user who may change everything in the organisation.
_Avoid_: admin, owner, editor
_Swedish_: administratör

**Integrator**:
A user who sees all results, as an observer does, and also connects, changes and removes the destinations, but changes nothing else.
_Avoid_: exporter, technician, developer
_Swedish_: integratör

**Observer**:
A user who sees all results but changes nothing, and sees neither the settings, the API keys nor the destinations' secrets.
_Avoid_: viewer, guest, read-only user
_Swedish_: observatör

### Running

**Release**:
A numbered version of the tool, such as 0.7.0, published with its tag, its image and its notes in the changelog. An installation runs one release at a time.
_Avoid_: build, edition, update
_Swedish_: version

**Upgrade**:
Switching an installation to a newer release, on the server, by whoever runs it. Going back to the release before is a restore of the backup made before the upgrade.
_Avoid_: update, deploy
_Swedish_: uppgradering

**Error ID**:
The eight letters and digits, such as 7F3A9C2D, that the tool gives an unexpected error. The page shows it and the log carries it, so that a user can quote it to whoever runs the server.
_Avoid_: reference, error code
_Swedish_: fel-ID
