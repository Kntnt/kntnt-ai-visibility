# Running the tool

This guide is for whoever installs and runs Kntnt AI Visibility, on a server or on their own machine. [The README](../README.md) says what the tool is, and [the guide to using the tool](using.md) how to set up and follow a measurement once it runs.

## Requirements

- **Docker with Compose,** on the machine that runs the tool, locally or on a server. The tool asks its questions only while it runs, so for the schedule to hold it must run all the time.
- **Git,** to fetch the tool's files and to upgrade them.
- **An API key for each provider:** Anthropic for Claude, Google for Gemini and OpenAI for ChatGPT, each on an account with billing set up.
- **On a server, a domain name** that points to it, and the ports 80 and 443 open. Caddy, the web server, then gets a certificate for HTTPS by itself.
- **Somewhere to keep backups,** away from the machine that runs the tool.

## Installation

```bash
git clone --branch v<version> https://github.com/Kntnt/kntnt-ai-visibility.git
cd kntnt-ai-visibility
cp .env.example .env    # and fill it in, as described below
mkdir settings          # the folder of the settings files
docker compose up -d
```

`<version>` is the release to install, such as `0.1.0`. The [releases page](https://github.com/Kntnt/kntnt-ai-visibility/releases) lists them, newest first. Set the same version in `.env`, as `AI_VISIBILITY_VERSION`. Compose then fetches the tool's image of that release from GitHub's container registry, `ghcr.io/kntnt/kntnt-ai-visibility:<version>`, for amd64 or arm64 as the machine needs, so nothing is built. It starts the tool with PostgreSQL and Caddy, each service in a container of its own:

| Service | What it does |
| --- | --- |
| `migrate` | Applies the database migrations that the database has not had yet, and exits |
| `app` | The web app: the interface, and `/health` |
| `worker` | Starts the scheduled runs, makes the calls and delivers the days to the destinations. The commands run in its container |
| `postgres` | PostgreSQL, the database, which keeps its data in a volume of its own |
| `caddy` | Caddy, the web server, which serves the app at the address in `.env` with a certificate for HTTPS that it gets by itself |

- **The migrations run first.** `app` and `worker` start only once `migrate` has succeeded, so an upgrade needs no step of its own for the database, as [Upgrading](#upgrading) shows.
- **Only Caddy can be reached from outside.** No other container has ports on the host.
- **Pinned images.** The tool's image is that of the version in `.env`. It is built on an image of Node.js pinned by digest, with the packages pinned to exact versions, and the images of PostgreSQL and Caddy are pinned by digest too, so that every installation of a version runs the same thing.
- **Hardened containers.** Every container has a read-only file system with a temporary `/tmp`, drops every capability and cannot gain new privileges.
- **Logs.** The app and the worker log to standard output. `docker compose logs -f worker` shows the worker's, such as the calls that failed.

## The environment

`.env` holds what the containers need, and [`.env.example`](../.env.example) lists every variable with a comment. Keep `.env` to yourself: it holds the API keys, the key secret and the passwords. Git ignores it.

| Variable | Holds |
| --- | --- |
| `AI_VISIBILITY_VERSION` | The version of the tool to run, such as `0.1.0`: that of the release whose files you checked out |
| `AI_VISIBILITY_ADDRESS` | The address Caddy serves the tool at, such as `visibility.example.com`. With `localhost`, Caddy serves it on your own machine, with a certificate from a certificate authority of its own, which browsers warn about. With the HTTPS port, it makes the installation's public address, such as `https://visibility.example.com`, which the links that `link` prints lead to, and which the app checks that a form was sent from |
| `AI_VISIBILITY_HTTP_PORT`, `AI_VISIBILITY_HTTPS_PORT` | The ports on the host that Caddy takes, 80 and 443 when not set. Set others if those are taken, as they may be on your own machine, with `127.0.0.1:` before them to keep them to it |
| `AI_VISIBILITY_SETTINGS` | The folder of the settings files, `settings/` beside `compose.yaml` when not set |
| `POSTGRES_PASSWORD` | The database's password, in letters and digits only. It is set when the database is made, at the first start |
| `BETTER_AUTH_SECRET` | The secret that signs the sessions of the users signed in, at least 32 random characters. A new one signs everybody out |
| `AI_VISIBILITY_CLAUDE_API_KEY`, `AI_VISIBILITY_CHATGPT_API_KEY`, `AI_VISIBILITY_GEMINI_API_KEY` | The API key of each provider you switch on, unless it is entered in Settings. A key here wins over one entered there |
| `AI_VISIBILITY_KEY_SECRET` | The key secret, at least 32 random characters, such as from `openssl rand -base64 32`, which encrypts the API keys entered in Settings and the destinations' secrets, as [The key secret](#the-key-secret) describes |
| `AI_VISIBILITY_ALLOW_PRIVATE_DESTINATIONS` | `true`, `1` or `yes`, in any case, allows a destination with an `http://` address, or one in the server's own network, such as `localhost` or `192.168.1.20`, for testing against a receiver of your own or running one beside the tool. Leave it out otherwise, so that a destination can't reach the server's internal services |
| `AI_VISIBILITY_HEALTH_THRESHOLD` | The share of failed calls, in per cent, at which `/health` fails, 10 when not set |
| `DATABASE_URL`, `ORIGIN` | Only in development, outside Docker, as described under [Setting up](developing.md#setting-up) in the guide to developing the tool |

Compose reads `.env` when it starts the containers, so a change takes effect with the next `docker compose up -d`.

### The key secret

The key secret, `AI_VISIBILITY_KEY_SECRET`, encrypts the API keys entered in Settings and the destinations' secrets. It is optional: without it, keys can't be entered there, and those in `.env` work as before, but no destination can be added. A shorter one than 32 characters keeps the app and the worker from starting. Keep it apart from the backups, as [Backups](#backups) says.

A new key secret, or none, as after a restore elsewhere, makes the keys entered and the destinations' secrets unreadable. Settings then asks for the keys again, and until a key is entered again, its provider's calls fail with an error that says so, which Status shows. Destinations then asks for a new secret for each destination, and until it gets one, each delivery fails with an error that says so.

## The commands

The commands run in the worker's container. It sees the folder of settings files, read-only, as `/settings`, so a settings file `settings/acme.toml` is imported like this:

```bash
docker compose exec worker node src/worker/cli.ts import /settings/acme.toml
```

The other commands run the same way, as the sections below describe each. They work on the installation's organisation, and so name none:

```bash
docker compose exec worker node src/worker/cli.ts link            # print a set-up link, as The first administrator describes
docker compose exec worker node src/worker/cli.ts link <email>    # print a password link for a user, as Users describes
docker compose exec worker node src/worker/cli.ts run             # start a run by hand
docker compose exec worker node src/worker/cli.ts status          # show the latest runs, the failed calls and the month's use
docker compose exec worker node src/worker/cli.ts metrics         # print the metrics for the 28 days up to yesterday
docker compose exec worker node src/worker/cli.ts check           # make one short call to each provider switched on
docker compose exec worker node src/worker/cli.ts settings        # print the settings as a settings file
docker compose exec worker node src/worker/cli.ts export answers  # print the answers of the last 90 days as CSV
```

An installation holds one organisation, and whoever measures several runs one installation for each. The set-up creates the organisation, as [The first administrator](#the-first-administrator) describes, unless the first import has, and a settings file for another one is refused. Until then, the other commands say that there is no organisation yet. An installation from before 0.3.0 may hold several organisations until it is split, as [Splitting an installation](#splitting-an-installation) describes. The worker goes on collecting for all of them, and the import updates the one its file is for but creates none. The other commands refuse to run there, listing the organisations, unless `--organisation <slug>` names the one to work on, as in `status --organisation acme`.

A command that succeeds exits with 0. One that fails, such as an import of a file with errors, an option the command doesn't take or a `check` whose call failed, says why on standard error and exits with 1.

### `import`

```text
import <file>
```

The organisation's settings are built in Settings, as [Editing the settings](using.md#editing-the-settings) describes, or written in a settings file and imported: copy [`settings.example.toml`](../settings.example.toml) into `settings/` under a name of your own, change it as [The settings file](using.md#the-settings-file) describes, and import it. Saving a provider in Settings tests it with a short call; after an import, run `check`, to test the keys, the models and the web search before the first run. Check each provider's terms before you switch it on, as the warning under [Setting it up](using.md#setting-it-up) says.

`import <file>` does this:

1. It checks the whole file. A file with errors is refused with every error and where it is, such as `questions[3].groups` for the groups of the third question, and nothing is changed. A key of 0.2.0 is such an error, which names the key that replaced it: `[[tracked_companies]]` is now `[[tracked_brands]]`, and a provider's `location` is now `country`. So is an id that the installation doesn't know, which the error names.
2. It checks the file's slug. The first import creates the organisation, unless the set-up has, and a later one updates it. A file with another slug is refused, and nothing is changed, with an error that names the organisation the installation holds, such as "This installation holds Example Ltd (example). The file is for demo. An installation holds one organisation."
3. It prints what it is about to change, and then applies every change at once, in one transaction, with the same checks, change records and recalculation as a save in Settings.
4. It saves each change that can affect the metrics with its date, as a change record made by the import: questions added, paused, resumed, archived, brought back or moved between groups; groupings and groups, also renamed; tracked brands, also renamed or made the own brand, and their name variants; any brand's domains and patterns; the endings; the measurement start; the schedule and the time zone; and a provider's model, effort, web search, country, longest answer and being switched on or off. It stores the order the file gives, and a provider or a question left out of the file comes after those it gives. A file with no changes changes nothing, and one that only reorders the settings stores the new order and says so.
5. When the changes affect what counts as a hit, it works out the hits of every stored answer again in the same transaction, and prints how many answers held a mention and a citation of each tracked brand before and after, as [Keeping the metrics comparable](using.md#keeping-the-metrics-comparable) describes.
6. It prints how many calls a month the settings give: the active questions, times the providers switched on, times the times a week, times 52 weeks over 12 months, rounded, as Settings shows them.

The runs read the settings from the database alone, so a broken file, or one not yet imported, never stops the collection.

### `settings`

```text
settings [--organisation <slug>]
```

`settings` prints the organisation's settings as a settings file that `import` reads, to standard output, since the worker sees the folder of settings files read-only. Write it to a file on the host, with `-T`, so that Compose gives the command no terminal:

```bash
docker compose exec -T worker node src/worker/cli.ts settings > settings/acme.toml
```

The file gives every setting in the order of the settings, after a comment that says when it was written, and the tracked brands, groupings and groups their ids, as [The settings file](using.md#the-settings-file) describes. It leaves out the archived questions, which stay archived when it is imported, and never holds an API key. Imported as it is, it changes nothing. While the settings lack a schedule or an own brand, as they may while they are built in Settings, `settings` writes no file and says what they lack, such as "The settings have no schedule yet: save one in Settings first."

### `link`

```text
link [<email>]
```

`link` prints a set-up link while the tool has no administrator, as [The first administrator](#the-first-administrator) describes. Given a user's email, it prints a password link for them, as [Users](#users) describes.

### `run`

```text
run [--organisation <slug>]
```

`run`, like **Start a run** in Status, starts a run by hand: it puts every active question to every provider switched on, once, and its answers count like any others. Paused and archived questions, and providers switched off, are left out. A run by hand neither replaces nor stops the day's scheduled run.

### `status`

```text
status [--organisation <slug>]
```

`status` prints:

- the organisation's ten latest runs, newest first: when each started, in the organisation's time zone; whether it was started by hand or by the schedule; whether it is running or complete; and how many of its calls succeeded, failed or are still waiting;
- the calls that failed in those runs, each with its question, its provider, its number of attempts and its last error. A call waiting for a retry has not failed;
- how many of the organisation's answers await analysis, and while the analysis keeps failing, its latest error and when it came;
- the month's use per provider, the month being the organisation's: the calls of the month's runs, and the input tokens, output tokens and searches they used in all their attempts, also those that failed, as the providers charge for them.

Status shows the same in the interface, for the runs of the last 14 days, as [Status](using.md#status) describes.

### `metrics`

```text
metrics [--day YYYY-MM-DD] [--window <days>] [--compare year|previous|none] [--provider <name>]… [--group <name>]… [--organisation <slug>]
```

`metrics` prints the organisation's metrics for a period, worked out from the hits when it is asked, and stores nothing. Options choose the period and the comparison, and narrow the answers:

```bash
docker compose exec worker node src/worker/cli.ts metrics --day 2027-03-31 --window 28 --compare year --provider claude --provider gemini --group Leeds
```

- **The period** is the window that ends with the day that `--day` gives, as `YYYY-MM-DD`, by default yesterday in the organisation's time zone, so that a run still going never counts, and holds the number of days that `--window` gives, 28 by default.
- **The comparison:** `--compare year` compares every value with the value a year earlier, for the window of the same length that ended 365 days before the period ended. `--compare previous` compares it with the value for the previous period, the window of the same length that ended the day before the period began. `--compare none` compares it with nothing. Without `--compare`, the comparison is a year earlier if that window holds an answer counted with the same providers and groups, otherwise the previous period if that one does, and otherwise none, so that the first year still shows a change.
- **The providers:** `--provider`, given once or more, narrows every value to the answers of those providers.
- **The groups:** `--group`, given once or more, narrows every value to the answers to the questions in those groups, named by their names. Groups of the same grouping are taken together, so `--group Accounting --group Payroll` gives the answers in either; groups of different groupings narrow each other, so `--group Payroll --group Leeds` gives the answers in both.
- **The answers counted:** an answer belongs to the day of its run, in the organisation's time zone, even when it came after midnight, and to its question's groups as they are now, so a question moved to another group takes its old answers with it. Every answer counts, however it ended, cut off and refusals included, and so do the answers of runs started by hand, of questions since paused or archived, and of providers since switched off. A failed call gives no answer, so it counts in no value. An answer that awaits analysis counts in none until it has been analysed, and an answer from before the organisation's measurement start counts in none at all.
- **A value** is the share of all the answers in the period that hold the hit, pooled over the period's days as one window, whatever its length, with its 95% margin of error by Wilson's method. For the exposure rate, the hit is a mention or a citation of the brand, and an answer that holds both counts once. A period with answers on only some of its days gives a value with its basis, and an empty period gives none.
- **The change:** the difference between a value and the comparison's, with the same providers and groups, is the year-on-year or the period-on-period change, in percentage points, with its 95% margin of error by Newcombe's hybrid score method. Without a comparison, or where either window has no answers, there is no change.

It prints:

- the organisation, the day, the period's first and last days, the comparison with its first and last days, the basis, and the providers and groups asked for. Where `--compare` was left out, the comparison says that it is the default and, if it is not a year earlier, why;
- the own brand's exposure rate, mention rate and citation rate, in all and by provider, for each provider with answers in the period or in the comparison;
- the own brand's exposure rate, mention rate and citation rate by group, a section for each grouping with a row for each of its groups and one for the answers to questions in no group of it, so that the rows add up to the basis;
- the exposure rates, the mention rates and the citation rates of all the tracked brands, each from highest to lowest, with equal rates in the order of the settings and the own brand first;
- the change records whose day lies in the comparison, and then those whose day lies in the period, each with its date, kind and description, so that you see what may have moved the values;
- how many answers in the period await analysis, if any do;
- that the period begins before the measurement start, if it does.

A rate is a percentage with one decimal, followed by its margin of error as a range and by its basis; then by the comparison's rate with its basis; and last by the change in signed percentage points with its margin of error, such as `12.3% (10.6–14.3%) of 1,234 answers; a year earlier 10.1% of 1,180 answers; change +2.2 points (-0.3 to +4.8)`, or `…; in the previous period 10.1% of 1,180 answers; …`. Without a comparison, the rate, its margin of error and its basis stand alone. A dash stands where there is no value. A day that is no date, a window that is not a whole number of days and a comparison that is none of the three are refused with an error that says so, an unknown provider with one that lists the providers the tool can ask, and an unknown group with one that lists the organisation's groups.

### `check`

```text
check [--save <folder>] [--organisation <slug>]
```

`check` makes one short call to each provider switched on, with the organisation's settings for it and its key, looked up as a call looks it up, to test the key, the model and the web search before a measurement starts. Saving a provider in Settings makes the same call first, as [Editing the settings](using.md#editing-the-settings) describes. It asks for one of the day's news stories, so that a provider with web search searches, and prints for each provider the model that answered, whether it searched, its source references, with where each of the provider's redirects led, and the reason it ended, or why the call failed and whether a later attempt may succeed. It stores nothing, and fails if any call failed. Each call is paid for like any other.

`check --save <folder>` also writes each call's HTTP requests and responses to a file of its own, `<folder>/<provider>.json`, for recording test data. The requests are saved with no headers, the responses with only the headers that say nothing about the account, a redirect with no body, and the key is left out wherever it turns up.

### `export`

```text
export <answers|figures|daily-counts> [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--compare year|previous|none] [--provider <name>]… [--group <name>]… [--question <id>] [--format csv|xlsx|json] [--organisation <slug>]
```

`export` writes the files of the exports that [Export](using.md#export) describes to standard output, so that a script on the server can fetch them. Run it with `-T`, so that Compose gives it no terminal, and send what it writes to a file on the host:

```bash
docker compose exec -T worker node src/worker/cli.ts export daily-counts --from 2027-01-01 --to 2027-03-31 --group Leeds > daily-counts.csv
```

- **The file** comes first: `answers`, `figures` or `daily-counts`.
- **The period** is the Overview's default, the last 90 days up to yesterday, from the first day with answers where that is later. `--from` and `--to`, as `YYYY-MM-DD`, replace its first and last day with the days they give, as they are, also where there are no answers, so that a script gets the days it asks for. The period ends yesterday at the latest, as a download's does, so that no file holds a day still being collected.
- **The comparison:** `--compare year|previous|none`, the fallback by default, as `metrics` takes it.
- **The filters:** `--provider <name>` and `--group <name>`, each as often as needed, as `metrics` takes them, or `--question <id>`, with a question's id as the files give it, in their column `question id`, in place of the groups, as on the Overview.
- **The format:** `--format csv|xlsx|json`, CSV by default. Its headings are in English, in Excel too.

It writes the same file as a download for the same period, comparison and filters. It refuses to write Excel to a terminal, and says to send it to a file instead. It refuses a provider that the tool can't ask, a group or question that the organisation doesn't have, `--question` with `--group`, a `--to` of today or later, a period that ends before it begins and a table with more rows than an Excel sheet holds, each with a message that says why.

## The first administrator

Nobody can sign in until the tool has an administrator, and until then every page says how to make one. Whoever runs the server makes a set-up link with `link`:

```bash
docker compose exec worker node src/worker/cli.ts link
```

It prints a link to the installation's public address, such as `https://visibility.example.com/set-up#…`. Open it in a browser and give your name, your email and a password of at least 12 characters. If no import has made the organisation yet, give its name and its time zone too. The set-up makes you the first administrator, signs you in and shows you the Overview. An organisation made there has no other settings, and so no runs, until they are built in Settings, as [Editing the settings](using.md#editing-the-settings) describes, which the Overview's note leads to, or imported from a settings file. The slug that such a file needs is the organisation's name in lower case, with hyphens between the words, such as `example-ltd` for Example Ltd, and `status` and `settings` show it.

- **The link works once, for 24 hours,** and a new one replaces the one before. A link that has been used, has run out or has been replaced says so, and how to get a new one.
- **The token stays out of the logs.** It is the part of the link after `#`, which the browser never sends to a server, and the database keeps only its hash.
- **Once the tool has an administrator,** `link` makes no set-up link, since the tool is set up. Given a user's email, it makes a password link instead, as [Users](#users) describes.
- **An installation that holds several organisations** makes none either, and every page says that it must be split, until it is, as [Splitting an installation](#splitting-an-installation) describes.

Then sign in at the tool's address with your email and password. Nobody can sign themselves up. A page asked for without signing in leads to sign-in, and back to the page afterwards. The user menu, under your initials, shows who you are signed in as, with your role, changes your password and signs you out. Changing it takes your current password too, and signs you out everywhere else, but not where you changed it.

## Users

An administrator lets people in under **Settings**, a tab beside Overview that only administrators see. Its Users section lists every user with their role, as [Roles](using.md#roles) describes, and marks a user who has yet to choose a password as awaiting a password. Each change to the users takes effect at once, outside the draft that holds the changes to the other sections, so that a password link is never held back.

- **Adding a user** takes their name, their email and their role, observer by default. An email that a user has already, in any case, is refused.
- **The tool sends no email.** Adding a user gives a password link, which you copy and pass on yourself. It works once, for 7 days. The user opens it, chooses a password of at least 12 characters, and is signed in on the Overview.
- **New password link,** beside each user, gives a new link to a user who has lost theirs or forgotten their password. It voids the user's earlier links, and their old password stops working once they use it.
- **Choosing a password** signs the user out everywhere else, so that a password someone else knew stops working. A link that has been used, has run out or has been replaced says to ask an administrator for a new one.
- **A user's role** is changed in their row, and takes effect at once: at their next request, a demoted administrator no longer gets Settings.
- **Remove,** beside each user, asks first, then deletes their account and ends their sessions, so that their next request leads to sign-in. Nothing they did is undone. An administrator may remove themselves, and is then signed out.
- **The organisation keeps at least one administrator.** The last one can be neither removed nor made an integrator or an observer, until there is another.

If the only administrator has lost their password, whoever runs the server prints a password link for them with `link` and their email:

```bash
docker compose exec worker node src/worker/cli.ts link ada@example.com
```

It works once, for 24 hours, and voids the user's earlier links. An email that no user has is refused.

## Behind a shared web server

On a server where one web server serves several projects, leave the tool's own Caddy out and let the shared web server pass the requests on to the app. Write an override file of your own, `compose.override.yaml`, beside `compose.yaml`. Compose reads it by itself, and Git ignores it:

```yaml
services:
  # Left out: the shared web server serves the app instead.
  caddy:
    profiles: [own-web-server]
  # The app's port, on the server alone, for the shared web server.
  app:
    ports:
      - 127.0.0.1:3000:3000
```

A service with a profile that is not switched on does not start, so `docker compose up -d` then starts the tool without Caddy. Point the shared web server at `http://127.0.0.1:3000` for the address the tool is to have, and let it handle HTTPS. A shared web server in a container of its own can instead join the tool's network and reach the app at `http://app:3000`, with no port published.

## Backups

**Back up the database, and test a restore.** The answers cannot be collected again. If the database is lost, so is every answer the tool has gathered, and with them every year-on-year change.

`bin/backup` writes a dump of the whole database to standard output, in the custom format of PostgreSQL's `pg_dump`, and `bin/restore` restores one from standard input. They do their work in the database's container, so the host needs nothing but Docker, and they work on the installation they belong to, whatever folder they are run from. The backup needs no downtime: it is made while the tool runs.

```bash
bin/backup > ai-visibility.dump     # back up the database to a file
bin/restore < ai-visibility.dump    # replace the database with the one in the file
```

The restore stops `app` and `worker`, restores the dump into a new, empty database, puts it in place of the old one, and starts them again once the migrations have run. If the restore fails, it says so and exits with an error, and the old database is left as it was. While it runs, the disk needs room for both databases.

**Keep the key secret apart from the backups.** A dump holds the API keys entered in Settings and the destinations' secrets, encrypted with `AI_VISIBILITY_KEY_SECRET`, so a lost dump gives no key or secret away as long as the key secret is not kept with it. A dump restored where the key secret is another, or missing, holds keys and secrets that can't be read, as [The key secret](#the-key-secret) says.

The tool is tied to no store. How often to back up, and where to keep the dumps and for how long, is for whoever runs it to decide, but keep them away from the machine that runs the tool. Here is an example with [restic](https://restic.net), which runs on the host, outside the tool's containers. It keeps the dumps encrypted in a repository of their own, here on another server over SFTP:

```bash
export RESTIC_REPOSITORY=sftp:backup@backup.example.com:ai-visibility
export RESTIC_PASSWORD_FILE=~/.config/restic/ai-visibility-password
restic init    # once, to create the repository

# Back up: restic keeps no snapshot if bin/backup fails.
restic backup --stdin-filename ai-visibility.dump --stdin-from-command -- bin/backup

# Restore the latest backup.
restic dump latest ai-visibility.dump | bin/restore
```

Run the backup on a schedule, such as every night with cron. **Test a restore now and then,** on another machine with the tool installed as above, with `localhost` as its address and neither API keys nor the key secret in its `.env`, so that it asks no provider and delivers nothing: the keys entered in Settings and the destinations' secrets can't be read there, so its calls and its deliveries fail. `status` then shows whether the latest runs are there.

## Upgrading

Each release is on the [releases page](https://github.com/Kntnt/kntnt-ai-visibility/releases), and [`CHANGELOG.md`](../CHANGELOG.md) says what it changes, with notes on upgrading, under *Upgrading*, where a release needs a step of your own. To upgrade, back up the database, check out the new release's files, set its version in `.env`, and start the tool again:

```bash
bin/backup > before-upgrade.dump    # in case you need to go back
git fetch --tags
git checkout v<version>             # the files of the new release
# Set AI_VISIBILITY_VERSION to <version> in .env, then:
docker compose up -d
```

Compose fetches the new image and starts the tool from it, and `migrate` brings the database up to date before `app` and `worker` start. A release that changes the rules for a hit needs no step of its own either: the worker analyses the stored answers again by itself, as [Keeping the metrics comparable](using.md#keeping-the-metrics-comparable) says. Compare `.env` with the new `.env.example`, in case the release reads a variable that is new. Git ignores `.env`, the `settings/` folder and `compose.override.yaml`, so the checkout leaves them as they are.

To go back, check out the old release's files, set its version in `.env` again, and restore the backup made before the upgrade, since the migrations may have changed the database.

## Splitting an installation

An installation holds one organisation. One from before 0.3.0 may hold several, and then goes on collecting for all of them, but every page says that it must be split, nobody can sign in, `link` makes no link, and the other commands need `--organisation <slug>`. Splitting it gives each organisation an installation of its own, with all its answers and their history: each one starts from a copy of the database, from which it removes the other organisations.

Choose the organisation that stays in the installation, and do the split between two of the day's runs, when `status --organisation <slug>` shows that no run of any organisation is still running. First stop the collection and copy the database:

```bash
docker compose stop app worker    # nothing is collected until the split is done
bin/backup > split.dump
```

Then, for each of the other organisations:

1. **Install the tool again** for it, from the same release, as [Installation](#installation) describes, with an address and API keys of its own, but start only its database, with `docker compose up -d --wait postgres`. On the same server, put it in a folder whose name no other installation has, since Compose names the containers and volumes after the folder, and serve the installations [behind a shared web server](#behind-a-shared-web-server), since only one Caddy can take the ports 80 and 443.
2. **Restore the copy** into its database, which is still empty, from `split.dump` copied into its folder:

   ```bash
   docker compose exec -T postgres pg_restore --username postgres --dbname postgres --exit-on-error < split.dump
   ```

3. **Remove the other organisations,** with the SQL below, with the organisation's slug in place of `acme`.
4. **Start it** with `docker compose up -d`, and set it up with `link`, as [The first administrator](#the-first-administrator) describes.

Last, remove the other organisations from the installation as it is, with its own organisation's slug, and start it again with `docker compose up -d`. Each installation then collects for its own organisation alone. Keep `split.dump` until each of them has a backup of its own.

The SQL removes, in one transaction, every organisation but the one whose slug it is given, with their settings, runs, calls, answers, hits, change records and destinations. The database refuses to remove an answer, so the SQL lets it for the transaction alone. A slug that no organisation has changes nothing.

```bash
docker compose exec -T postgres psql --username postgres --quiet --set slug=acme <<'SQL'
\set ON_ERROR_STOP on
select id as keep from organisation where slug = :'slug' \gset
begin;
alter table answer disable trigger answer_refuse_delete;
create temporary table leaving on commit drop as
  select answer.id from answer join call on call.id = answer.call_id join run on run.id = call.run_id
  where run.organisation_id <> :'keep';
delete from hit where answer_id in (select id from leaving);
delete from analysis_record where answer_id in (select id from leaving);
delete from answer where id in (select id from leaving);
delete from call where run_id in (select id from run where organisation_id <> :'keep');
delete from run where organisation_id <> :'keep';
delete from question_group where question_id in (select id from question where organisation_id <> :'keep');
delete from question where organisation_id <> :'keep';
delete from grouping where organisation_id <> :'keep';
delete from tracked_brand where organisation_id <> :'keep';
delete from provider_setting where organisation_id <> :'keep';
delete from schedule where organisation_id <> :'keep';
delete from change_record where organisation_id <> :'keep';
delete from analysis_failure where organisation_id <> :'keep';
delete from noted_day where organisation_id <> :'keep';
delete from destination where organisation_id <> :'keep';
delete from organisation where id <> :'keep';
alter table answer enable trigger answer_refuse_delete;
commit;
SQL
```

## Health

`/health` tells a monitor outside the server whether the collection is running, so that it can raise an alarm when it is not. Anyone can reach it, so its answer names no organisation. The app's log, on standard output, says which one.

It answers 200, with `The collection is running.`, when the organisation passes two checks, and every organisation does in an installation that still holds several:

- **The day's run:** the scheduled run has been made for the latest day whose time of day has come. The worker looks for runs every minute, and gets ten minutes to make a run that has become due. Until the next day's run is due, the latest day is the day before, so a run due late in the evening that is missing still counts after midnight. A run that a save of the settings makes due at once, in Settings or by an import, for a new schedule or an earlier time of day, gets ten minutes from the save, and a day that ended before the save counts for nothing.
- **Failed calls:** under 10% of the calls in its latest scheduled run failed. A call waiting for a retry has not failed. `AI_VISIBILITY_HEALTH_THRESHOLD` in the environment sets another share, in per cent, such as `5`.

Otherwise it answers 503, with a line for each reason, such as `The day’s scheduled run is missing for 1 organisation.` It also answers 503 when the database cannot be reached, and when `AI_VISIBILITY_HEALTH_THRESHOLD` is not a number of per cent over 0 and at most 100.

`/health` ignores the destinations. A receiver that fails is the organisation's, so it sets off no alarm of whoever runs the tool: the tool warns its users instead, as [Destinations](using.md#destinations) describes.

