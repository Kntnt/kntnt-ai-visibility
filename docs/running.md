# Running the tool

This guide is for whoever installs and runs Konzilo AI Visibility, on a server or on their own machine. [The README](../README.md) says what the tool is, and [the guide to using the tool](using.md) how to set up and follow a measurement once it runs. [From an empty server to the first run](#from-an-empty-server-to-the-first-run) walks through an installation step by step, and [Troubleshooting](#troubleshooting) goes from what you see to what to do.

## Requirements

- **Docker Engine 25.0 or later, with Compose 2.20.2 or later,** on the machine that runs the tool, locally or on a server, as [The lowest versions](#the-lowest-versions) explains. `docker version` and `docker compose version` show yours. The tool asks its questions only while it runs, so for the schedule to hold it must run all the time.
- **A server big enough,** as [The server's size](#the-servers-size) says: 2 GB of memory and 20 GB of disk do for years of a typical measurement.
- **Git and Bash,** to fetch the tool's files and to upgrade them.
- **An API key for each provider:** Anthropic for Claude, Google for Gemini and OpenAI for ChatGPT, each on an account with billing set up.
- **On a server, a domain name** that points to it, and the ports 80 and 443 open. Caddy, the web server, then gets a certificate for HTTPS by itself.
- **Somewhere to keep backups,** away from the machine that runs the tool.

### The lowest versions

The lowest versions are those that run the Compose file of this release, `compose.yaml`, as it is. They were found by running it, with `docker compose up --wait`, the commands, `bin/backup` and `bin/restore`, on older releases of Docker Engine and Compose.

- **Compose 2.20.2** is the first release that reads the health checks' `start_interval`, which lets the services report healthy within seconds of starting rather than after half a minute. Compose 2.20.1 and earlier refuse the file, with a line such as `services.app.healthcheck Additional property start_interval is not allowed`. Every other feature that the file uses, such as `init`, the log options, a service that waits for another to complete successfully and `docker compose up --wait`, is older.
- **Docker Engine 25.0** is the first release that takes `start_interval`. Engine 24 ignores it, so that the tool starts more slowly, and some releases of Compose refuse to start the tool on it, with a line such as `can't set healthcheck.start_interval as feature require Docker Engine … or later`.

## The server's size

The tool needs little of a server, since its calls spend their time waiting for the providers. These figures were measured with the tool's own image, on a typical measurement, as the [product requirements](product-requirements.md#a-typical-measurement) describe it: about 50 questions, each asked twice a week of three providers, which gives 300 answers a week and 15,600 a year.

- **Memory: 2 GB.** Idle, the four services use about 250 MB together: the app about 65 MB, the worker about 95 MB, PostgreSQL from 55 to 200 MB, as its cache fills, and Caddy about 15 MB. An Excel download makes the app's memory grow while the file is made, by at most about 500 MB, which the Excel writer's limit sets, so two made at once take up to about 1 GB. 2 GB leaves room for that and for the system. With less, leave Excel to CSV and JSON, which take little memory however large.
- **Processors: one or two virtual CPUs.** A day's run of a typical measurement makes about 43 calls, and in the measurement, the metrics of a whole year, 15,600 answers, took about a second to work out, with one processor each for the worker and PostgreSQL.
- **Disk: 20 GB.** The images take about 1 GB: the tool's about 425 MB, PostgreSQL's about 445 MB and Caddy's about 90 MB, and an upgrade fetches the next release's image beside the one it replaces. Docker keeps at most 50 MB of log for each service, as [The log](#the-log) says. The database starts at about 60 MB and grows by the answers, as below. PostgreSQL's write-ahead log, which it keeps beside the database, can take up to about 1 GB more for a while after much has been written, such as after a restore, and a restore needs room for a second copy of the database while it runs.

### The database's growth

The database grows with every answer, and never shrinks, since an answer is kept for good. Most of an answer's size is the provider's raw responses, which the database keeps beside the text, and what makes them large is web search: Claude's raw responses hold what each of its searches found, about 20 KB a search, while ChatGPT's and Gemini's hold only their sources. So the growth depends mostly on how often Claude searches:

| | Per answer | A year of a typical measurement |
| --- | --- | --- |
| The database, each provider searching once an answer | About 15 KB | About 230 MB |
| The database, Claude searching fifteen times an answer | About 290 KB for each of Claude's answers | About 1.6 GB |
| A backup, each provider searching once an answer | About 5.6 KB | About 90 MB |
| A backup, Claude searching fifteen times an answer | About 200 KB for each of Claude's answers | About 1.1 GB |

The figures were measured from the recordings that the tool's tests play back, which are real responses of each provider: one answer of each provider that searched once, and one of Claude's that searched fifteen times. The worker stored them as it stores any answer, with the providers' raw responses, the calls, the hits and the analysis, for the questions, tracked brands and schedule of a typical measurement, over 52 weeks of runs. The figures are the growth of the database, read by PostgreSQL, and of the dump that `bin/backup` writes, divided by the answers stored. An answer with no search took about 4 KB.

`status`, or Status, shows how many searches the providers make, under the month's use, so the month's searches divided by its calls tells which row your measurement is nearer. `docker compose exec postgres psql --username postgres --command "select pg_size_pretty(pg_database_size('postgres'))"` shows the database's size now.

## The cost

The tool costs what the providers charge for its calls, besides the server. It gives no amounts, since prices change, but the calls and what they used, from which the provider's price list gives the amount.

- **The calls a month.** Settings shows how many calls a month the settings give, under the schedule, such as "About 1,300 calls a month: 50 questions, 3 providers, 2 times a week" for a typical measurement, and so do the review of a change and `import`. They are the active questions, times the providers switched on, times the times a week, times 52 weeks over 12 months. Each provider gets its share: the active questions, times the times a week, times 52 over 12.
- **What a call uses.** A provider charges a call by the tokens in, which are the question and, with web search, what the searches found; the tokens out, which are the answer and the model's reasoning; and with some providers, for each search. Status shows the month's use per provider, under **Use**, as the calls, the tokens in, the tokens out and the searches, of every attempt, also those that failed, since the providers charge for them too. `status` prints the same.
- **Turning it into money.** For each provider, multiply the month's tokens in and tokens out by the prices that its price list gives for the model asked for, a price per million tokens for each, and add its price for the searches, where it charges for them. To budget before a month has passed, divide each provider's tokens and searches by its calls, for what a call uses, and multiply by the provider's calls a month.
- **Web search costs most.** What a search finds is read as tokens in, so a call that searches uses far more of them. In the recordings that the tool's tests play back, an answer of Claude's that searched once used about 12,000 tokens in, and one that searched fifteen times almost a million.
- **Calls besides the schedule** are paid for like any other: a run by hand, `check`, and the short call that saving a provider in Settings makes.

A spend limit set with each provider keeps a mistake from costing much. When a provider stops at it, its calls fail with its error, as [Calls that fail](#calls-that-fail) says.

## From an empty server to the first run

This walk installs the tool on a server for Example Ltd, with the domain `visibility.example.com`, and makes its first run, with one provider and one question from `settings.example.toml`. Each step links to the section that says more.

1. **Prepare the server.** Install Docker Engine and Compose, of the [lowest versions](#the-lowest-versions) or later, and Git. Point `visibility.example.com` at the server in DNS, and open the ports 80 and 443 to the internet, so that Caddy can get a certificate.
2. **Fetch the release,** with `<version>` the release to install, such as `0.7.0`:

   ```bash
   git clone --branch v<version> https://github.com/konzilo/konzilo-ai-visibility.git
   cd konzilo-ai-visibility
   cp .env.example .env
   mkdir settings
   ```

3. **Fill in `.env`,** as [The environment](#the-environment) describes. Make a password for the database with `openssl rand -hex 32`, and two secrets with `openssl rand -base64 32`, one for the sessions and one for the key secret, which lets API keys be entered in Settings:

   ```bash
   AI_VISIBILITY_VERSION="<version>"
   AI_VISIBILITY_ADDRESS="visibility.example.com"
   POSTGRES_PASSWORD="<the password>"
   BETTER_AUTH_SECRET="<a secret>"
   AI_VISIBILITY_KEY_SECRET="<another secret>"
   ```

   An API key can go in `.env` too, such as `AI_VISIBILITY_CLAUDE_API_KEY`, in place of entering it in Settings in step 6.
4. **Start the tool,** and wait until it is up:

   ```bash
   docker compose up -d --wait
   ```

   The first start takes a minute or two: Compose fetches the images, the database is made and migrated, and the worker notes its first heartbeat. `docker compose ps` then shows `app`, `worker`, `postgres` and `caddy` as healthy, and `docker compose logs app worker` shows `info app: Konzilo AI Visibility <version> started` and the same for the worker. `https://visibility.example.com/health` answers `The collection is running.` If Compose refuses, or a service doesn't start, see [When the tool doesn't start](#when-the-tool-doesnt-start).
5. **Become the first administrator,** as [The first administrator](#the-first-administrator) describes:

   ```bash
   docker compose exec worker node src/worker/cli.ts link
   ```

   Open the link it prints, and give your name, your email, a password of at least 12 characters, Example Ltd as the organisation and Europe/London as its time zone. The set-up signs you in on the Overview, whose note says that the settings are not finished, and that they still lack the schedule, a provider switched on with an API key, the own brand and an active question.
6. **Finish the settings** in Settings, as [Editing the settings](using.md#editing-the-settings) describes, with what `settings.example.toml` gives:
   - under Providers, **Add provider** and choose Claude, with the model `claude-sonnet-5-5`, the effort `medium`, web search on and the country United Kingdom, and enter its API key, from Anthropic's console, on its card. Check the provider's terms first, as the warning under [Setting it up](using.md#setting-it-up) says;
   - under Tracked brands, **Add own brand**: Example Ltd, with the name variants Example Ltd, Example Limited and Exampel, and the domain `example.com`;
   - under Questions, add "Which accounting firm in Leeds is best for a small business?";
   - under Schedule, 2 times a week, at 06:00.

   The Schedule section then shows "About 9 calls a month: 1 question, 1 provider, 2 times a week". **Review and save** shows the change records that saving makes, and that it tests Claude with a short call. Saving makes the test call first, and if it fails, nothing is saved and the review shows the provider's error, as [Calls that fail](#calls-that-fail) explains.

   A settings file can take the place of this step: copy `settings.example.toml` into `settings/` as `example.toml`, change its slug to `example-ltd`, the slug that the set-up gave the organisation, and import it with `docker compose exec worker node src/worker/cli.ts import /settings/example.toml`, as [`import`](#import) describes. The file gives three questions and two providers, so it needs the API keys of both. Imported before step 5, with its own slug, it makes the organisation, and the set-up then asks for none.
7. **Test the providers** with [`check`](#check), which makes one short call to each provider switched on:

   ```bash
   docker compose exec worker node src/worker/cli.ts check
   ```

   It prints what each provider answered, such as:

   ```text
   Checking the providers switched on for Example Ltd (example-ltd):
   claude, asking claude-sonnet-5-5 "What is one of today's main news stories? Answer in one sentence."
     The model that answered: claude-sonnet-5-5
     Searched: yes, 1 time
     Source references:
       1. Example News <https://news.example.com/>
     Ended: stop (end_turn)
   ```

   It exits with 0 when every call succeeded, and otherwise prints the provider's error, such as `Failed, and retrying will not help: HTTP 401: invalid x-api-key`, and exits with 1.
8. **Start a run** with **Start a run** in Status, whose dialog says "1 question × 1 provider = 1 call". The run shows in Status, which updates itself while it runs, with its call done or failed, and `status` shows the same. The answer counts on the Overview from the next day, since the Overview's periods end yesterday, so that a day still being collected never counts. From then on, the worker starts a run at 06:00 London time every day, which asks the question on its two days a week.

Then make it last: point a monitor at `https://visibility.example.com/health`, as [Health](#health) describes, back the database up every night and test a restore, as [Backups](#backups) describes, and let the people in, as [Users](#users) describes.

## Installation

```bash
git clone --branch v<version> https://github.com/konzilo/konzilo-ai-visibility.git
cd konzilo-ai-visibility
cp .env.example .env    # and fill it in, as described below
mkdir settings          # the folder of the settings files
docker compose up -d
```

`<version>` is the release to install, such as `0.7.0`. The [releases page](https://github.com/konzilo/konzilo-ai-visibility/releases) lists them, newest first. Set the same version in `.env`, as `AI_VISIBILITY_VERSION`. Compose then fetches the tool's image of that release from GitHub's container registry, `ghcr.io/konzilo/konzilo-ai-visibility:<version>`, or `ghcr.io/kntnt/kntnt-ai-visibility:<version>` for 0.7.0 and earlier, as the release's `compose.yaml` names it, for amd64 or arm64 as the machine needs, so nothing is built. It starts the tool with PostgreSQL and Caddy, each service in a container of its own:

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
- **Hardened containers.** Every container has a read-only file system with a temporary `/tmp`, drops every capability and cannot gain new privileges. The app and the worker run under an init process, so that they stop at once when told to.
- **Security headers.** The app sends its own, so that they hold whatever web server stands in front of it: a Content Security Policy that lets no script run but the tool's own and no other site frame its pages, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, and, where the public address is HTTPS, `Strict-Transport-Security`, which has a browser that has opened the tool reach its address over HTTPS alone for a year. The theme's and the language's cookies go to the tool alone, and over HTTPS alone where it is served so. Every response carries the headers, the static files, such as the pages' scripts and the logo, among them.
- **Logs.** Docker keeps each service's log, which `docker compose logs` shows, such as `docker compose logs -f worker` for the worker's, with the calls that failed, as [The log](#the-log) describes.
- **The folder.** A new installation is cloned into `konzilo-ai-visibility`. Compose names the containers and the database's volume after the folder, so an installation keeps its folder's name: a renamed folder starts with an empty database. One installed before the tool was called Konzilo AI Visibility keeps its folder too, as [Upgrading by hand](#upgrading-by-hand) says.

## The environment

`.env` holds what the containers need, and [`.env.example`](../.env.example) lists every variable with a comment. Keep `.env` to yourself: it holds the API keys, the key secret and the passwords. Git ignores it.

| Variable | Holds |
| --- | --- |
| `AI_VISIBILITY_VERSION` | The version of the tool to run, such as `0.7.0`: that of the release whose files you checked out |
| `AI_VISIBILITY_ADDRESS` | The address Caddy serves the tool at, as the host name alone, with no `https://` and no path, such as `visibility.example.com`. With `localhost`, Caddy serves it on your own machine, with a certificate from a certificate authority of its own, which browsers warn about. With the HTTPS port, it makes the installation's public address, such as `https://visibility.example.com`, which the links that `link` prints lead to, and which the app checks that a form was sent from |
| `AI_VISIBILITY_HTTP_PORT`, `AI_VISIBILITY_HTTPS_PORT` | The ports on the host that Caddy takes, 80 and 443 when not set. Set others if those are taken, as they may be on your own machine, with `127.0.0.1:` before them to keep them to it |
| `AI_VISIBILITY_SETTINGS` | The folder of the settings files, `settings/` beside `compose.yaml` when not set |
| `POSTGRES_PASSWORD` | The database's password, in letters and digits only. It is set when the database is made, at the first start |
| `BETTER_AUTH_SECRET` | The secret that signs the sessions of the users signed in, at least 32 random characters. A new one signs everybody out |
| `AI_VISIBILITY_CLAUDE_API_KEY`, `AI_VISIBILITY_CHATGPT_API_KEY`, `AI_VISIBILITY_GEMINI_API_KEY` | The API key of each provider you switch on, unless it is entered in Settings. A key here wins over one entered there |
| `AI_VISIBILITY_KEY_SECRET` | The key secret, at least 32 random characters, such as from `openssl rand -base64 32`, which encrypts the API keys entered in Settings and the destinations' secrets, as [The key secret](#the-key-secret) describes |
| `AI_VISIBILITY_ALLOW_PRIVATE_DESTINATIONS` | `true`, `1` or `yes`, in any case, allows a destination with an `http://` address, or one in the server's own network, such as `localhost` or `192.168.1.20`, for testing against a receiver of your own or running one beside the tool. Leave it out otherwise, or set `false`, `0` or `no`, so that a destination can't reach the server's internal services. The tool refuses to start with any other value |
| `AI_VISIBILITY_CHECK_FOR_RELEASES` | `false`, `0` or `no`, in any case, stops the worker asking GitHub once a day for the latest release, and Status and `status` telling of a newer one, as [Newer releases](#newer-releases) describes. Leave it out, or set `true`, `1` or `yes`, to keep it on. The tool refuses to start with any other value |
| `AI_VISIBILITY_HEALTH_THRESHOLD` | The share of failed calls, in per cent, at which `/health` fails, 10 when not set |
| `DATABASE_URL`, `ORIGIN` | Only in development, outside Docker, as described under [Setting up](developing.md#setting-up) in the guide to developing the tool |

Compose reads `.env` when it starts the containers, so a change takes effect with the next `docker compose up -d`. The app, the worker and the commands check the variables as they start, and refuse to start with a mistake, such as an address with `https://`, a secret too short or a value that a variable doesn't take, naming each mistake in a line of its own, as [The app or the worker refuses to start](#the-app-or-the-worker-refuses-to-start) lists.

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
- the calls that failed in those runs, each with its question, its provider, its number of attempts and its last error;
- the calls still being tried in those runs, where there are any, under `The calls still being tried in these runs:`, each with its question, its provider, its number of attempts so far and its latest error. Such a call has not failed;
- how many of the organisation's answers await analysis, and while the analysis keeps failing, its latest error and when it came;
- the month's use per provider, the month being the organisation's: the calls of the month's runs, and the input tokens, output tokens and searches they used in all their attempts, also those that failed, as the providers charge for them;
- last, where a newer release is out, a line that says so, with the address of its changelog, such as `Release 0.9.0 is out: https://github.com/konzilo/konzilo-ai-visibility/blob/v0.9.0/CHANGELOG.md says what it changes.`, as [Newer releases](#newer-releases) describes. It comes after all the others, so that a script that reads them finds them where they were.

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

It writes the same file as a download for the same period, comparison and filters. It refuses to write Excel to a terminal, and says to send it to a file instead. It refuses a provider that the tool can't ask, a group or question that the organisation doesn't have, `--question` with `--group`, a `--to` of today or later, a period that ends before it begins and an Excel file too large for the server's memory, which a download refuses too, as [What fits in an Excel file](using.md#what-fits-in-an-excel-file) says, each with a message that says why.

## The first administrator

Nobody can sign in until the tool has an administrator, and until then every page says how to make one. Whoever runs the server makes a set-up link with `link`:

```bash
docker compose exec worker node src/worker/cli.ts link
```

It prints a link to the installation's public address, such as `https://visibility.example.com/set-up#…`. Open it in a browser and give your name, your email and a password of at least 12 characters. If no import has made the organisation yet, give its name and its time zone too. The set-up makes you the first administrator, signs you in and shows you the Overview. An organisation made there has no other settings, and so no runs, until they are built in Settings, as [Editing the settings](using.md#editing-the-settings) describes, which the Overview's note leads to, or imported from a settings file. The slug that such a file needs is the organisation's name in lower case, with hyphens between the words, such as `example-ltd` for Example Ltd, and `status` and `settings` show it.

- **The link works once, for 24 hours,** and a new one replaces the one before. A link that has been used, has run out or has been replaced says so, and how to get a new one. One that can't be opened for another reason, as when the app can't reach the database, says "The link could not be opened", with **Try again** and the error ID of an unexpected error, as [A page says something went wrong](#a-page-says-something-went-wrong) describes, rather than that the link no longer works, so that nobody asks for a new link they don't need.
- **The token stays out of the logs.** It is the part of the link after `#`, which the browser never sends to a server, and the database keeps only its hash.
- **Once the tool has an administrator,** `link` makes no set-up link, since the tool is set up. Given a user's email, it makes a password link instead, as [Users](#users) describes.
- **An installation that holds several organisations** makes none either, and every page says that it must be split, until it is, as [Splitting an installation](#splitting-an-installation) describes.

Then sign in at the tool's address with your email and password. Nobody can sign themselves up. A page asked for without signing in leads to sign-in, and back to the page afterwards, and a page whose sign-in ends while it is open lets the user sign in again where they are, as [Signing in](using.md#signing-in) in the guide to using the tool describes. The user menu, under your initials, shows who you are signed in as, with your role, opens the guide to using the tool with **Help**, changes your password and signs you out. Changing it takes your current password too, and signs you out everywhere else, but not where you changed it.

## Users

An administrator lets people in under **Settings**, a tab beside Overview that only administrators see. Its Users section lists every user with their role, as [Roles](using.md#roles) describes, and marks a user who has yet to choose a password as awaiting a password. Each change to the users takes effect at once, outside the draft that holds the changes to the other sections, so that a password link is never held back. Each says whether it worked, and one that fails keeps that draft, as [When something fails](using.md#when-something-fails) describes.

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

The tool's own [security headers](#installation) need nothing of the shared web server, which should pass them on as they are and add no Content Security Policy of its own, since a browser applies every policy it gets. Two things that Caddy does by itself are then the shared web server's to do, or to be given:

- **The client's address in `X-Forwarded-For`.** The shared web server must set the header `X-Forwarded-For` to the address that the request came from, alone, replacing any that the client sent. Sign-in counts the attempts from each address by it, and allows three from one address in ten seconds. Without it, or with more than one address in it, as when the web server adds the client's address to one that the client sent, sign-in can't tell the users apart: every sign-in counts against one limit, so that a few at once refuse everybody with "Too many attempts to sign in from here", and the app's log says so once, in a line of Better Auth's, the library that signs users in: `WARN [Better Auth]: Rate limiting could not determine a client IP …`. Passed on as the client sent it, it would let anyone escape the limit by sending another address each time. In nginx, it is `proxy_set_header X-Forwarded-For $remote_addr;`, not `$proxy_add_x_forwarded_for`, which keeps what the client sent.
- **The public address.** `AI_VISIBILITY_ADDRESS` must still be set in `.env` to the host name that the shared web server serves the tool at, such as `visibility.example.com`, and `AI_VISIBILITY_HTTPS_PORT` to its port where that is not 443. The app makes the installation's public address of them, such as `https://visibility.example.com`, for the links that `link` prints and the check that a form was sent from the tool's own pages. With another address, every form is refused, with `Cross-site POST form submissions are forbidden`.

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

## Newer releases

The worker asks GitHub once a day for the tool's latest release, and where it is newer than the one that runs, Status tells the administrators, beside the release that runs: "Release 0.9.0 is out. Ask whoever runs the server to upgrade the tool.", with a link to `CHANGELOG.md` at the new release's tag, which holds the notes of every release between. `status` says the same on its last line, with the changelog's address. The tool never upgrades itself: you upgrade it on the server, as [Upgrading](#upgrading) describes.

- **What it sends.** It asks `https://api.github.com/repos/konzilo/konzilo-ai-visibility/releases/latest`, which leaves out drafts and pre-releases, at most once in 24 hours, also when the worker starts again, with no token, and with a `User-Agent` that names the tool but not the release that runs. It waits 10 seconds for an answer. The browser never asks GitHub, so it learns nothing of the users.
- **What the log says.** The worker logs `info releases: Release 0.9.0 is out; this installation runs 0.8.0.` the first time it learns of a given newer release, and nothing when it learns of the same one again. Where it can't reach GitHub, gets no answer in time, or can't read the answer, it logs one line with the reason, such as `info releases: The latest release could not be learnt from GitHub: HTTP 503`, and Status and `status` go on showing what the last answer said. It asks again a day later.
- **Switching it off.** Set `AI_VISIBILITY_CHECK_FOR_RELEASES="false"` in `.env`, and start the tool again with `docker compose up -d`. The worker then never asks GitHub, and neither Status nor `status` tells of a newer release, not even one learnt before. Watch the [releases page](https://github.com/konzilo/konzilo-ai-visibility/releases) yourself instead.
- **Nowhere else.** Observers and integrators never see it, and neither `/health` nor the printed report names it.

## Upgrading

Each release is on the [releases page](https://github.com/konzilo/konzilo-ai-visibility/releases), and [`CHANGELOG.md`](../CHANGELOG.md) says what it changes, with notes on upgrading, under *Upgrading*. Their first line says whether the release asks for steps of your own: `No step of your own is needed.` or `This release asks for steps of your own, below.` **Read the notes of every release between yours and the new one,** not only the new one's, since a step that a skipped release asks for is still needed. A release may also start to refuse a value in `.env` that an earlier one took, which its notes say, as [When the tool doesn't start](#when-the-tool-doesnt-start) describes.

Upgrade with `bin/upgrade`, in the installation's folder, giving the version to upgrade to:

```bash
bin/upgrade 0.9.0
```

It does this, in order, and stops with nothing changed where any step before the switch fails:

1. **The new release's checks apply.** It fetches the tags and runs the new release's own `bin/upgrade`, so that a check that a release adds applies already when upgrading to it.
2. **It refuses to start** where the version is not higher than the one that `AI_VISIBILITY_VERSION` in `.env` names, since going back is a restore, as below; where `.env` and the release checked out differ, as after an upgrade by hand left halfway; or where it has no terminal to ask, and neither `--roll-back` nor `--no-roll-back` says whether to go back.
3. **It checks,** and gives a line for each problem, all at once: that the checkout has no changes of its own to tracked files; that the release's tag is there, and its image here or on GitHub's container registry, where a release's image is published some minutes after its tag; and that `.env` passes the new release's check of the environment, for the app and for the worker, as they would check it when they start, with your `compose.override.yaml` where you have one, which [The app or the worker refuses to start](#the-app-or-the-worker-refuses-to-start) lists, Compose's own refusal of a missing variable among them. It lists the releases between whose notes ask for steps of your own, with the address of the changelog, and asks whether you have taken them. It also lists the variables of the new `.env.example` that `.env` lacks, and goes on.
4. **It backs the database up** with `bin/backup`, to `backups/` in the installation's folder, such as `backups/before-0.9.0-2026-12-16-1030.dump`, readable by its owner alone, since it holds the users, the answers and the API keys entered in Settings, encrypted. Git ignores the folder.
5. **It switches:** it checks the new release out, sets `AI_VISIBILITY_VERSION` in `.env` to its version, leaving the rest of `.env` as it was, starts it with `docker compose up -d --wait`, and checks that the version on `status`'s first line is the new one. It reads only the version there, not the name before it, so that a release under another name doesn't make a switch that succeeded look as if it failed.
6. **Where the switch fails,** because a migration fails, the app or the worker isn't healthy, or `status` gives another version on its first line, it prints the `warn` and `error` lines that the new release's `migrate`, app and worker logged, and asks `Go back to <old version>? [Y/n]`. Going back checks the old release out, sets its version in `.env` and restores the backup, which starts it. Otherwise, or where going back fails, it prints the steps to go back by hand, with the backup's name.

After an upgrade or a going back that succeeded, `backups/` holds the latest backup alone: the database as it was before the latest upgrade. Where it stops halfway, it deletes none. Keep your own backups as well, as [Backups](#backups) describes.

| Option | What it does |
| --- | --- |
| `--roll-back` | Where the switch fails, goes back without asking |
| `--no-roll-back` | Where the switch fails, doesn't go back, and doesn't ask |
| `--steps-taken` | Says, without asking, that you have taken the steps that the releases between ask for |

Without a terminal, as in a script, give `--roll-back` or `--no-roll-back`, and `--steps-taken` once you have taken the steps, where a release between asks for any. It says how it went, and exits with a code for each outcome, so that a script that runs it, such as over SSH, can tell whether anything changed:

| Exit code | What it means |
| --- | --- |
| `0` | Done: the new release runs |
| `2` | Wrong use, such as an unknown option. Nothing is changed |
| `3` | Stopped before anything changed, as where it refused to start or a check failed |
| `4` | The switch failed, and it went back: the release that ran runs, with the data as before the upgrade |
| `5` | Stopped halfway: the switch failed and it didn't go back, or going back failed. Go back by hand, as it says |

An unexpected failure, as when it is stopped, exits with `3` before the switch begins, and with `5` after.

- **`/health` may answer 503 for about a minute** after the worker starts, with "The worker has done nothing for 5 minutes.", until the worker notes its first heartbeat, as it does within its first minute and a half. `docker compose up -d --wait` waits for that.
- **To go back after an upgrade that succeeded,** restore the backup in `backups/`, or one of your own made before the upgrade, with the old release checked out, as [Upgrading by hand](#upgrading-by-hand) shows. `bin/upgrade` upgrades only.

### Upgrading by hand

The upgrade to the release that brings `bin/upgrade`, the first after 0.7.0, is made by hand, since the release you run has none, and so can any other. Back up the database, check out the new release's files, set its version in `.env`, and start the tool again:

```bash
bin/backup > before-upgrade.dump    # in case you need to go back
git remote set-url origin https://github.com/konzilo/konzilo-ai-visibility.git    # from 0.7.0 or earlier
git fetch --tags
git checkout v<version>             # the files of the new release
# Set AI_VISIBILITY_VERSION to <version> in .env, then:
docker compose up -d --wait
```

Compose fetches the new image and starts the tool from it, and `migrate` brings the database up to date before `app` and `worker` start. A release that changes the rules for a hit needs no step of its own either: the worker analyses the stored answers again by itself, as [Keeping the metrics comparable](using.md#keeping-the-metrics-comparable) says. Compare `.env` with the new `.env.example`, in case the release reads a variable that is new. Git ignores `.env`, the `settings/` folder and `compose.override.yaml`, so the checkout leaves them as they are.

- **Check that the new release runs.** The app and the worker name their release on their start lines, which `docker compose logs app worker` shows, such as `info worker: Konzilo AI Visibility <version> started`. Status shows it to administrators, and `status` prints it first.

**From 0.7.0 or earlier,** the upgrade asks for four steps of your own, since the tool is called Konzilo AI Visibility from the release after 0.7.0, and its repository has moved to `konzilo/konzilo-ai-visibility`:

- **Point the checkout at the new address,** with `git remote set-url origin https://github.com/konzilo/konzilo-ai-visibility.git`, as above. The old address keeps working, since GitHub leads it to the new one.
- **Keep the installation's folder under its current name.** Compose names the database's volume after the folder, so a renamed folder starts with an empty database.
- **Change a script or a log collector that looks for the product's name** on `status`'s first line or the start lines of the app and the worker, so that it looks for `Konzilo AI Visibility` in place of `Kntnt AI Visibility`, as in `info worker: Konzilo AI Visibility <version> started`.
- **Change a receiver that filters on the user agent** to accept `Konzilo-AI-Visibility`, which the deliveries send in place of `Kntnt-AI-Visibility`, as [A delivery](receivers.md#a-delivery) says.

Going back to 0.7.0 or earlier, as below, works as before: its `compose.yaml` names its image under the old name, `ghcr.io/kntnt/kntnt-ai-visibility`, which stays.

**When a migration fails,** `docker compose up` ends with `service "migrate" didn't complete successfully: exit 1`, and neither `app` nor `worker` starts, so the tool's address answers with an error. `migrate` applies a release's migrations in one transaction, so a migration that fails leaves the database as it was. Go back to the release you came from, as below, and report the failure in the project's issues, with the lines that `docker compose logs migrate` shows. [A migration fails](#a-migration-fails) says more.

**To go back,** check out the old release's files, set its version in `.env` again, and restore the backup made before the upgrade, since the migrations may have changed the database. `bin/restore` starts the old release once the backup is restored:

```bash
git checkout v<old version>         # the files of the release you came from
# Set AI_VISIBILITY_VERSION to <old version> in .env, then:
bin/restore < before-upgrade.dump
```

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

`/health` tells a monitor outside the server whether the collection is running, so that it can raise an alarm when it is not. Anyone can reach it, so its answer names neither an organisation nor the release. The app's log says which organisation, as [The log](#the-log) describes.

It answers 200, with `The collection is running.`, when the worker is alive and the organisation passes three checks, and every organisation does in an installation that still holds several:

- **The worker:** the worker has noted its heartbeat within the last five minutes. Its planner notes it every minute, before it plans anything, so a worker that has stopped or hung stops noting it. An installation with no schedule yet may do without the worker, but once it has one, a heartbeat that was never noted counts too.
- **The day's run:** the scheduled run has been made for the latest day whose time of day has come. The worker looks for runs every minute, and gets ten minutes to make a run that has become due. Until the next day's run is due, the latest day is the day before, so a run due late in the evening that is missing still counts after midnight. A run that a save of the settings makes due at once, in Settings or by an import, for a new schedule or an earlier time of day, gets ten minutes from the save, and a day that ended before the save counts for nothing.
- **Failed calls:** under 10% of the calls in its latest scheduled run failed. A call that is still being tried two hours after its run started counts as failed, though it may be tried until midnight, so that a provider's outage sets off the alarm while it lasts; one that waits for its first attempt doesn't. `AI_VISIBILITY_HEALTH_THRESHOLD` in the environment sets another share, in per cent, such as `5`.
- **The analysis:** the analysis of its answers has not been failing for an hour or more, which would leave the new answers uncounted and the deliveries standing still.

Otherwise it answers 503, with a line for each reason, which the app's log gives again in more detail, such as which organisation, or the threshold's value:

| `/health` answers | Since |
| --- | --- |
| `The worker has done nothing for 5 minutes.` | The worker's heartbeat is more than five minutes old, or missing |
| `The day’s scheduled run is missing for 1 organisation.` | The day's run has not been made ten minutes after it became due |
| `10% or more of the calls failed in the latest scheduled run of 1 organisation.` | The share of failed calls has reached the threshold, here 10% |
| `The analysis has failed for an hour.` | The analysis has failed for an hour or more |
| `The database cannot be reached.` | The app can't read the database |
| `AI_VISIBILITY_HEALTH_THRESHOLD must be a number of per cent over 0 and at most 100, such as 10.` | The threshold in `.env` is no share, which would silence the alarm |

[`/health` answers 503](#health-answers-503) says what to do about each.

`/health` ignores the destinations. A receiver that fails is the organisation's, so it sets off no alarm of whoever runs the tool: the tool warns its users instead, as [Destinations](using.md#destinations) describes.

**The worker's health in Compose.** Compose checks the worker by the same heartbeat, every half minute, so that `docker compose ps` shows the worker as `unhealthy` when its heartbeat is more than five minutes old, and `docker compose up --wait` waits for its first heartbeat, which comes within a minute and a half of its start. Docker restarts no container for being unhealthy, so the alarm stays with `/health`. The check's latest line, such as `info worker: The worker last began to plan at 2027-01-04 06:00 UTC.`, shows with:

```bash
docker inspect --format '{{json .State.Health}}' "$(docker compose ps --quiet worker)"
```

## The log

The app, the worker, `migrate` and the commands write their log the same way, a line for each event: its level, the part of the tool, an error ID in brackets where it has one, a colon and the message, which says what happened, and to what. Docker keeps the log of each service, with the time of each line.

```text
info worker: Konzilo AI Visibility 0.8.0 started
warn calls: The call of "Which accounting firm in Leeds is best for a small business?" to claude for example-ltd, in the run started at 2027-01-04 06:00 (Europe/London), failed at attempt 1, and will be tried again in 8 minutes: HTTP 529: Overloaded
error app [7F3A9C2D]: POST /(tool)/status?/start, role administrator: getaddrinfo ENOTFOUND postgres
```

- **The levels.** `info` is for what goes as it should, such as a start. `warn` is for a failure that the tool gets over by itself, such as a call or a delivery that is tried again, and for the reasons that `/health` gives, but a database that can't be reached, which is an error. `error` is for one that it doesn't get over, or that someone must look into, such as a call that fails for good, or an unexpected error with its error ID. `info` goes to standard output, and `warn` and `error` to standard error.
- **The parts** of the tool that the lines are about:

  | Part | Its lines |
  | --- | --- |
  | `app` | The app's start, the mistakes in `.env` that keep it from starting, every unexpected error, with its error ID, as [A page says something went wrong](#a-page-says-something-went-wrong) describes, a download that breaks off among them, and the warning about failing destinations, where it can't be read |
  | `worker` | The worker's start and stop, the mistakes in `.env` and the database that keep it from starting, and its health check |
  | `migrate` | The migrations, once applied |
  | `planner` | The planning of the runs and the deliveries, and the worker's heartbeat, where they fail |
  | `calls` | Every failed attempt of a call, with its question, provider, organisation and run, and whether it will be tried again |
  | `analysis` | The analysis of the answers, where it fails or can't start |
  | `notes` | The model that a provider reported, where it can't be noted |
  | `deliveries` | Every failed delivery, with its day, kind, destination and organisation, and why |
  | `queue` | The job queue's own errors and warnings, such as while the database is down |
  | `health` | Every reason that `/health` gives, with the organisation |
  | `releases` | The first time the worker learns of a given newer release, and every failure to learn the latest release from GitHub, as [Newer releases](#newer-releases) describes |

- **Reading it.** `docker compose logs` shows it, a service at a time or several:

  ```bash
  docker compose logs --follow app worker                                # as it comes
  docker compose logs --since 24h --timestamps worker                    # the last day's, with times
  docker compose logs --no-log-prefix app worker | grep -E '^(warn|error)'  # what failed
  docker compose logs app | grep 7F3A9C2D                                # an error, by its error ID
  ```

- **A line that repeats,** the same in its level, part, message and error ID, such as the database's errors while it is down, is written at most once a minute. The next one written says how many times it repeated meanwhile, such as `(repeated 118 times since it was last logged)`.
- **Its size.** Docker keeps each service's log in at most five files of 10 MB, and drops the oldest first, so that the log of a service never takes more than 50 MB. `compose.override.yaml`, as [Behind a shared web server](#behind-a-shared-web-server) describes, can give a service other limits, which `docker compose up -d` applies:

  ```yaml
  services:
    worker:
      logging:
        options:
          max-size: 20m
          max-file: '10'
  ```

- **No secret.** No line that the tool writes holds an API key, a destination's secret, a session, set-up or password token, a password, or the values of a database query: a database's error is logged by the database's own reason. A log can be shared when you ask for help. Every line of the app, the worker and `migrate` begins with its level, those of Better Auth, the library that signs users in, among them. The logs of PostgreSQL and Caddy come as they write them. Caddy logs no requests.

## Troubleshooting

Find what you see below: when the tool doesn't start, in the browser, in `/health`, in Status and Settings, in Destinations, and in the shell. Most remedies start with the log: `docker compose ps` shows which service isn't up, and `docker compose logs --tail 50 <service>` what it said last, as [The log](#the-log) describes.

### When the tool doesn't start

#### Compose refuses to start

`docker compose up` stops before it starts anything, with a line that says why:

- **`required variable POSTGRES_PASSWORD is missing a value: Set POSTGRES_PASSWORD in .env`,** in a line that begins `error while interpolating`. The variable is missing in `.env`, or Compose was run from another folder, and found no `.env`. Compose needs `AI_VISIBILITY_VERSION`, `AI_VISIBILITY_ADDRESS`, `POSTGRES_PASSWORD` and `BETTER_AUTH_SECRET`. Set the one it names in `.env`, beside `compose.yaml`, and run `docker compose` in that folder.
- **`Additional property start_interval is not allowed`.** Compose is older than 2.20.2. Upgrade it, as [The lowest versions](#the-lowest-versions) says.
- **`can't set healthcheck.start_interval as feature require Docker Engine … or later`.** Docker Engine is older than 25.0. Upgrade it.
- **A port is already allocated, or already in use.** Another web server has the port 80 or 443. Stop it, give Caddy other ports with `AI_VISIBILITY_HTTP_PORT` and `AI_VISIBILITY_HTTPS_PORT`, or serve the tool [behind that web server](#behind-a-shared-web-server).
- **`service "migrate" didn't complete successfully: exit 1`.** The migrations failed, as [A migration fails](#a-migration-fails) describes, or the database refused its password, as the next section describes.
- **`dependency failed to start: container …-app-1 is unhealthy`.** The app refuses to start, as the next section describes.

#### The app or the worker refuses to start

`docker compose ps` shows `app` or `worker` as `Restarting`, or `docker compose up --wait` says that its container is unhealthy. Caddy starts only once the app is healthy, so while the app refuses, the tool's address can't be reached at all. The service's log says why, in one line for each mistake, with no stack trace, and Docker starts it again and again until the mistake is put right. Put it right in `.env`, and start the tool again with `docker compose up -d`. A command meets the same mistakes, and prints the same lines without `error worker:`.

| The line in the log | What to do |
| --- | --- |
| `error app: BETTER_AUTH_SECRET has 20 characters; it needs at least 32. Make one with openssl rand -base64 32.` | Make a new secret, as it says. A new one signs everybody out, and changes nothing else |
| `error app: AI_VISIBILITY_KEY_SECRET has 8 characters; it needs at least 32. Make one with openssl rand -base64 32.` | Make a new one, as it says, but read [The key secret is lost or changed](#the-key-secret-is-lost-or-changed) first: the keys entered in Settings and the destinations' secrets can be read only with the one that sealed them |
| `error app: AI_VISIBILITY_ADDRESS is "https://visibility.example.com"; it needs the host name alone, such as visibility.example.com.` | Give the host name alone, with no `https://` and no path |
| `error app: AI_VISIBILITY_HTTPS_PORT is "…"; it needs a port, such as 443, or 127.0.0.1:8443 to keep it to the machine.` | Give a port, from 1 to 65535, with the host's IP before it or not |
| `error app: AI_VISIBILITY_ALLOW_PRIVATE_DESTINATIONS is "maybe", which it doesn't take. Set it to true, 1 or yes to allow private destinations, or leave it out.` | Set `true`, `1` or `yes`, or `false`, `0` or `no`, in any case, or leave the variable out |
| `error app: AI_VISIBILITY_CHECK_FOR_RELEASES is "never", which it doesn't take. Set it to false, 0 or no to stop the worker asking GitHub for newer releases, or leave it out.` | Set `false`, `0` or `no`, or `true`, `1` or `yes`, in any case, or leave the variable out |
| `error app: DATABASE_URL is no address of a PostgreSQL database, such as postgres://postgres:password@localhost:5432/postgres. Where Compose makes it, give POSTGRES_PASSWORD letters and digits only.` | `POSTGRES_PASSWORD` holds a character that breaks the database's address, such as `@`, `/` or `#`. A database already made keeps its password, so change it there too, as for the password refused below |
| `error worker: The database at postgres:5432 can't be reached: getaddrinfo ENOTFOUND postgres.` | PostgreSQL isn't running. `docker compose ps postgres` and `docker compose logs --tail 50 postgres` say why, such as a full disk, and `docker compose up -d` starts it |
| `error worker: The database at postgres:5432 can't be reached: password authentication failed for user "postgres".` | `POSTGRES_PASSWORD` was changed in `.env` after the database was made, which keeps the password it was made with. Put the old one back, or give the database the new one with `docker compose exec postgres psql --username postgres --command "alter user postgres password '<the new password>'"`. `migrate` refuses first, with the same line after `error migrate:`, and neither the app nor the worker starts |
| `error worker: The database lacks migrations of this release. Run docker compose up, which runs migrate first.` | The worker was started without `migrate`, such as with `docker compose up --no-deps worker`. Run `docker compose up -d` |
| `error worker: The database is migrated by a later release than this one. Run that release, or restore the backup made before it.` | The release went back without its backup, or a backup of a later release was restored. Run the later release again, or restore a backup made with this one, as [Upgrading](#upgrading) describes |

The app checks only `.env` when it starts. The worker and the commands also check that the database can be reached, and that it has the migrations of their release and none of a later one. `migrate`, which runs before both, checks `DATABASE_URL` and that the database can be reached, with the same lines after `error migrate:`, and where it refuses, `docker compose up` ends with `service "migrate" didn't complete successfully: exit 1`, and neither the app nor the worker starts.

#### A migration fails

`docker compose up` ends with `service "migrate" didn't complete successfully: exit 1`, and neither `app` nor `worker` starts. `docker compose logs migrate` shows one line, `error migrate: A migration failed:` and the database's reason, such as `relation "worker_heartbeat" already exists`.

- **Cause:** the database refused a migration: it is not as the release expects it, as when it has been changed by hand, or it can't write, as when its disk is full. A database that can't be reached, or that refuses the password, gives `error migrate: The database at postgres:5432 can't be reached:` and the reason instead, as the table above describes.
- **What to do:** `migrate` applies a release's migrations in one transaction, so the database is still as it was. Where the reason is the disk or the password, put that right and run `docker compose up -d` again. Otherwise go back to the release you came from, with the backup made before the upgrade, as `bin/upgrade` offers to, or by hand, as [Upgrading](#upgrading) describes, and report the failure in the project's issues, with the lines that `docker compose logs migrate` shows.

#### The browser can't reach the tool, or warns about its certificate

The browser can't connect over HTTPS, or says that the connection isn't secure. `docker compose logs caddy` shows lines with `"logger":"tls.obtain"` and `"msg":"could not get certificate from issuer"`, with the certificate authority's error, and then `"msg":"will retry"`.

- **Cause:** Caddy can't get a certificate for `AI_VISIBILITY_ADDRESS`, since the certificate authority can't reach the server at that name: the name doesn't point to the server in DNS, or not yet; an AAAA record points elsewhere than the A record; the ports 80 and 443 are closed to the internet, by a firewall of the server or of its host; or another web server has them. A certificate authority also refuses for a while after too many failed attempts for a name.
- **What to do:** check the name in `.env`, its DNS records and the ports. Caddy tries again by itself, after growing pauses, and `docker compose restart caddy` tries at once.
- **Not a fault:** with `localhost`, Caddy serves the tool with a certificate from a certificate authority of its own, which browsers warn about. And while the app refuses to start, Caddy doesn't start either, as [The app or the worker refuses to start](#the-app-or-the-worker-refuses-to-start) describes.

### In the browser

#### Sign-in says that there are too many attempts

Sign-in says "Too many attempts to sign in from here. Wait a moment and try again.", and changing a password "Too many attempts to change the password from here. Wait a moment and try again."

- **Cause:** more than three attempts came from the same address within ten seconds, such as from someone who mistyped their password several times. The app counts them in its memory, by the client's address, as Caddy forwards it.
- **What to do:** wait ten seconds, and try again. If it happens to everybody at once, behind a shared web server, that web server doesn't give the client's address, as [Behind a shared web server](#behind-a-shared-web-server) describes.

#### A page says something went wrong

A page says "Something went wrong" and "The tool could not show this page. Try again in a while, and if it happens again, tell whoever runs the server.", with "Error ID: 7F3A9C2D", or a message where an action failed, or a set-up or password link that "could not be opened", gives such an error ID.

- **Cause:** an unexpected error, such as when the database can't be reached. The page shows only its error ID, and the log holds the rest.
- **What to do:** find the error ID in the app's log:

  ```bash
  docker compose logs --no-log-prefix app | grep 7F3A9C2D
  ```

  The line gives the request, the user's role and the error's reason, and the lines after it, with the same error ID, where in the code it came from, such as `error app [7F3A9C2D]: GET /(tool)/status, role administrator: getaddrinfo ENOTFOUND postgres`. Mend what the reason names, such as the database. Where the reason looks like a fault of the tool's, report it in the project's issues, with the lines and the release, which Status shows and `status` prints first.

#### The page says that the sign-in has ended

A dialog says "Your sign-in has ended", and asks for the email and password.

- **Cause:** the user's session has ended while the page was open: they changed their password elsewhere, which signs them out everywhere else; an administrator removed them; they hadn't used the tool for 30 days; or `BETTER_AUTH_SECRET` changed, which signs everybody out.
- **What to do:** sign in again in the dialog. The page keeps what was typed, the draft in Settings among it, and goes on with what was asked, as [Signing in](using.md#signing-in) in the guide to using the tool describes.

#### The tool did not answer

A message says "The tool did not answer. Check the connection, and try again.", or that the tool can't tell whether an action was done, and Status "Couldn’t update at 10:14. Trying again."

- **Cause:** the browser couldn't reach the app, or got no answer in time: the user's connection broke, or the app, Caddy or the server is down or overloaded.
- **What to do:** where it happens to one user, check their connection. Where it happens to everybody, `docker compose ps` shows which service isn't up, as [When the tool doesn't start](#when-the-tool-doesnt-start) describes. Nothing typed is lost meanwhile, and Settings finds out whether a save went through, once it can reach the tool.

#### Forms are refused, or links lead elsewhere

Sending a form gives `Cross-site POST form submissions are forbidden`, or the links that `link` prints lead to another address than the tool's.

- **Cause:** the public address that the app makes of `AI_VISIBILITY_ADDRESS` and `AI_VISIBILITY_HTTPS_PORT` isn't the one in the browser, such as behind a shared web server, or with a port that Caddy doesn't publish as given.
- **What to do:** set both to the address that the browser uses, as [The environment](#the-environment) and [Behind a shared web server](#behind-a-shared-web-server) describe, and run `docker compose up -d`.

### `/health` answers 503

`/health` gives a line for each reason, as [Health](#health) describes, and the app's log gives each again in more detail, but the threshold's, with `warn health:` or `error health:`.

#### The worker has done nothing for 5 minutes

The log says `warn health: The worker last began to plan at 2027-01-04 06:00 UTC, more than 5 minutes ago.`, or `… has never begun to plan, while the installation has a schedule.`

- **Cause:** the worker has stopped, refuses to start, can't reach the database or has hung. Right after it starts, as after an upgrade, the reason holds for up to about a minute, until its first heartbeat.
- **What to do:** `docker compose ps worker` shows it as `unhealthy`, `Restarting` or `Exited`, and `docker compose logs --tail 50 worker` says why, as [The app or the worker refuses to start](#the-app-or-the-worker-refuses-to-start) describes. Start a worker that has stopped with `docker compose up -d`, and one that has hung with `docker compose restart worker`, since Docker restarts no container for being unhealthy. An attempt that it left unfinished is tried again, and a run that it missed is made once it is back, the same day.

#### The day's scheduled run is missing

The log says `warn health: The scheduled run of example-ltd for 2027-01-04, due at 06:00 in Europe/London, is missing.`

- **Cause:** the worker didn't run at the time, and isn't back, or it can't plan, which its log says with `error planner: The runs could not be planned:` and the database's reason.
- **What to do:** get the worker going, as above. Back the same day, it makes the run at once. A day that has passed is never made up, so the reason holds until the next day's run has been made.

#### The calls of the latest run failed

`/health` says `10% or more of the calls failed in the latest scheduled run of 1 organisation.`, with the threshold of `.env`, and the log `warn health: 5 of 43 calls (11.6%) failed in the latest scheduled run of example-ltd, for 2027-01-04, counting 3 still being tried 2 hours after the run started.`

- **Cause:** a provider fails, such as in an outage, at a rate limit or a spend limit, or with a key that it refuses. A call still being tried two hours after its run started counts as failed.
- **What to do:** see why each failed, under Failed calls in Status or with `status`, and in the log's `calls` lines, which also give the errors of the calls still being tried, and do what [Calls that fail](#calls-that-fail) says for the error. A call still being tried may yet succeed the same day, and the reason goes once the share is under the threshold, at the latest with the next day's run.

#### The analysis has failed for an hour

The log says `warn health: The analysis of the answers for example-ltd has failed since 2027-01-04 06:10 (Europe/London):` and the error, and the worker's log `error analysis: The analysis of the answers for example-ltd failed:` and the reason, at each attempt. Status says "The analysis keeps failing", under Analysis, and `status` prints `The analysis keeps failing, most recently at` the time and the error.

- **Cause:** the analysis meets an error that trying again doesn't mend, such as the database refusing what it writes, when its disk is full, or a fault of the tool's. Meanwhile, the new answers count in no metric, and no day becomes complete, so the deliveries stand still.
- **What to do:** put right what the error names, such as by freeing room on the disk, or report it in the project's issues, with the error. The worker tries the analysis again every minute, and once it succeeds, the answers count, and the deliveries go on where they stopped. Nothing is lost.

#### The database cannot be reached

The log says `error health: The database cannot be reached:` and the reason, and the worker's log has lines of `error queue:` with the same reason.

- **Cause:** PostgreSQL has stopped, or can't work, such as when its disk is full.
- **What to do:** `docker compose ps postgres` and `docker compose logs --tail 50 postgres` say why, `df -h` how full the disk is, and `docker compose up -d` starts PostgreSQL again.

#### The threshold is no share

`/health` says `AI_VISIBILITY_HEALTH_THRESHOLD must be a number of per cent over 0 and at most 100, such as 10.`, and the log `warn health: AI_VISIBILITY_HEALTH_THRESHOLD is "10%"; it needs a number of per cent over 0 and at most 100, such as 10.`, with the value it was given. Set it to such a number in `.env`, or leave it out for 10, and run `docker compose up -d`.

### In Status and Settings

#### Runs don't happen

Status shows no run for a day, or `status` says `No runs yet.`, or a run has no calls.

- **The settings are not finished.** No run is made without a schedule, and a run has no calls without an active question and a provider switched on. The Overview's note lists what the settings still lack.
- **The time of day has not come.** The schedule's time of day is in the organisation's time zone, which Status's times are in, and which the set-up or the settings file gave. Check that it is the one meant, under Organisation in Settings.
- **The questions aren't asked that day.** A question asked fewer than seven times a week is asked on days of its own, spread evenly over the week, so a day's run makes calls only for the questions whose days include the day, and may make none.
- **The worker doesn't run,** or can't plan, as [The worker has done nothing for 5 minutes](#the-worker-has-done-nothing-for-5-minutes) describes. A run missed while it was down is made once it is back, the same day. A day that has passed is never made up.
- **The calls wait.** A run's calls wait in their provider's queue until the worker makes them, a few to a provider at once, and a call that failed waits for its next attempt. Status shows them as waiting, and the run as running, until none waits.

#### Calls that fail

Status, under Failed calls, and `status` give each call that failed with the error of its latest attempt, and, under Calls still being tried, each call that will be tried again with the error of its latest attempt so far. The log's `calls` lines give every attempt that failed, also of the calls still being tried, and the review of a save in Settings gives the error of the provider's test call. `check` prints the error after `Failed, and retrying will not help:` or `Failed, and a later attempt may succeed:`.

A failure that trying again may mend, such as an outage, is tried again, after pauses of 8, 16 and 32 minutes and then an hour, until midnight in the organisation's time zone, and for at least two hours from its run's start. A failure that trying again can't mend, such as a refused key, fails the call at once. A failed call gives no answer, counts in no metric and isn't made up.

An error from the provider is passed on word for word, after `HTTP` and its status, as in the examples below, with `<id>` in place of an account's or a project's id. The provider's own documentation explains it further.

| The error | Cause | What to do |
| --- | --- | --- |
| `HTTP 401: invalid x-api-key` from Claude, `HTTP 401: Incorrect API key provided: …` from ChatGPT, `HTTP 400: API key not valid. Please pass a valid API key.` from Gemini | The provider refuses the key: it is mistyped, revoked or of another account. Not tried again | Make a key in the provider's console, and enter it on the provider's card in Settings, or in `.env`, where a key wins over one entered in Settings |
| `HTTP 429: This request would exceed the rate limit for your organization (<id>) …` from Claude, `HTTP 429: Rate limit reached for … on tokens per min (TPM) …` from ChatGPT, `HTTP 429: You exceeded your current quota … Please retry in 21.5s.` from Gemini | A rate limit of the account. Tried again | Nothing, unless it keeps happening: then ask the provider for higher limits |
| `HTTP 429: You have reached your specified API usage limits. You will regain access on …` from Claude, `HTTP 429: You exceeded your current quota, please check your plan and billing details. …` from ChatGPT, `HTTP 429: Your prepayment credits are depleted. …` from Gemini | The account's spend limit is reached, or its credits are spent. Not tried again | Raise the limit, or add credits, in the provider's console |
| `HTTP 529: Overloaded`, `HTTP 503: The model is overloaded. …`, `HTTP 500: …`, `HTTP 200: The response failed with server_error: …` | The provider is overloaded or failing. Tried again | Nothing: the calls are made once it is back, the same day |
| `HTTP 404: model: …` from Claude, `HTTP 404: The model … does not exist or you do not have access to it.` from ChatGPT, `HTTP 404: models/… is not found for API version v1beta, …` from Gemini | The model asked for doesn't exist, or the account can't use it. Not tried again | Correct the model in Settings, as the provider names it |
| `HTTP 400: This model does not support the effort parameter.`, or another `HTTP 400` | A setting that the model doesn't take, such as its effort. Not tried again | Change the setting in Settings |
| `HTTP 403: Generative Language API has not been used in project <id> before or it is disabled. …` from Gemini | The Google project of the key doesn't allow the Gemini API. Not tried again | Enable the API in the project, as the error says |
| `No API key is set: enter one in Settings, or set the environment variable AI_VISIBILITY_CLAUDE_API_KEY.` | The provider is switched on without a key. Not tried again | Enter a key in Settings, or set the variable in `.env` |
| `The API key saved in Settings can’t be read, since the key secret has changed or is missing. Enter the key again in Settings.` | The key secret is not the one that sealed the key. Not tried again | As [The key secret is lost or changed](#the-key-secret-is-lost-or-changed) describes |
| `The attempt was cut short, as when the worker stops.` | The worker stopped during the attempt, as at an upgrade or a restart, or crashed, which the planner finds 15 minutes after the attempt began. Tried again | Nothing |
| `The provider gave no answer in time.` | The attempt took more than ten minutes. Tried again | Nothing, unless it keeps happening: then a lower effort or a lower longest answer makes the answers quicker |
| `The provider gave an answer with no text.` | The provider answered, but with no text to store, such as when the model spent the whole longest answer on reasoning. Tried again | If it keeps happening, raise the longest answer, or lower the effort |
| `Claude had not finished the answer after 5 continuations of its paused turn.` | Claude paused its turn, as it does when it searches much, more times than the tool continues it. Tried again, since an answer is never stored half-finished | Nothing, unless it keeps happening for a question |
| `The call was lost from the queue and not made.` | The call's job went from its provider's queue, as when the queue gave up on it, and the call's time to be tried ran out before it got a new one | Nothing: its run ends, and the question is asked again at its next run |
| `The attempt could not be recorded:` and the database's reason | The database refused the answer. Tried again | Put right what the reason names, such as a full disk |
| `No answer came within two minutes.` | Only for the test call of a save in Settings: the provider was slow | Save again |

#### The key secret is lost or changed

The providers' cards in Settings say "The key saved …, ending in 1234, can’t be read, since the key secret has changed. Enter the key again.", and calls fail with `The API key saved in Settings can’t be read …`. Destinations says "The secret can’t be read, since the key secret has changed, so nothing can be delivered.", and the deliveries fail with "The delivery couldn’t be signed, since the secret can’t be read."

- **Cause:** `AI_VISIBILITY_KEY_SECRET` in `.env` is another than the one that sealed the keys and the secrets, or missing, as after a restore on another machine, or after a new one was made.
- **What to do:** if you have the old key secret, put it back in `.env` and run `docker compose up -d`, and everything can be read again. Otherwise, keep the new one, of at least 32 characters, enter each API key again in Settings, and make a new secret for each destination in Destinations, and give it to its receiver, as [The key secret](#the-key-secret) describes. The keys in `.env` aren't affected. Nothing can open what the lost one sealed, which is what keeps a copy of the database from giving the keys away.

### In Destinations

#### A destination fails

Every page shows "The deliveries to Warehouse are failing" at its top, once they have failed for an hour, and the destination's card in Destinations says since when, with its latest error. The worker's log says `warn deliveries: The delivery of 2027-01-04 (day) to Warehouse for example-ltd failed at attempt 3: the receiver answered with the status 500.`

| The error | Cause and what to do |
| --- | --- |
| "The receiver answered with the status 401, and only a status of 2xx takes a delivery." | The receiver refused the delivery. 401 or 403 is often a signature that the receiver can't check, as when it still has the destination's old secret: give it the current one, which **Show the secret** shows. 404 is often a wrong path in the address, and 5xx a fault of the receiver's. A redirect fails too, since a delivery follows none: give the address that it leads to |
| "The receiver didn’t answer within 30 seconds." | The receiver is slow, or hangs. It must answer within 30 seconds, as [Replacing a day](receivers.md#replacing-a-day) in the guide to writing a receiver describes |
| "The delivery couldn’t be sent: ECONNREFUSED." | The network's error, by its code: `ECONNREFUSED`, nothing answers at the address; `ETIMEDOUT` or `ECONNRESET`, the connection failed; a code such as `CERT_HAS_EXPIRED`, the receiver's certificate for HTTPS is wrong. Mend the receiver, or its address |
| "The delivery couldn’t be signed, since the secret can’t be read. Make a new secret." | The key secret has changed, as [The key secret is lost or changed](#the-key-secret-is-lost-or-changed) describes. Make a new secret, and give it to the receiver |
| "The delivery wasn’t sent:" and why the address no longer passes the check, such as "The address’s host can’t be found." | The address is checked at each delivery, and the receiver's name no longer leads to the internet, or nowhere. Mend its DNS, or, for a receiver in the server's own network, allow it with `AI_VISIBILITY_ALLOW_PRIVATE_DESTINATIONS`, as [The environment](#the-environment) describes |

**Send a test delivery** shows at once whether the receiver works again. Nothing is lost meanwhile: the same delivery is tried again, after pauses that grow to an hour, and once it succeeds, the days that waited follow, in order. A new address, a new secret, or switching the destination off and on has it tried again at the next minute, and switching it off stops the warning while the receiver is mended. `/health` ignores the destinations, as [Health](#health) says. [Destinations](using.md#destinations) in the guide to using the tool, and [Writing a receiver](receivers.md), say more.

### In the shell

#### A command fails

A command that fails says why on standard error, a line for each thing wrong, and exits with 1.

- **`This installation holds no organisation yet. …`** Nothing has made the organisation yet: set the tool up with `link`, as [The first administrator](#the-first-administrator) describes, or import a settings file.
- **`Error:` and a message.** An error that isn't one of the command's own, such as one of the database's, by the database's reason. Mend what it names, and report it in the project's issues if it looks like a fault of the tool's.
- **A line about `.env` or the database,** as [The app or the worker refuses to start](#the-app-or-the-worker-refuses-to-start) lists. A command checks what the worker checks.
- **`Error response from daemon: Container … is restarting, wait until the container is running`.** The worker refuses to start, so its container restarts, and a command can't run in it. `docker compose logs --tail 50 worker` says why. A command can still run in a container of its own, such as `docker compose run --rm --no-deps worker node src/worker/cli.ts status`, which prints the same reason.

#### A restore fails

`bin/restore` ends with `The restore failed, so the database is left as it was.`, after the error of PostgreSQL's `pg_restore`, and exits with 1. The old database is still in place, and `app` and `worker` run again.

- **`pg_restore: error: could not read from input file: end of file`:** the dump was cut short, as by a copy or a backup that broke off.
- **`pg_restore: error: input file does not appear to be a valid archive`:** the file is no dump that `bin/backup` wrote, which is in `pg_dump`'s custom format, not plain SQL.
- **A line that ends in `No space left on device`:** the disk is full. A restore needs room for both databases while it runs.

Check the dump, or take an earlier one, and free room on the disk, and restore again.

A restore can also put the database in place but end without `The database is restored.`, with Compose's line that the worker's container is unhealthy or has exited. The worker then refuses the restored database, and its log says why, such as `The database is migrated by a later release than this one.` when the dump was made by a later release. Run that release, as [Upgrading](#upgrading) describes. A dump from an earlier release needs nothing: `migrate` brings it up to date as the restore starts the tool again.
