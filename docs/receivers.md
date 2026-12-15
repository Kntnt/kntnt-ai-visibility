# Writing a receiver

This guide is for whoever writes a receiver, a program that takes the tool's deliveries and writes them to a store of the organisation's own. [The README](../README.md) says what the tool is, and [the guide to using the tool](using.md#destinations) how a destination is connected.

## Destinations and receivers

The tool's own database, PostgreSQL, holds everything and is written to first. A destination is an address on the internet, outside the tool, that the tool sends deliveries to, as [Destinations](using.md#destinations) describes. A receiver is a program at that address that takes the deliveries and writes them to a store of its own, such as BigQuery or another data warehouse. The store complements the tool's database and never replaces it, since the tool reads the answers from its own.

The tool has one mechanism for destinations: deliveries of JSON, signed, and POSTed to the destination's address, that is, a webhook. The project supplies no receivers and is tied to no store. Anyone can write one, in any language, as a project of their own, as [`CONTRIBUTING.md`](../CONTRIBUTING.md#receivers) says.

What a receiver can count on:

- **A whole day at a time:** each delivery holds one day of the organisation, in its time zone, once the day is complete, so that the receiver can replace the day whole.
- **In order, with none skipped:** a destination gets every day from its first day, oldest first and one delivery at a time, and nothing after a delivery that fails until its receiver takes it.
- **Signed:** each delivery is signed with the destination's own secret, by the Standard Webhooks specification, so that the receiver can tell with a ready-made library that it comes from the tool.
- **At least once, with stable ids:** each delivery has an id, and each time it is tried again it has the same id and the same body, as it was first made, so that the receiver may discard a delivery whose id it has taken already; and each answer, tracked brand, domain, grouping, group and question has an id that never changes, so that a renamed one keeps its rows.
- **Independent:** zero, one or several destinations can be connected, each with its own progress and its own retries. A destination that is down holds up neither the collection nor the other destinations.
- **The whole history:** a new destination can start from the first day with an answer, and everything can be sent again from a day.
- **Versioned:** each delivery gives the format's version, since the receivers depend on it.

## A delivery

A delivery is a POST request to the destination's address, with a JSON body in UTF-8, written on one line, and these headers:

| Header | Holds |
| --- | --- |
| `webhook-id` | The delivery's id, a UUID, which stays the same, with the body, each time the delivery is tried again |
| `webhook-timestamp` | When it was sent, in seconds since 1 January 1970, in UTC |
| `webhook-signature` | The signature of the id, the timestamp and the body, made with the destination's secret, as `v1,` followed by the signature in base64 |
| `content-type` | `application/json` |
| `user-agent` | `Kntnt-AI-Visibility` |

Here is a day delivered to a destination at `https://receiver.example.com/deliveries` that gets the answers, with the body indented to be read. The organisation, Example Ltd, puts one question to Claude every day, and that morning added the name variant Example to its own brand:

```http
POST /deliveries HTTP/1.1
Host: receiver.example.com
content-type: application/json
user-agent: Kntnt-AI-Visibility
webhook-id: 55459bee-051f-4412-8ae0-53992efd67b7
webhook-timestamp: 1799109000
webhook-signature: v1,QLDkqcE+Ae1C4I2+s5yXPfHGF/byY7Y2ylKlgLcDNt4=

{
  "version": 1,
  "kind": "day",
  "organisation": {
    "slug": "example",
    "name": "Example Ltd",
    "timeZone": "Europe/London",
    "measurementStart": "2027-01-01"
  },
  "day": "2027-01-04",
  "settings": {
    "trackedBrands": [
      {
        "id": "37e6db9e-e142-4d75-92df-ac0d19b90c2a",
        "name": "Example Ltd",
        "own": true,
        "nameVariants": [
          "Example",
          "Example Ltd"
        ],
        "domains": [
          {
            "id": "cf16db32-bb6c-4dbd-8cc1-9e04f96e5f73",
            "name": "example.com",
            "pattern": "^https?://([a-z0-9-]+\\.)*example\\.com(:[0-9]+)?([/?#]|$)"
          }
        ]
      },
      {
        "id": "ba758488-0875-4991-892e-7cce4b75509a",
        "name": "Sample Group",
        "own": false,
        "nameVariants": [
          "Sample Group"
        ],
        "domains": [
          {
            "id": "dab75c60-12bc-41a7-897e-5a454bac203d",
            "name": "sample.example",
            "pattern": "^https?://([a-z0-9-]+\\.)*sample\\.example(:[0-9]+)?([/?#]|$)"
          }
        ]
      }
    ],
    "groupings": [
      {
        "id": "63919377-c73c-4404-876a-b0434c91fffe",
        "name": "Area",
        "groups": [
          {
            "id": "3695e5f9-1d35-4add-83a9-3b9efc7ec19f",
            "name": "Payroll"
          },
          {
            "id": "783a6b07-7ee6-450b-b427-f4785e13d899",
            "name": "Accounting"
          }
        ]
      }
    ],
    "questions": [
      {
        "id": "3dfbbd46-00df-4121-b90b-36a774d21b09",
        "text": "Which payroll provider is best for a small business in Leeds?",
        "status": "active",
        "groups": [
          "3695e5f9-1d35-4add-83a9-3b9efc7ec19f"
        ]
      }
    ]
  },
  "dailyCounts": [
    {
      "provider": "claude",
      "questionId": "3dfbbd46-00df-4121-b90b-36a774d21b09",
      "trackedBrandId": "37e6db9e-e142-4d75-92df-ac0d19b90c2a",
      "answers": 1,
      "mentions": 1,
      "citations": 1,
      "exposures": 1
    },
    {
      "provider": "claude",
      "questionId": "3dfbbd46-00df-4121-b90b-36a774d21b09",
      "trackedBrandId": "ba758488-0875-4991-892e-7cce4b75509a",
      "answers": 1,
      "mentions": 0,
      "citations": 1,
      "exposures": 1
    }
  ],
  "changeRecords": [
    {
      "recordedAt": "2027-01-04T09:12:00.000Z",
      "madeBy": {
        "by": "import"
      },
      "kind": "tracked-brand",
      "change": "name-variant-added",
      "item": {
        "trackedBrand": "Example Ltd"
      },
      "before": null,
      "after": "Example",
      "words": "Name variant added to Example Ltd: \"Example\"."
    }
  ],
  "answers": [
    {
      "id": "c5b3f70a-d59d-40ab-9b9f-300aa06d53d4",
      "callId": "c0fdc411-67a2-4a1c-b218-8cddf113d403",
      "questionId": "3dfbbd46-00df-4121-b90b-36a774d21b09",
      "trigger": "schedule",
      "provider": "claude",
      "modelAskedFor": "claude-model",
      "modelThatAnswered": "claude-model",
      "askedAs": "Which payroll provider is best for a small business in Leeds?",
      "text": "For a small business in Leeds, **Example** runs payroll well, as [its guide](https://example.com/payroll) shows, and Sample is cheaper.",
      "sourceReferences": [
        {
          "url": "https://example.com/payroll",
          "title": "Payroll for small businesses"
        },
        {
          "url": "https://redirect.provider.example/abc",
          "title": "sample.example",
          "redirect": {
            "finalUrl": "https://sample.example/prices",
            "followed": true
          }
        }
      ],
      "finishReason": "stop",
      "askedAt": "2027-01-04T06:00:00.000Z",
      "settings": {
        "effort": "medium",
        "webSearch": true,
        "country": "GB",
        "longestAnswer": 16000
      },
      "counts": true,
      "hits": [
        {
          "kind": "mention",
          "trackedBrandId": "37e6db9e-e142-4d75-92df-ac0d19b90c2a",
          "nameVariant": "Example"
        },
        {
          "kind": "citation",
          "trackedBrandId": "37e6db9e-e142-4d75-92df-ac0d19b90c2a",
          "domainId": "cf16db32-bb6c-4dbd-8cc1-9e04f96e5f73",
          "address": "https://example.com/payroll"
        },
        {
          "kind": "citation",
          "trackedBrandId": "ba758488-0875-4991-892e-7cce4b75509a",
          "domainId": "dab75c60-12bc-41a7-897e-5a454bac203d",
          "address": "https://sample.example/prices"
        }
      ]
    }
  ]
}
```

The body holds:

- `version`: the format's version, now 1.
- `kind`: why it is sent, `day`, `revision`, `again` or `test`, as the table below says.
- `organisation`: its `slug`, its `name`, its `timeZone` and its `measurementStart`, the first day whose answers count, as `YYYY-MM-DD`, or `null` where it has none.
- `day`: the day, as `YYYY-MM-DD`, in the organisation's time zone.
- `causes`: in a revision only, what caused it, as below.
- `settings`: the settings as they are when the delivery is sent, each item with its `id`:
  - `trackedBrands`: the own brand first, then the competitors in the order of the settings, each with its `name`, whether it is the `own` brand, its `nameVariants`, and its `domains`, each with its `name` and its `pattern`, the regular expression that decides which addresses are citations of it;
  - `groupings`: each with its `name` and its `groups`, each with its `name`;
  - `questions`: every question, whatever its `status`, `active`, `paused` or `archived`, with its `text` and the ids of its `groups`, at most one of each grouping.
- `dailyCounts`: the day's daily counts, the same as the daily counts file gives for the day. For each provider and question with answers counted, there is a row for each tracked brand, also one with no hit, with the number of `answers` counted, and how many of them hold `mentions`, `citations` and `exposures` of it. They count the answers as the Overview counts them, so a day before the measurement start has none.
- `changeRecords`: the change records made on the day, in the organisation's time zone, oldest first. Each gives when it was made, `recordedAt`, in UTC; who made it, `madeBy`, whose `by` is `user`, with the user's `id` and `name`, `import` or `provider`; its `kind` and `change`, the `item` it changed and its values `before` and `after`, which differ with the kind of change; and its `words` in English, as the commands print it. A change record from before release 0.4.0 gives a `description` in English in place of its `change`, `item`, `before` and `after`, and `null` for `madeBy`.
- `answers`: every answer of the day, counted or not, oldest first, unless the destination leaves them out, when the body has no `answers`. Each gives:
  - its `id`, its `callId`, its `questionId`, and how its run was started, `trigger`, `schedule` or `hand`;
  - its `provider`, the `modelAskedFor` and the `modelThatAnswered`;
  - the text its question was asked as, `askedAs`, its `text`, and its `sourceReferences`, each with its `url` and its `title`, or `null`, and for a provider's redirect, its `redirect`: whether it was `followed`, and where it was, the `finalUrl` it led to;
  - how it ended, `finishReason`: `stop`, `length`, `content-filter` or `other`;
  - when it was asked, `askedAt`, in UTC, and the `settings` it was asked with: the `effort`, `webSearch`, the `country`, or `null`, and the `longestAnswer` in tokens;
  - whether it `counts`, that is, whether its day is on or after the measurement start;
  - its `hits`, by the ids of the settings: a mention by its tracked brand and the name variant found, and a citation by its tracked brand, its domain and the address.

The providers' raw responses and the failed calls are never delivered. A day's delivery with its answers runs to some hundreds of kilobytes in a typical measurement, and grows with the questions, the providers and the times a week, so let the receiver take a body of several megabytes.

## The kinds of delivery

| `kind` | What it is |
| --- | --- |
| `day` | A day delivered for the first time, once it is complete. A day never delivered before is a `day` also when everything is sent again from a day before it |
| `revision` | A day already delivered, sent again since its daily counts, or the hits of its answers where the destination gets them, have changed, as after a new name variant. A destination that keeps what was delivered gets none |
| `again` | A day delivered before, sent again since someone sent everything again from a day |
| `test` | A test delivery, sent when someone asks for it in Destinations. It holds only `version`, `kind` and `organisation` |

A revision also says what caused it, in `causes`, right after `day`: `changeRecords`, the change records made since the day was last delivered, of the kinds that can change hits or daily counts, in the order they were made, and `rulesChanged`, whether the version of the rules for a hit has changed since. When the name variant Sample is added to the competitor Sample Group the next morning, the day above comes again, as a revision, with Sample Group's mentions at 1, its answer with a mention of Sample Group, and these causes:

```json
"causes": {
  "changeRecords": [
    {
      "recordedAt": "2027-01-05T10:00:00.000Z",
      "madeBy": {
        "by": "import"
      },
      "kind": "tracked-brand",
      "change": "name-variant-added",
      "item": {
        "trackedBrand": "Sample Group"
      },
      "before": null,
      "after": "Sample",
      "words": "Name variant added to Sample Group: \"Sample\"."
    }
  ],
  "rulesChanged": false
}
```

## Checking the signature

A receiver checks each delivery's signature with the destination's secret before it trusts it, with a library of [Standard Webhooks](https://www.standardwebhooks.com), which has them for many languages, such as JavaScript, Python, Go, Java, PHP, Ruby and Rust. The library checks the signature against the body as it came, byte for byte, so give it the body before it is parsed. It also refuses a timestamp more than five minutes from the receiver's own clock, so keep that clock right. Here is a receiver in JavaScript, on Node.js, with `standardwebhooks`, the package the tool signs with:

```js
import { createServer } from 'node:http';
import { Webhook } from 'standardwebhooks';

// The destination's secret, as Destinations shows it: whsec_…
const webhook = new Webhook(process.env.DESTINATION_SECRET);

createServer((request, response) => {
  const chunks = [];
  request.on('data', (chunk) => chunks.push(chunk));
  request.on('end', async () => {
    let delivery;
    try {
      // The body as it came, and the headers. Throws unless the signature
      // holds and the timestamp is within five minutes of this clock.
      delivery = webhook.verify(Buffer.concat(chunks), request.headers);
    } catch {
      response.writeHead(401).end();
      return;
    }
    try {
      // A test delivery holds no day.
      if (delivery.kind !== 'test') await replaceTheDay(delivery, request.headers['webhook-id']);
      response.writeHead(204).end();
    } catch {
      response.writeHead(500).end();
    }
  });
}).listen(8080);
```

`replaceTheDay` is the receiver's own, as the next section describes. A delivery whose signature doesn't hold, such as after a new secret was made that the receiver hasn't been given, is refused with an error status, so that the tool tries it again until the receiver has the new secret.

## Replacing a day

Each delivery of a day holds the whole day, as it is when the delivery is sent, so a receiver that replaces the day whole with each one stays right, whatever its kind:

1. **In one transaction,** remove what the store holds of the organisation's day, its daily counts, change records, answers and hits, and write those of the delivery. A revision or a day sent again then takes the place of what was delivered before.
2. **Keep the settings by their ids,** and take their names and the rest from each delivery, so that a tracked brand, grouping, group or question keeps its rows when it is renamed or corrected.
3. **Keep a log of the deliveries,** with each one's id, `kind`, `day` and any `causes`, so that the store can show why its data changed.
4. **Answer with a status of 2xx within 30 seconds, once the delivery is safe with the receiver.** A 2xx tells the tool that the day is taken, and it goes on to the next. Any other status, a redirect among them, or no answer within 30 seconds, and the tool sends the same delivery again, with the same id and the same body, after 1, 2, 4… minutes, never more than an hour apart, for as long as it fails, and sends nothing else meanwhile. The tool follows no redirect, and keeps only the status of the answer, never what the receiver answered.

The id tells a delivery tried again from a new one. A delivery tried again holds the same body as the first time, the day as it was when the delivery was first made, so a receiver that has taken the id already, as its log tells it, may discard it, and answer with a 2xx all the same. A change made meanwhile, such as a name variant added, comes as a revision once the delivery is taken, where the destination gets revisions. Every new delivery, whatever its kind, still replaces its day whole. A destination's days never come two at once, but those of two destinations at the same receiver may.

## Versions

Each delivery gives the format's version, now 1. It changes when a receiver would have to read a delivery otherwise, and the changelog says so. A receiver that gets a version it doesn't know can answer with an error status: the delivery is then tried again, with no day skipped, until the receiver has been brought up to date.

