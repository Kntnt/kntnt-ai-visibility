# Kntnt AI Visibility

A web app that puts the same questions to Claude, Gemini and ChatGPT, week after week, and measures how often their answers mention your brand and your competitors, and how often they cite your websites and theirs. You run it yourself, with your own API keys. It keeps every answer word for word, so that every metric can be traced to the answers behind it and worked out again.

## Status

**Under construction.** The work goes in five stages: collecting answers, measuring them, the interface, export and deliveries, and hardening. The first four are built. The tool puts the questions to the providers on a schedule, keeps every answer and finds the hits in it. Users sign in as administrators, integrators or observers, follow the metrics on the Overview, read the answers behind every figure, download the answers, the figures and the daily counts, and print any page, in British English or Swedish. Administrators change the settings and the API keys in Settings, and follow the runs, the failed calls and the use in Status. Administrators and integrators connect destinations in Destinations, and the tool delivers each complete day to them, signed, as [Usage](#usage) describes. The fifth stage, hardening, is still to come. [`CHANGELOG.md`](CHANGELOG.md) says what each release holds.

## Description

Kntnt AI Visibility asks a fixed set of questions through the providers' APIs on a schedule, stores each answer as it came, and finds in the answers the mentions of the brands you track and the citations of their domains. It reports the share of answers that hold such a hit over a period you choose, compared with the same dates a year earlier or with the period before.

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

### The environment

`.env` holds what the containers need, and [`.env.example`](.env.example) lists every variable with a comment. Keep `.env` to yourself: it holds the API keys, the key secret and the passwords. Git ignores it.

| Variable | Holds |
| --- | --- |
| `AI_VISIBILITY_VERSION` | The version of the tool to run, such as `0.1.0`: that of the release whose files you checked out |
| `AI_VISIBILITY_ADDRESS` | The address Caddy serves the tool at, such as `visibility.example.com`. With `localhost`, Caddy serves it on your own machine, with a certificate from a certificate authority of its own, which browsers warn about. With the HTTPS port, it makes the installation's public address, such as `https://visibility.example.com`, which the links that `link` prints lead to, and which the app checks that a form was sent from |
| `AI_VISIBILITY_HTTP_PORT`, `AI_VISIBILITY_HTTPS_PORT` | The ports on the host that Caddy takes, 80 and 443 when not set. Set others if those are taken, as they may be on your own machine, with `127.0.0.1:` before them to keep them to it |
| `AI_VISIBILITY_SETTINGS` | The folder of the settings files, `settings/` beside `compose.yaml` when not set |
| `POSTGRES_PASSWORD` | The database's password, in letters and digits only. It is set when the database is made, at the first start |
| `BETTER_AUTH_SECRET` | The secret that signs the sessions of the users signed in, at least 32 random characters. A new one signs everybody out |
| `AI_VISIBILITY_CLAUDE_API_KEY`, `AI_VISIBILITY_CHATGPT_API_KEY`, `AI_VISIBILITY_GEMINI_API_KEY` | The API key of each provider you switch on, unless it is entered in Settings. A key here wins over one entered there |
| `AI_VISIBILITY_KEY_SECRET` | The key secret, at least 32 random characters, such as from `openssl rand -base64 32`, which encrypts the API keys entered in Settings and the destinations' secrets. It is optional: without it, keys can't be entered there, and those in `.env` work as before, but no destination can be added. A shorter one keeps the app and the worker from starting. Keep it apart from the backups, as [Backups](#backups) says. A new one makes the keys entered and the destinations' secrets unreadable, so the keys must be entered again, and each destination needs a new secret |
| `AI_VISIBILITY_ALLOW_PRIVATE_DESTINATIONS` | `true` allows a destination with an `http://` address, or one in the server's own network, such as `localhost` or `192.168.1.20`, for testing against a receiver of your own or running one beside the tool. Leave it out otherwise, so that a destination can't reach the server's internal services |
| `AI_VISIBILITY_HEALTH_THRESHOLD` | The share of failed calls, in per cent, at which `/health` fails, 10 when not set |
| `DATABASE_URL`, `ORIGIN` | Only in development, outside Docker, as described under [Development](#development) |

Compose reads `.env` when it starts the containers, so a change takes effect with the next `docker compose up -d`.

### The commands

The commands run in the worker's container. It sees the folder of settings files, read-only, as `/settings`, so a settings file `settings/acme.toml` is imported like this:

```bash
docker compose exec worker node src/worker/cli.ts import /settings/acme.toml
```

The other commands run the same way, and [Usage](#usage) describes each. They work on the installation's organisation, and so name none:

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

`settings` prints the organisation's settings as a settings file that `import` reads, to standard output, since the worker sees the folder of settings files read-only. Write it to a file on the host, with `-T`, so that Compose gives the command no terminal:

```bash
docker compose exec -T worker node src/worker/cli.ts settings > settings/acme.toml
```

`export` writes a file of the exports to standard output in the same way, as [Export](#export) describes, such as `docker compose exec -T worker node src/worker/cli.ts export answers --format xlsx > answers.xlsx`.

The file gives every setting in the order of the settings, after a comment that says when it was written, and the tracked brands, groupings and groups their ids, as [The settings file](#the-settings-file) describes. It leaves out the archived questions, which stay archived when it is imported, and never holds an API key. Imported as it is, it changes nothing. While the settings lack a schedule or an own brand, as they may while they are built in Settings, `settings` writes no file and says what they lack, such as "The settings have no schedule yet: save one in Settings first."

An import sets the settings to what its file says, so it overwrites what was changed in Settings wherever the file says otherwise. Write the settings out with `settings` before you change a file, rather than change one written earlier.

An installation holds one organisation, and whoever measures several runs one installation for each. The set-up creates the organisation, as [The first administrator](#the-first-administrator) describes, unless the first import has, and a settings file for another one is refused. Until then, the other commands say that there is no organisation yet. An installation from before 0.3.0 may hold several organisations until it is split, as [Splitting an installation](#splitting-an-installation) describes. The worker goes on collecting for all of them, and the import updates the one its file is for but creates none. The other commands refuse to run there, listing the organisations, unless `--organisation <slug>` names the one to work on, as in `status --organisation acme`.

The organisation's settings are built in Settings, as [Editing the settings](#editing-the-settings) describes, or written in a settings file and imported: copy [`settings.example.toml`](settings.example.toml) into `settings/` under a name of your own, change it as [The settings file](#the-settings-file) describes, and import it. Saving a provider in Settings tests it with a short call; after an import, run `check`, to test the keys, the models and the web search before the first run. Check each provider's terms before you switch it on, as the warning under [Setting it up](#setting-it-up) says.

### The first administrator

Nobody can sign in until the tool has an administrator, and until then every page says how to make one. Whoever runs the server makes a set-up link with `link`:

```bash
docker compose exec worker node src/worker/cli.ts link
```

It prints a link to the installation's public address, such as `https://visibility.example.com/set-up#…`. Open it in a browser and give your name, your email and a password of at least 12 characters. If no import has made the organisation yet, give its name and its time zone too. The set-up makes you the first administrator, signs you in and shows you the Overview. An organisation made there has no other settings, and so no runs, until they are built in Settings, as [Editing the settings](#editing-the-settings) describes, which the Overview's note leads to, or imported from a settings file. The slug that such a file needs is the organisation's name in lower case, with hyphens between the words, such as `example-ltd` for Example Ltd, and `status` and `settings` show it.

- **The link works once, for 24 hours,** and a new one replaces the one before. A link that has been used, has run out or has been replaced says so, and how to get a new one.
- **The token stays out of the logs.** It is the part of the link after `#`, which the browser never sends to a server, and the database keeps only its hash.
- **Once the tool has an administrator,** `link` makes no set-up link, since the tool is set up. Given a user's email, it makes a password link instead, as [Users](#users) describes.
- **An installation that holds several organisations** makes none either, and every page says that it must be split, until it is, as [Splitting an installation](#splitting-an-installation) describes.

Then sign in at the tool's address with your email and password. Nobody can sign themselves up. A page asked for without signing in leads to sign-in, and back to the page afterwards. The user menu, under your initials, shows who you are signed in as, with your role, changes your password and signs you out. Changing it takes your current password too, and signs you out everywhere else, but not where you changed it.

### Users

An administrator lets people in under **Settings**, a tab beside Overview that only administrators see. Its Users section lists every user with their role, as [Roles](#roles) describes, and marks a user who has yet to choose a password as awaiting a password. Each change to the users takes effect at once, outside the draft that holds the changes to the other sections, so that a password link is never held back.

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

### Behind a shared web server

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

### Backups

**Back up the database, and test a restore.** The answers cannot be collected again. If the database is lost, so is every answer the tool has gathered, and with them every year-on-year change.

`bin/backup` writes a dump of the whole database to standard output, in the custom format of PostgreSQL's `pg_dump`, and `bin/restore` restores one from standard input. They do their work in the database's container, so the host needs nothing but Docker, and they work on the installation they belong to, whatever folder they are run from. The backup needs no downtime: it is made while the tool runs.

```bash
bin/backup > ai-visibility.dump     # back up the database to a file
bin/restore < ai-visibility.dump    # replace the database with the one in the file
```

The restore stops `app` and `worker`, restores the dump into a new, empty database, puts it in place of the old one, and starts them again once the migrations have run. If the restore fails, it says so and exits with an error, and the old database is left as it was. While it runs, the disk needs room for both databases.

**Keep the key secret apart from the backups.** A dump holds the API keys entered in Settings and the destinations' secrets, encrypted with `AI_VISIBILITY_KEY_SECRET`, so a lost dump gives no key or secret away as long as the key secret is not kept with it. A dump restored where the key secret is another, or missing, holds keys and secrets that can't be read: Settings then asks for the keys again, and Destinations for a new secret for each destination.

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

### Upgrading

Each release is on the [releases page](https://github.com/Kntnt/kntnt-ai-visibility/releases), and [`CHANGELOG.md`](CHANGELOG.md) says what it changes, with notes on upgrading where a release needs a step of your own, as 0.3.0 does. To upgrade, back up the database, check out the new release's files, set its version in `.env`, and start the tool again:

```bash
bin/backup > before-upgrade.dump    # in case you need to go back
git fetch --tags
git checkout v<version>             # the files of the new release
# Set AI_VISIBILITY_VERSION to <version> in .env, then:
docker compose up -d
```

Compose fetches the new image and starts the tool from it, and `migrate` brings the database up to date before `app` and `worker` start. A release that changes the rules for a hit needs no step of its own either: the worker analyses the stored answers again by itself, as [Keeping the metrics comparable](#keeping-the-metrics-comparable) says. Compare `.env` with the new `.env.example`, in case the release reads a variable that is new. Git ignores `.env`, the `settings/` folder and `compose.override.yaml`, so the checkout leaves them as they are.

To go back, check out the old release's files, set its version in `.env` again, and restore the backup made before the upgrade, since the migrations may have changed the database.

### Splitting an installation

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

## Usage

### What it measures

At each run the tool puts questions to the providers and stores every answer: its text, its source references, the model and the settings it was asked with, and the provider's raw response. In each answer the tool looks for two kinds of hit:

- **Mention:** a tracked brand appears in the text of the answer, in one of its name variants, with or without one of the organisation's endings. The match is on whole words and ignores upper and lower case. Letters, combining marks and digits of any alphabet, å, ä and ö among them, make up words, and everything else separates them, so "Example-appen", "**Example**", "Example:s" and a name in a table cell count, but "Exampleappen" does not. A space in a name variant matches any run of whitespace, such as a line break or a no-break space; invisible characters inside a name, such as a soft hyphen, are ignored; and the text and the name variants are compared in the same Unicode form. An ending, such as the genitive s in "Examples tjänster", counts only directly after the name variant and together with it as a whole word, so "Examplesjour" does not count. In a name variant of several words the ending follows the last word, as in "Sample Groups". A name inside a web address, a link's target or an email address does not count, but a link's text does, unless it is itself a web address: `[Example](https://example.com)` mentions Example, while `example.com`, `info@example.com` and `([example.com](https://example.com/page))` do not. A domain name that is itself a name variant, such as Example.com, counts where the text writes it on its own, as in "Example.com", "**Example.com**" or "Example.com:s", and in a link's text, but not with `www.`, `https://` or a path: with Example.com as a name variant, `([example.com](https://example.com/page))` is a mention, and its target a citation if example.com is your domain. The titles of source references are not searched. An answer gives one mention per tracked brand and name variant, however often it occurs.
- **Citation:** an address in the answer points to one of a tracked brand's domains, your own or a competitor's, by matching the domain's pattern, ignoring upper and lower case. The addresses tested are each source reference, by the address it led to if it was a provider's redirect; each link's target; and each other web address in the text, a bare domain or a `www.` address as if `https://` came before it. An email address is not a citation. An answer gives one citation per domain and address, however often the address occurs, and an address that points to the domains of two brands is a citation of each.

A web address is the target of a link, an address that begins with `http://`, `https://` or `www.`, or a domain name whose last part is a top-level domain in the [Public Suffix List](https://publicsuffix.org), such as `example.com`. An abbreviation such as "t.ex." is therefore not one, and nor is a name followed by a full stop and another word with no space between them, unless that word is a top-level domain. Nor is a domain name with no path that is one of a tracked brand's name variants, such as Example.com, also in a link's text: it is a mention instead.

From the hits it works out three metrics for every tracked brand, on the same answers, each a share of the answers in a window of days:

| Metric | The share of answers that |
| --- | --- |
| Exposure rate | mention or cite the brand, or both, each answer counted once |
| Mention rate | mention the brand |
| Citation rate | cite the brand's domains at least once |

- **Period:** a value covers a period, the days you choose, pooled as one window, so that a quarter gives one value with a narrow margin of error.
- **Daily values:** for each day of a period, the value of the 28 days up to that day, as a moving average, so that a curve shows how the visibility develops. 28 days hold four of each day of the week, so the rhythm of the week does not move the value.
- **Comparison:** a value is compared with the value for the same dates a year earlier, the window of the same length that ended 365 days earlier; with the value for the previous period, the window of the same length that ended the day before the period began; or with nothing. The difference is the year-on-year or the period-on-period change, in percentage points: an exposure rate that goes from 2% to 4% has risen by 2 percentage points. The change comes with its own 95% confidence interval by Newcombe's hybrid score method, so that a change resting on few answers looks as uncertain as it is, and it is clear when the interval leaves out zero. Where either window has no answers, there is no change.
- **The fallback:** unless you choose, the comparison is a year earlier where that window has answers, otherwise the previous period where it has, and otherwise none, so that the first year still shows a change.
- **Basis and margin of error:** every value is shown with the number of answers it rests on and with a 95% confidence interval by Wilson's method, which holds even for few answers and for shares close to zero. There is no minimum number of answers; the interval shows how far to trust the value.
- **Measurement start:** the answers from before the organisation's measurement start, if it has one, are kept but count in no metric.
- **Failed calls:** a call that fails is tried again a few times and then logged. It gives no answer and counts in no metric.

### Setting it up

An administrator sets up the following, in Settings, as the next section describes, or in a settings file, as the one after it does. The API keys are kept in `.env` or entered in Settings.

- **Providers:** which providers to ask, and for each an API key, the model, how much it reasons, whether web search is on, and the country for the search where the provider allows it. A key is kept in `.env`, or entered on the provider's card in Settings, once the key secret `AI_VISIBILITY_KEY_SECRET` is set. A key entered there is stored encrypted with the secret, never shown again, only its last four characters and when it was saved, and used from the next call, with no restart. A key in `.env` wins, and the card then says so.
- **Questions:** plain text, asked word for word. A question can be paused, and archived, which keeps its answers, and an archived question can be brought back. Reword it, and it becomes a new question, and the old one is archived with the answers to the old wording; correct it, such as to put a spelling right, and it stays the same question.
- **Groupings and groups:** groupings of your own, such as area and place, each with its groups, such as the places. A question belongs to at most one group in each grouping, and every metric can be broken down by group. A grouping or a group renamed keeps its questions.
- **Tracked brands:** your own brand and its competitors, each with the name variants that count, such as other spellings or the name written as two words. A tracked brand renamed keeps its hits.
- **Domains:** one or more for any tracked brand, your own website's and the competitors', each with a regular expression that decides which links count as citations. The tool proposes one that covers the domain and all its subdomains, and Settings has a simple mode that writes it for you.
- **Endings:** the letters that a name variant also counts with directly after it, such as the genitive s, for every tracked brand alike.
- **Measurement start:** the first day whose answers count in the metrics, if the answers from before it are not to count.
- **Schedule:** how many times a week each question is asked of each provider, and at what time of day. The calls are spread evenly over the week, and a run can also be started by hand. No run is made until a schedule is saved. Settings and the import show how many calls the settings give per month, which is what drives the cost.

> [!WARNING]
> **Check the providers' terms before you switch a provider on.** Each provider has terms for how its API and its web search may be used, and they differ from one provider to the next and change over time. The tool stores every answer for good and analyses it. Make sure that the current terms of each provider you use, with the settings you choose, allow that.

### Editing the settings

Settings, a tab that only administrators see, holds the settings in sections: Organisation, Schedule, Providers, Tracked brands, Questions, Groupings and Users. Every section but Users is changed in one draft, which is saved after a review:

- **The draft.** What you change is kept in the browser tab, each changed field marked "Changed", and nothing is saved until you save it. A bar at the foot of the window says how many changes are not saved, with **Review and save** and **Discard**, which asks before it throws the draft away. Leaving Settings, reloading or closing the tab with changes not saved asks first. A field that breaks a rule, such as a name that another tracked brand has or a pattern that doesn't compile, shows its error there, before the review.
- **The review.** **Review and save** shows what saving does, worked out against the settings as they are then: the change records it makes, in plain words; what changes without a change record, such as the organisation's name; what takes time or costs, such as recalculating the hits or a test call to a provider; how the calls a month change; and any change that can no longer be made, since its item has been removed or archived meanwhile, which it leaves out.
- **Saving.** One confirmation saves the whole draft at once, in one transaction, with the same checks, change records and recalculation as an import, and with you as who made the change records. Only the fields you changed are written, so what someone else changed meanwhile stays, and the last save wins only where two change the same field. If the settings changed after the review opened, nothing is saved, and the review shows what saving does now. If any part of the save fails, nothing is saved, and the draft stays. Then the dialog shows what was saved and, after a recalculation, how many answers held a mention and a citation of each tracked brand, before and after.
- **From empty.** An installation set up with `link` can be built here in any order, and the Overview's note lists what is still missing. A new item, such as a question, a tracked brand or a group, goes last in its list; only a settings file changes the order.

The sections:

- **Organisation:** the name, the time zone, the endings, and the measurement start, which can be set, moved and removed. The slug can't be changed.
- **Schedule:** the times a week and the time of day, with the calls a month that the draft gives, such as "About 1,248 calls a month: 24 questions, 3 providers, 4 times a week".
- **Providers:** a card for each provider added, and **Add provider** for the others the tool can ask. A provider is switched off, never removed, so that its answers keep their provider, and one switched off is dimmed. A card holds the model, as free text; the effort, from those the provider offers; the country, from a list, for a provider that takes one; web search; the longest answer; and the API key. It shows the model the provider last reported beside the one asked for, and when the provider was last tested, such as "Tested 14 Dec 2026, 10:14: gpt-6.2-astra answered." Saving a provider switched on whose settings or key changed first makes the short call that `check` makes, with the settings in the draft and the key entered there, or else the key the provider has, for at most two minutes. If it fails, nothing is saved, and the review shows the provider's error and whether trying again may help. A provider switched off gets no test call, so one can be prepared without a key.
- **API keys:** once the key secret is set, as [The environment](#the-environment) describes, a key is entered on its provider's card. It is stored encrypted and never shown again: the card shows its last four characters and when it was saved. It is used from the next call, with no restart. A key in `.env` wins, and its card says so and takes none. Without the key secret, the card says how to set one. A key that can't be read, since the key secret has changed or is missing, as after a restore elsewhere, must be entered again, and until it is, the provider's calls fail with an error that says so, which Status shows.
- **Tracked brands:** the own brand and the competitors, each with its name, its name variants and its domains. The first tracked brand added is the own brand. It can't be removed, but **Make own brand** makes a competitor the own brand, and the own brand a competitor, with one change record. A tracked brand renamed keeps its hits, and nothing is worked out again.
- **Domains:** a domain is added by its name, such as `example.com`, and its pattern is set in a simple mode: the whole domain and its subdomains, which is the default; the domain only, with or without www; or only under a path. **Advanced** shows and edits the pattern as the regular expression, and a pattern that the simple mode can't show is shown there as "Custom pattern". In both, a box tests a web address against the pattern, such as "https://shop.example.com/offer counts as a citation of Example Ltd". A domain's name can't be changed: remove it and add another.
- **Questions:** a question can be added, paused and resumed, archived with **Archive**, and brought back with **Bring back**, as the same question, with its answers and new days to be asked on. The archived questions are listed apart, folded away. Beside each question, its group in each grouping is chosen.
- **Corrections:** a changed text asks whether it is a **Small correction (same question)**, which keeps the question with its answers and its days, or a **New question**, which archives the old question with its answers and puts a new one in its place, with its groups and its status. A correction is chosen for you only where nothing but capitals and punctuation changed. Choosing one where at most two words differ, by a letter each, or by two in a word of eight letters or more, shows an orange warning, and where more changed, such as a word added, a red warning and a box, "I know this is more than a correction", which must be ticked. A correction's change record gives the text before and after, and an answer from before it shows in the side sheet how its question was asked.
- **Groupings:** groupings and their groups can be added, renamed and removed. A grouping or a group renamed keeps its questions, and nothing is worked out again. A grouping keeps at least one group.

### The settings file

Beside Settings, the organisation's settings can be written in a TOML file, a settings file, kept in the folder of settings files, `settings/` unless `AI_VISIBILITY_SETTINGS` names another, which Git ignores, and imported with the `import` command, as [The commands](#the-commands) shows. `settings` writes the settings out as such a file. An import sets the settings to what its file says, so it overwrites what was changed in Settings wherever the file says otherwise: write the settings out with `settings` before you change a file. [`settings.example.toml`](settings.example.toml) shows every setting, with a comment on each. Every string is in quotes.

| Part | Holds |
| --- | --- |
| `[organisation]` | The slug, a short name of the organisation's own, such as `"acme"`, which the import checks; the name; the time zone, such as `"Europe/London"`; the endings, such as `["s"]`, which can be left out; and the measurement start, such as `"2027-01-01"`, which can be left out |
| `[schedule]` | How many times a week every question is put to every provider, from 1 to 7, and the time of day the runs start, such as `"06:00"` |
| `[[providers]]` | One for each provider, `claude`, `chatgpt` or `gemini`: whether it is switched on, the model, the effort, whether web search is on, the country as a code of two capital letters, which can be left out, and the longest answer in tokens |
| `[[groupings]]` | One for each grouping, with its name and its groups |
| `[[tracked_brands]]` | One for each tracked brand, with its name and its name variants. The own brand is marked with `own = true`. A brand's domains follow it, each in a `[[tracked_brands.domains]]` with an optional pattern |
| `[[questions]]` | One for each question, with its text, its groups, and `paused = true` if it is not to be asked for a while |

- **Ids are optional.** A tracked brand, a grouping and a group may have an `id`, which `settings` writes, such as `id = "…"` in a `[[tracked_brands]]`, and a group in a grouping's `groups` as `{ id = "…", name = "Leeds" }`. With an id, the item is that one, under whatever name the file gives it, so a new name renames it, with one change record, and it keeps its hits and its questions. Without one, the item is known by its name, and a new name makes a new item. A file with an id that the installation doesn't know, as from another installation, or that is another kind of item's, is refused.
- **A question is known by its text.** Spaces at either end do not count, but any other change makes it a new question. A correction is made in Settings, where its warnings are shown. A question left out of the file is archived: it is no longer asked, but stays in the database with its answers, and if it comes back word for word it is the same question again.
- **Groups are declared.** A question names its groups, at most one of each grouping, and a group that no grouping declares is an error, not a new group. A group's name is therefore unique across all the groupings.
- **One own brand.** Exactly one tracked brand is the own brand.
- **Every brand can have domains.** The own brand and each competitor alike can have domains, and a domain may be given under more than one brand, so that an address that points to it is a citation of each. A domain given without a pattern gets one that covers the domain and all its subdomains. The import checks that a pattern compiles, and the analysis matches it against the addresses in each answer, ignoring upper and lower case, as [What it measures](#what-it-measures) describes.
- **The order counts.** The tool lists the providers, the groupings and their groups, the tracked brands and the questions in the order the file gives them, with the own brand first. An order alone changes nothing that is measured, so a file that only reorders them makes no change record.
- **The endings are letters.** Each ending is one or more letters, given once, whatever its case, and they go with every name variant of every tracked brand. Left out, they are the genitive s, `["s"]`; `[]` gives none. An irregular form of a name goes in as a name variant of its own.
- **The measurement start is a day.** It is the first day whose answers count in the metrics, written as `"YYYY-MM-DD"` and meaning that day in the organisation's time zone. The answers from before it, such as those collected while the settings were being tried out, are kept but count in no metric, so the start can be moved, or removed to count every answer again. Left out, every answer counts.
- **A provider left out is switched off.** It keeps its settings and its answers, as one switched off in the file does.
- **Each question has days of the week of its own.** A save of the settings, in Settings or by an import, gives each question as many days as the times a week, spaced as evenly as seven days allow, and the question keeps them, so that every 28-day window holds the same number of answers for every question and provider. A new question goes where the busiest day gets as few questions as possible, on the days with the fewest. A paused question keeps its days; an archived one that comes back gets new ones. When the times a week change, every question's days are worked out again.

`import <file>` does this:

1. It checks the whole file. A file with errors is refused with every error and where it is, such as `questions[3].groups` for the groups of the third question, and nothing is changed. A key of 0.2.0 is such an error, which names the key that replaced it: `[[tracked_companies]]` is now `[[tracked_brands]]`, and a provider's `location` is now `country`. So is an id that the installation doesn't know, which the error names.
2. It checks the file's slug. The first import creates the organisation, unless the set-up has, and a later one updates it. A file with another slug is refused, and nothing is changed, with an error that names the organisation the installation holds, such as "This installation holds Example Ltd (example). The file is for demo. An installation holds one organisation."
3. It prints what it is about to change, and then applies every change at once, in one transaction, with the same checks, change records and recalculation as a save in Settings.
4. It saves each change that can affect the metrics with its date, as a change record made by the import: questions added, paused, resumed, archived, brought back or moved between groups; groupings and groups, also renamed; tracked brands, also renamed or made the own brand, and their name variants; any brand's domains and patterns; the endings; the measurement start; the schedule and the time zone; and a provider's model, effort, web search, country, longest answer and being switched on or off. It stores the order the file gives, and a provider or a question left out of the file comes after those it gives. A file with no changes changes nothing, and one that only reorders the settings stores the new order and says so.
5. When the changes affect what counts as a hit, it works out the hits of every stored answer again in the same transaction, and prints how many answers held a mention and a citation of each tracked brand before and after, as [Keeping the metrics comparable](#keeping-the-metrics-comparable) describes.
6. It prints how many calls a month the settings give: the active questions, times the providers switched on, times the times a week, times 52 weeks over 12 months, rounded, as Settings shows them.

The runs read the settings from the database alone, so a broken file, or one not yet imported, never stops the collection.

### Runs and calls

The worker starts the organisation's scheduled run once a day, when the time of day has come in the organisation's time zone, also across a change to or from summer time. The run puts every active question whose days include the day to every provider switched on. The worker looks for runs that are due every minute, so a time of day as late as 23:59 works, and at once when it is back after being down, so a run missed while it was down starts then, on the same day. A day that has passed is never made up. The database holds at most one scheduled run a day.

`run`, like **Start a run** in Status, starts a run by hand: it puts every active question to every provider switched on, once, and its answers count like any others. Paused and archived questions, and providers switched off, are left out. A run by hand neither replaces nor stops the day's scheduled run.

- **Calls:** each question put to a provider is a call. It keeps the question's text as it was when the run made it, and asks that text, so that an answer from before a correction shows how its question was asked. It waits in its provider's queue until the worker makes it, and the worker makes no more calls to a provider at once than that provider allows. The worker must be running for a run to make progress.
- **Answers:** a call that succeeds stores its answer: the text, the source references in order, the model asked for and the model that answered, the settings it was asked with, the reason it ended, its use of tokens and searches, its times and every raw response the provider gave. The database refuses to change or remove an answer once it is stored.
- **Failures:** an error from the provider's API, an attempt that takes more than ten minutes, an answer with no text, or an attempt whose answer cannot be stored is a failure. An answer cut off at its length limit, or a refusal, is an answer, stored with the reason it ended, even when a refusal comes with no text.
- **Retries:** a call that fails with an error worth retrying, such as a rate limit, an overloaded provider or a server error, is tried again, up to five attempts in all, after pauses of 8, 16, 32 and 64 minutes, so that the last attempt comes two hours after the first. An error that retrying cannot mend, such as a refused key or an unknown model, fails the call at once. Each call records its number of attempts and its last error.
- **Failed calls:** a call that fails its last attempt is marked failed, stores no answer, and is logged by the worker to standard output. It counts in no metric, and is never made up on another day.
- **A stopped worker:** an attempt cut short because the worker stopped is a failure worth retrying, and the call is tried again after the pause, once the worker is back. So is an attempt that a worker which crashed left unfinished; the worker notices it fifteen minutes after the attempt began. Every call ends done or failed.
- **Complete:** a run is complete when none of its calls is still waiting, whether for its first attempt or for a retry.
- **A new model:** when a provider reports another model than it did before, the worker saves the change with its date, as a change record made by the provider.
- **Times:** every time is stored in UTC. A run belongs to the day it starts on in the organisation's time zone.
- **Analysis:** soon after a call stores its answer, the worker finds the hits in it, in a step of its own that the call never waits for. An analysis that fails leaves the call done and the answer stored, is logged, and is tried again within a minute. When the worker starts, it analyses every answer that has no analysis, such as those stored before the analysis existed, and every answer analysed by an older version of the rules, a few hundred at a time, while the calls go on.

`status` prints:

- the organisation's ten latest runs, newest first: when each started, in the organisation's time zone; whether it was started by hand or by the schedule; whether it is running or complete; and how many of its calls succeeded, failed or are still waiting;
- the calls that failed in those runs, each with its question, its provider, its number of attempts and its last error. A call waiting for a retry has not failed;
- how many of the organisation's answers await analysis, and while the analysis keeps failing, its latest error and when it came;
- the month's use per provider, the month being the organisation's: the calls of the month's runs, and the input tokens, output tokens and searches they used in all their attempts, also those that failed, as the providers charge for them.

Status shows the same in the interface, for the runs of the last 14 days, as [Status](#status) describes.

### Printing the metrics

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

### How the providers are asked

Each provider is asked through its API, with its own web search, and the settings decide the model, the effort, whether web search is on, the country and the longest answer.

- **Claude** is asked through Anthropic's API, with the API key in the environment variable `AI_VISIBILITY_CLAUDE_API_KEY`. The web search acts from the country where one is set. The effort is one of `low`, `medium`, `high`, `xhigh` and `max`, as far as the model takes it, and the longest answer is at most 128,000 tokens; Settings and the import refuse other settings. A turn that Claude pauses in the middle of searching is continued, up to five times. One still paused after that is a failure worth retrying, so that no answer is stored half-finished. Its source references are the sources its answer cites, in the order it first cites them, each once; the search results it read but did not cite are in the raw responses.
- **ChatGPT** is asked through OpenAI's Responses API, with the API key in the environment variable `AI_VISIBILITY_CHATGPT_API_KEY`. The web search acts from the country where one is set. The effort is one of `none`, `minimal`, `low`, `medium`, `high`, `xhigh` and `max`, as far as the model takes it. ChatGPT does not search with `minimal`, so that effort needs web search off. The longest answer is at least 16 tokens. Settings and the import refuse other settings. OpenAI is told to keep no copy of the responses. The reason an answer ended is OpenAI's own for an answer cut short, such as `max_output_tokens`, and otherwise the response's status, `completed`. Its source references are the sources its answer cites, in the order it first cites them, each once, with their addresses as ChatGPT gives them. The pages it searched but did not cite are in the raw responses.
- **Gemini** is asked through Google's Gemini API, with the API key in the environment variable `AI_VISIBILITY_GEMINI_API_KEY`. Its web search is Google Search. It takes no country, since its web search cannot be told one, so its card has no country, and the import refuses one. The effort is Gemini's thinking level, one of `minimal`, `low`, `medium`, `high` and `xhigh`, as far as the model takes it; Settings and the import refuse others. The model that answered is the one the response names, which may be newer than the model asked for. An answer that Gemini gives in several requests, each continuing the one before, keeps every raw response. Its source references are the sources its answer cites, in the order it first cites them, each once. Each is a redirect of Google's own, with the site's domain as its title. Google's redirects stop working after a while, so the call follows each one before the answer is stored, and stores the address it led to beside it. Only Google's redirects are followed, never the sites they lead to, and each gets ten seconds. One that fails, takes longer or loops is kept as it is, marked as not followed, and the answer is stored all the same. Two redirects that lead to the same page are both kept. The sources it found but did not cite are in the raw responses. A failure because the prepaid credits have run out is not retried.

The tool reads each key from its own variable, never from the providers' usual ones, such as `ANTHROPIC_API_KEY` and `OPENAI_API_KEY`, or else uses the key entered in Settings. A call whose key was entered in Settings but can't be read, since the key secret has changed or is missing, fails with an error that says so, and one with no key at all with "No API key is set: enter one in Settings, or set the environment variable …".

### Checking the providers

`check` makes one short call to each provider switched on, with the organisation's settings for it and its key, looked up as a call looks it up, to test the key, the model and the web search before a measurement starts. Saving a provider in Settings makes the same call first, as [Editing the settings](#editing-the-settings) describes. It asks for one of the day's news stories, so that a provider with web search searches, and prints for each provider the model that answered, whether it searched, its source references, with where each of the provider's redirects led, and the reason it ended, or why the call failed and whether a later attempt may succeed. It stores nothing, and fails if any call failed. Each call is paid for like any other.

`check --save <folder>` also writes each call's HTTP requests and responses to a file of its own, `<folder>/<provider>.json`, for recording test data. The requests are saved with no headers, the responses with only the headers that say nothing about the account, a redirect with no body, and the key is left out wherever it turns up.

### Health

`/health` tells a monitor outside the server whether the collection is running, so that it can raise an alarm when it is not. Anyone can reach it, so its answer names no organisation. The app's log, on standard output, says which one.

It answers 200, with `The collection is running.`, when the organisation passes two checks, and every organisation does in an installation that still holds several:

- **The day's run:** the scheduled run has been made for the latest day whose time of day has come. The worker looks for runs every minute, and gets ten minutes to make a run that has become due. Until the next day's run is due, the latest day is the day before, so a run due late in the evening that is missing still counts after midnight. A run that a save of the settings makes due at once, in Settings or by an import, for a new schedule or an earlier time of day, gets ten minutes from the save, and a day that ended before the save counts for nothing.
- **Failed calls:** under 10% of the calls in its latest scheduled run failed. A call waiting for a retry has not failed. `AI_VISIBILITY_HEALTH_THRESHOLD` in the environment sets another share, in per cent, such as `5`.

Otherwise it answers 503, with a line for each reason, such as `The day’s scheduled run is missing for 1 organisation.` It also answers 503 when the database cannot be reached, and when `AI_VISIBILITY_HEALTH_THRESHOLD` is not a number of per cent over 0 and at most 100.

`/health` ignores the destinations. A receiver that fails is the organisation's, so it sets off no alarm of whoever runs the tool: the tool warns its users instead, as [Destinations](#destinations) describes.

### Keeping the metrics comparable

Keep the model and the settings fixed for as long as you want to compare the metrics, since a new model answers differently. Every change to the settings that can affect the metrics, such as the questions, the name variants, the schedule, a model or its web search, is saved with its date, and who made it, as a change record, so that a report can state it. A provider that replaces its model without saying so is noticed too, since every answer stores the model that gave it.

When the tracked brands, their name variants, the endings, or any brand's domains or their patterns change, a save of the settings, in Settings or by `import`, works out the hits of every stored answer again, back to the first, once however many such changes it saves. It does so in the same transaction as it writes the settings, so the settings and the hits never disagree, and a failure leaves both as they were. Settings then shows, and the import prints, for each tracked brand, the own brand first, how many answers mentioned it and how many cited its domains, before and after, so that you see at once what a new name variant or pattern does; a brand new in the save has no number before. Renaming a tracked brand, or making a competitor the own brand, works nothing out again, and nor does a change to the questions, the groupings, the schedule or the providers alone. A question reworded as a new question cannot take its old answers with it: they were given to other words, and stay with the old question, which is archived. With many answers, working them out again takes a while. The collection goes on meanwhile: a call that ends stores its answer, and a run that falls due starts, though with the questions and providers from before the save. The answers that come in are analysed once the save is done, by the settings it wrote, and the check of whether a provider has replaced its model, which each answer gets, is made then too, apart from the calls, which never wait for it. Restarting the worker meanwhile is as safe as at any other time.

A release that changes the rules for a hit has the worker work out the hits of every answer again by itself, as it starts after the upgrade, a few hundred answers at a time. Until it is done, `status` shows how many answers await analysis, and `metrics` says how many in the period do, since those count in no value.

The answers collected while the settings were still being tried out can be kept out of every metric with a measurement start, as [Setting it up](#setting-it-up) describes. Setting, moving or removing it is saved as a change record too.

A change to the daily counts of a day already delivered, or to the hits of its answers, sends the day again, as a revision, to the destinations that get revisions, so that their stores agree with the Overview, as [Destinations](#destinations) describes.

### Roles

- **Administrator:** does everything: the providers and their keys, the questions, the tracked brands, the schedule and the users, in Settings, the runs and the use, in Status, and the destinations, in Destinations.
- **Integrator:** sees and does all that an observer does, and also connects, changes and removes the destinations, in Destinations, sees their secrets and makes new ones, and has everything sent again from a day, but changes nothing else, and sees neither the settings, Status nor the API keys. It is the role of whoever connects the organisation's store, such as a technician at the organisation or a consultant it hires, as [ADR 0005](docs/adr/0005-let-an-integrator-connect-the-destinations.md) records.
- **Observer:** sees all results, filters them, reads the answers, downloads and prints. An observer changes nothing, and sees neither the settings, Status, Destinations, the API keys nor the destinations' secrets, but sees the warning about a destination that fails, since the store is the organisation's.

The user menu shows each user's role. Only administrators see the Settings tab and the Status tab, and only administrators and integrators the Destinations tab. The server refuses anyone else who asks for their addresses, or sends them a form, with 403, so that access never rests on a hidden link.

### Views

| View | Shows |
| --- | --- |
| Overview | The own brand's exposure rate, mention rate and citation rate for a period, compared with a year earlier or with the previous period: in cards, in charts of the daily values with any competitor's curve a click away, and in tables by question, brand, provider and group, with the answers behind every count, and a Download menu of the exports |
| Settings | The organisation with its endings and measurement start, the schedule with the calls a month, the providers with their keys, the tracked brands with their name variants and domains, the questions, with the archived questions apart, the groupings, and the users, every section but Users changed as one draft, as [Editing the settings](#editing-the-settings) describes. For administrators only |
| Status | The runs and the failed calls of the last 14 days, the analysis, this month's use of calls, tokens and searches per provider, every change record with who made it, and a button that starts a run by hand, as [Status](#status) describes. For administrators only |
| Destinations | The destinations, each with its address and choices, how far it has got, and whether it is failing, with its latest error. They are added, changed, switched off and on, tested, sent everything again from a day and removed here, each at once, outside Settings' draft, as [Destinations](#destinations) describes. For administrators and integrators |

### The Overview

The Overview is the tool's first page, the same for every user. It works out everything it shows from the answers when it is asked for, so it is always up to date.

- **The filter bar,** at the top, chooses what the page shows. Wider than a phone, it stays at the top as the page scrolls, and what gets the focus or is scrolled to comes out below it. The period is chosen by its first and last day, up to yesterday, or from presets: the last 28 or 90 days, the default being 90, this or last quarter, the year to date, or the last 12 months. The comparison is the same dates a year earlier, the previous period or none. Until you choose it, the fallback does, and a line says why. A menu of the providers, and a menu of the questions, by their groups or one question alone, narrow every figure on the page, and a chip for each choice removes it.
- **The address** keeps every choice, so a view can be bookmarked, or sent to anyone who can sign in.
- **The cards** give the own brand's exposure rate, mention rate and citation rate, each with its margin of error, its basis and the change. A clear rise is bold and blue, a clear fall bold and orange, and a change that is not clear is grey and in parentheses. A tooltip gives the interval, and the comparison's days, value and basis.
- **Over time** draws each metric's daily values, the share of the answers in the 28 days up to each day, with the margin of error as a band and the comparison as a dashed curve, and marks the change records on their days, in the reader's language. The legend adds any competitor's curve, up to seven at once. Each chart can be read by keyboard, a day at a time, and shown as a table.
- **Breakdown** gives the period's values in tables, by question, by brand, by provider and by group, in the metric chosen, and each sorts by any column. The brand table holds every tracked brand, with the own brand first, so that it compares directly with the competitors, and the provider table names the models that answered.
- **The answers behind a count.** Every count of answers on the cards and in the tables, the basis among them, opens exactly the answers it counts in a side sheet, newest first. An answer opens in place, formatted as the provider's app would show it or as raw text, with its mentions and citations marked, the own brand's apart from the competitors', and with the model, the settings it was asked with, how it ended and its source references. An answer from before a correction of its question shows how the question was asked, "Asked as: …". HTML in an answer shows as text, and nothing in an answer runs.
- **Download,** beside Print, gives the answers, the figures and the daily counts of the period, the comparison and the filters that the page shows, each as CSV, Excel or JSON, as [Export](#export) describes.
- **Notes** say how many answers in the period await analysis, and list the period's change records. While the settings lack a provider switched on with an API key, the own brand, an active question or the schedule, a note lists what is missing, with a link to Settings for an administrator, and tells an observer or an integrator that an administrator must finish the settings; the printed report leaves it out. The foot of the page says that the tool measures what the providers' APIs answer.

### Status

Status, a tab after Settings that only administrators see, shows whether the collection works, with no shell on the server. Its times are in the organisation's time zone, and while a run is going, it updates itself every ten seconds.

- **Runs:** the runs of the last 14 days, newest first, each with when it started, whether by the schedule or by hand, whether it is running or complete, and its calls done, failed and waiting.
- **Failed calls:** the calls of those runs that failed, each with its provider, its question, its number of attempts and its latest error. A call waiting for a retry has not failed.
- **Analysis:** how many answers await analysis, and while the analysis keeps failing, when it last failed and why.
- **Use:** this month's use per provider, the month being the organisation's: the calls, their attempts, the tokens in and out and the searches, which is what the providers charge for.
- **Change records:** every change record, newest first, in the reader's language, with when it was made, its kind and who made it: a user, by name, the import, or the provider, for a model it reported. Those stored before release 0.4.0 keep their English words and name no one. A filter narrows them to one kind, and they come 50 at a time, with a button that shows more. The address keeps both.
- **Start a run** starts a run by hand, as `run` does, after a dialog that gives the number of calls, such as "24 questions × 3 providers = 72 calls". The app puts the run's calls on the worker's queue, and the worker makes them. With no active question or no provider switched on, the button says why it can't start.

`status` prints the same in the shell, for the ten latest runs, as [Runs and calls](#runs-and-calls) describes.

### Export

The organisation's data, raw and processed, leaves the tool in three ways:

- **As files,** the exports, which any user downloads from the Overview, and which `export` writes on the server, as this section describes.
- **To destinations,** a day at a time, signed, where receivers write them to stores of the organisation's own, as [Destinations](#destinations) describes.
- **In full,** as a backup of the database, as [Backups](#backups) describes. Since an installation holds one organisation, the backup holds everything collected for it, so that someone else can take over the measurement.

The providers' raw responses stay in the database, and leave it only with a backup.

**Download,** beside Print on the Overview, gives three files of the period, the comparison and the filters that the Overview shows, whatever its tabs, its metric and its curves show at the moment. The period ends yesterday at the latest, so that no file holds a day still being collected.

- **Answers:** a row for each answer counted, the same answers that the Overview's basis counts, oldest first. Each row gives the answer's id, so that the file can be matched with the deliveries; its day, and its time; the provider, the model asked for and the model that answered; the effort, web search, as 1 or 0, and the country; how its run was started, `schedule` or `hand`, and how it ended, such as `stop` or `length`; the question's id, its text now and the text it was asked as; the question's group in each grouping, a column per grouping; the text; the source references, one per line, each an address followed, after a space, by the address a redirect led to, where one was followed; and for each tracked brand, in the order of the settings, `mention: <name>` and `citation: <name>`, each 1 or 0, so that the answers that mention a competitor can be filtered and added up.
- **Figures:** every value that the Overview can show under its filters, in one long table with a row per value, so that it can be turned in code or a pivot table: the own brand's three metrics in total, by question, by provider and by group; every tracked brand's; and every tracked brand's daily value, of the 28 days up to each day of the period. Each row says what its value is of, by its `breakdown`, `total`, `brand`, `question`, `provider`, `group` or `daily`, its question, provider, grouping and group, or day, its tracked brand and its `metric`, `exposure`, `mention` or `citation`. It gives the answers with a hit, the basis, the rate and its lower and upper bounds; the comparison's kind, `year` or `previous`, and its answers with a hit, basis and rate; and the change, its lower and upper bounds, and whether it is clear, as 1 or 0. Rates are shares between 0 and 1, and the change and its bounds are differences of them, between −1 and 1, in the same unit, such as 0.02 for a rate that rose from 2% to 4%, which the Overview gives as 2 percentage points. The comparison is the Overview's, the one chosen or the fallback.
- **Daily counts:** for each day, provider and question with answers counted, a row for each tracked brand, also one with no hit, with the question's id and text, its group in each grouping, the tracked brand's id and name, whether it is the own brand, as 1 or 0, the number of answers counted, and how many of them mention, cite and expose the brand. Unlike the metric values, they add up to any period, provider, question or group, and the rates worked out from their sums equal the Overview's, since they count the same answers, from the measurement start and with a current analysis.

Each file comes in three formats, named for the organisation, the file and the period, such as `example-daily-counts-2026-09-01-to-2026-11-30.csv`:

- **CSV** follows RFC 4180, with commas between columns, a point for decimals, CRLF line endings, UTF-8, headings in English, days as `YYYY-MM-DD` and times in UTC, as ISO 8601. It is the same whoever downloads it, in whatever language, so that code can rely on it.
- **Excel** has the table on its first sheet, with its headings in the reader's language, the numbers as numbers, the rates, the change and its bounds as percentages, the days as dates and the answers' times in the organisation's time zone, which their heading names, such as `time (Europe/London)`, so that a spreadsheet in any language shows them right, a Swedish one with a decimal comma. Its second sheet, About this file, says what the file holds: the organisation, the file, the period, the comparison, the filters, the time zone and when it was made. A text longer than the 32,767 characters that a cell holds is cut, and ends with `[…]`, and the second sheet says how many were. A table with more rows than a sheet holds, 1,048,575 after the headings, is refused, with a message that says to choose a shorter period, or CSV.
- **JSON** is one document, with keys in English. At its top it says what it holds: the format's version, 1, the organisation, the file, the period, the comparison, the filters, when it was made, in UTC, and the columns, each by its name, the CSV file's heading, with what it holds. The rows follow, one per line, each an object keyed by the columns' names. Each answer also holds its hits in detail, which CSV and Excel leave out: a mention with its tracked brand and the name variant found, and a citation with its tracked brand, its domain and the address.

CSV and JSON are streamed, a page of rows at a time, so a download of years starts at once and takes the server little memory. An Excel file is made whole, in memory, before it is sent, so a message says that it is being made meanwhile; for a very large file, choose CSV or JSON. The menu can be used with the keyboard, and isn't printed.

`export` writes the same files to standard output, so that a script on the server can fetch them. Run it with `-T`, so that Compose gives it no terminal, and send what it writes to a file on the host:

```bash
docker compose exec -T worker node src/worker/cli.ts export daily-counts --from 2027-01-01 --to 2027-03-31 --group Leeds > daily-counts.csv
```

- **The file** comes first: `answers`, `figures` or `daily-counts`.
- **The period** is the Overview's default, the last 90 days up to yesterday, from the first day with answers where that is later. `--from` and `--to`, as `YYYY-MM-DD`, replace its first and last day with the days they give, as they are, also where there are no answers, so that a script gets the days it asks for. The period ends yesterday at the latest, as a download's does, so that no file holds a day still being collected.
- **The comparison:** `--compare year|previous|none`, the fallback by default, as `metrics` takes it.
- **The filters:** `--provider <name>` and `--group <name>`, each as often as needed, as `metrics` takes them, or `--question <id>`, with a question's id as the files give it, in their column `question id`, in place of the groups, as on the Overview.
- **The format:** `--format csv|xlsx|json`, CSV by default. Its headings are in English, in Excel too.

It writes the same file as a download for the same period, comparison and filters. It refuses to write Excel to a terminal, and says to send it to a file instead. It refuses a provider that the tool can't ask, a group or question that the organisation doesn't have, `--question` with `--group`, a `--to` of today or later, a period that ends before it begins and a table with more rows than an Excel sheet holds, each with a message that says why.

### Destinations

A destination is an address on the internet, outside the tool, that the tool delivers the organisation's data to, a day at a time. A receiver at that address takes the deliveries and writes them to a store of the organisation's own, such as a data warehouse, as [Destinations and receivers](#destinations-and-receivers) describes for whoever writes one. The tool's own database still holds everything, and the store gets copies.

Destinations, a tab that administrators and integrators see, connects them. Each change there takes effect at once, outside Settings' draft, and makes no change record, since it can't affect the metrics, and neither the settings file nor `settings` holds a destination.

- **Add destination** takes a name, which no other destination has, in any case, and the receiver's address, which must begin with `https://`, hold no user name or password, and lead to the internet: its host must resolve to public addresses only, never to the server's own network or to addresses kept for other uses. The address is checked when it is saved and again at each delivery, and a delivery goes to the addresses that the check found, so that a name that later resolves elsewhere is still refused. `AI_VISIBILITY_ALLOW_PRIVATE_DESTINATIONS` allows `http://` and private addresses, as [The environment](#the-environment) says.
- **The first day** is today, which is preselected, a day of your choice, no earlier than the first day with an answer, or the first day with an answer. The destination gets every complete day from it, oldest first, so that a store that can hold only so much gets only what it needs.
- **Deliver the answers,** on by default, sends each day's answers with their hits beside its daily counts. Leave them out for a store that holds only the counts.
- **Send revisions,** which is preselected, sends a day already delivered again when it changes, such as after a new name variant, so that the store agrees with the Overview. **Keep what was delivered** delivers each day once, so that the store shows what held when the data came in.
- **The secret** signs every delivery by the Standard Webhooks specification, so that the receiver can tell that it comes from the tool. The tool makes it, as `whsec_` and 32 random bytes in base64, and shows it once the destination is added. **Show the secret** shows it again, and **Make a new secret**, after a confirmation, replaces it at once, so that the receiver must be given the new one, and a failing delivery is tried with it at the next minute. It is stored encrypted with the key secret, and never printed or logged. Without the key secret, **Add destination** is disabled, and the view says that whoever runs the server must set it. A secret that can't be read, as after the key secret changed, needs a new one, and until it gets one, each delivery fails with an error that says so.
- **Send a test delivery** sends a delivery of the kind `test`, which holds no data, signed as any delivery is, to the address and with the secret as saved, or, from the dialog that changes a destination, to the address as entered, and shows the receiver's status, or the network's error, and how long it took. A destination can be saved before its receiver works, so that the two can be set up in either order.
- **The switch** switches a destination off, so that it gets nothing while its receiver is mended, and on again, when it goes on where it stopped, and a failing delivery is tried again at the next minute.
- **Change** changes a destination's name, address and choices, and it keeps its progress, so that a receiver that moves goes on where it was. A new address has a failing delivery tried again at the next minute.
- **Send everything again from a day** sets the destination's progress back to a day you choose, no earlier than the first day with an answer and no later than its next day to deliver, and every day from it is delivered again, oldest first. It fills a store that was lost, or one that wants the revisions it kept out. It can't start after the next day to deliver, which a failing destination holds where it is, since the days after it have not been sent.
- **Remove,** after a confirmation, sends the destination nothing more. What its store holds stays there.

Each destination's card shows its address, its first day and its choices, whether it is switched on, the last day delivered, how many days wait, when it last delivered, and who changed it last, and when.

**The deliveries.** A day is delivered once it is complete: it has passed in the organisation's time zone, all its runs have ended and all its answers are analysed, which is usually soon after midnight. So a store never holds half a day. A delivery holds the day's daily counts, the tracked brands, groupings and questions they refer to, the day's change records, and, unless the destination leaves them out, every answer of the day, counted or not, with its hits. A day with no answers is delivered too, so that the receiver knows that the day is done. The providers' raw responses and the failed calls are never delivered. A destination gets one delivery at a time, and no destination's deliveries wait for another's or hold up the collection: destinations catching up on many days take turns.

**Revisions.** When the daily counts of a day already delivered change, or the hits of its answers, for a destination that gets them, the destination gets the day again, as a revision, unless it keeps what was delivered. That happens after a new name variant or ending, a removed tracked brand or domain, a changed pattern, a moved measurement start, or a release that changes the rules for a hit. Only the days that changed go again, oldest first, after any complete day not yet delivered. A revision says what caused it: the change records behind it, or a new version of the rules. A tracked brand, grouping or group renamed sends no revision, since a delivery knows them by their ids, and the next delivery carries the new name.

**When a receiver fails.** A receiver takes a delivery by answering with a status of 2xx within 30 seconds. Any other status, a redirect among them, since a delivery follows none, no answer within 30 seconds, or a network error fails the delivery, as do a secret that can't be read and an address that no longer passes the check. The same delivery, with the same id and the same content as at first, is then tried again after 1, 2, 4… minutes, never more than an hour apart, for as long as it fails, and the destination gets nothing else meanwhile, so that no day is skipped and its store fills the gap in order once the receiver works again; a change made meanwhile follows as a revision, unless the destination keeps what was delivered. A new address, a new secret or switching the destination off and on has it tried again at the next minute. The card then says that the destination is failing, since when, and its latest error: the receiver's status, or the network's error, never what the receiver answered. While a destination switched on has failed for an hour or more, every page shows a warning at its top to every user, observers too, since the store is the organisation's: it names the destination, says since when, and says that the data is waiting and nothing is lost, and for administrators and integrators it links to Destinations. It goes once a delivery succeeds, or the destination is switched off, since a destination switched off gives no warning, and it isn't printed.

### Printing

Every page prints from the browser, which can also save it as a PDF. It prints on A4, upright, on white and in the light theme whatever theme is chosen, with the tool's own header and footer on every page, the page number in the corner, and none of the page's controls, such as the filter bar, the buttons, the menus and the tabs, nor the warning about a destination that fails. A table breaks only between its rows, keeps at least three rows on each page, and repeats its header. Settings prints each field as a line with its value, and an API key only as where it comes from or by its last four characters. Destinations prints each destination as its card shows it, never with its secret.

The Overview prints as a report that stands on its own. **Print**, beside its heading, first shows its pages in a preview, whose own Print prints them: the filters it shows, the cards, the charts, every table in the metric and sort shown, the period's change records, and a short guide to reading it.

**Switch off the browser's own headers and footers.** Chrome and Edge leave them out by themselves. Firefox and Safari add lines of their own, such as the page's title, address and date, unless they are switched off in the print dialog: "Headers and footers" in Firefox, and "Print headers and footers" in Safari. The print preview reminds you of it in those browsers.

## Frequently asked questions (FAQ)

#### Why do the answers differ from what I get in ChatGPT?

The tool asks through the API, and the app adds instructions, memory and personalisation of its own, so the two do not always give the same answer or name the same brands. The tool measures what the API answers, asked the same way every time, which is what makes the metrics comparable over time.

#### Why is the margin of error so wide?

Few answers lie behind the value. A mention rate of 25% from 20 answers could as well be anything from 11% to 47%; from 200 answers, it lies between about 20% and 31%. More questions in a group, or more calls a week, narrow the interval, at a higher cost.

#### Does a link to my website count as a mention?

Not the link itself, but its text can. A link to your website is a citation, and is counted in the citation rate. A mention is your brand's name in the text of the answer, with or without one of the endings: a name inside a web address, a link's target or an email address does not count, but the text of a link does, unless it is itself a web address. So `[Examples tjänster](https://example.com)` is a mention of Example, and a citation if example.com is your domain, while `([example.com](https://example.com/page))` is a citation alone, unless Example.com is one of your name variants.

#### What happens to old metrics when I add a name variant?

They change. Hits are worked out from the stored answers, so saving a new name variant, in Settings or with `import`, looks for it in every answer the tool has gathered, back to the first, and so does saving a new ending, a new tracked brand or a new domain or pattern. Settings shows, and the import prints, how many answers mentioned and cited each tracked brand before and after, and the change is saved as a change record, so that a report can state it.

#### Can I put a misspelt question right without losing its answers?

Yes, in Settings. Change its text, and choose **Small correction (same question)**: the question keeps its answers and its days, and the change record gives the text before and after. A warning shows when a correction changes more than a letter or two, since a change that alters what is asked makes a new question, whose answers can't be compared with the old ones: choose **New question** for it, and the old question is archived with its answers. A settings file knows a question by its text alone, so a changed text there is always a new question.

#### Why not let a language model find the mentions?

Text matching is repeatable and cheap: the same answer always gives the same hits, and checking an answer costs nothing. The price is that it judges no tone and understands no paraphrase, as [Limitations](#limitations) says.

#### Can someone follow the results without being able to change anything?

Yes. Give them the observer role, as [Users](#users) describes. They see every result and every answer, download the exports and print the Overview, but change nothing and see neither the settings nor the keys.

#### Can someone connect our data warehouse without being able to change the measurement?

Yes. Give them the integrator role, as [Users](#users) describes. They connect the destinations in Destinations, with the help of [Destinations and receivers](#destinations-and-receivers), and see what an observer sees, but change nothing else, and see neither the settings nor the keys.

#### Where is my data, and can I take it with me?

In your own PostgreSQL database, in the Compose project that runs the tool. Destinations you connect get copies, a day at a time. Since an installation holds one organisation, a backup of its database, made with `bin/backup`, holds everything the tool has collected for it, and can be restored elsewhere, as [Backups](#backups) describes.

## Extending

### Destinations and receivers

The tool's own database, PostgreSQL, holds everything and is written to first. A destination is an address on the internet, outside the tool, that the tool sends deliveries to, as [Destinations](#destinations) describes. A receiver is a program at that address that takes the deliveries and writes them to a store of its own, such as BigQuery or another data warehouse. The store complements the tool's database and never replaces it, since the tool reads the answers from its own.

The tool has one mechanism for destinations: deliveries of JSON, signed, and POSTed to the destination's address, that is, a webhook. The project supplies no receivers and is tied to no store. Anyone can write one, in any language, as a project of their own, as [`CONTRIBUTING.md`](CONTRIBUTING.md#receivers) says.

What a receiver can count on:

- **A whole day at a time:** each delivery holds one day of the organisation, in its time zone, once the day is complete, so that the receiver can replace the day whole.
- **In order, with none skipped:** a destination gets every day from its first day, oldest first and one delivery at a time, and nothing after a delivery that fails until its receiver takes it.
- **Signed:** each delivery is signed with the destination's own secret, by the Standard Webhooks specification, so that the receiver can tell with a ready-made library that it comes from the tool.
- **At least once, with stable ids:** each delivery has an id, and each time it is tried again it has the same id and the same body, as it was first made, so that the receiver may discard a delivery whose id it has taken already; and each answer, tracked brand, domain, grouping, group and question has an id that never changes, so that a renamed one keeps its rows.
- **Independent:** zero, one or several destinations can be connected, each with its own progress and its own retries. A destination that is down holds up neither the collection nor the other destinations.
- **The whole history:** a new destination can start from the first day with an answer, and everything can be sent again from a day.
- **Versioned:** each delivery gives the format's version, since the receivers depend on it.

#### A delivery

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

#### The kinds of delivery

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

#### Checking the signature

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

#### Replacing a day

Each delivery of a day holds the whole day, as it is when the delivery is sent, so a receiver that replaces the day whole with each one stays right, whatever its kind:

1. **In one transaction,** remove what the store holds of the organisation's day, its daily counts, change records, answers and hits, and write those of the delivery. A revision or a day sent again then takes the place of what was delivered before.
2. **Keep the settings by their ids,** and take their names and the rest from each delivery, so that a tracked brand, grouping, group or question keeps its rows when it is renamed or corrected.
3. **Keep a log of the deliveries,** with each one's id, `kind`, `day` and any `causes`, so that the store can show why its data changed.
4. **Answer with a status of 2xx within 30 seconds, once the delivery is safe with the receiver.** A 2xx tells the tool that the day is taken, and it goes on to the next. Any other status, a redirect among them, or no answer within 30 seconds, and the tool sends the same delivery again, with the same id and the same body, after 1, 2, 4… minutes, never more than an hour apart, for as long as it fails, and sends nothing else meanwhile. The tool follows no redirect, and keeps only the status of the answer, never what the receiver answered.

The id tells a delivery tried again from a new one. A delivery tried again holds the same body as the first time, the day as it was when the delivery was first made, so a receiver that has taken the id already, as its log tells it, may discard it, and answer with a 2xx all the same. A change made meanwhile, such as a name variant added, comes as a revision once the delivery is taken, where the destination gets revisions. Every new delivery, whatever its kind, still replaces its day whole. A destination's days never come two at once, but those of two destinations at the same receiver may.

#### Versions

Each delivery gives the format's version, now 1. It changes when a receiver would have to read a delivery otherwise, and the changelog says so. A receiver that gets a version it doesn't know can answer with an error status: the delivery is then tried again, with no day skipped, until the receiver has been brought up to date.

### Another provider

Each provider sits behind a common interface in the code, so that another, such as Perplexity, Grok or Qwen, can be added without changing the rest. Its adapter also declares what its card in Settings shows, such as its efforts and whether it takes a country, so Settings needs no change either. Such a change goes into the core, as described under [Contributing](#contributing).

## Development

Kntnt AI Visibility is a [SvelteKit](https://svelte.dev/docs/kit) app in TypeScript, on Node.js, with PostgreSQL as the only other service it needs. The scheduled runs and the deliveries go through a job queue kept in the same database. To work on it you need:

- Node.js 26, a long-term support release;
- [pnpm](https://pnpm.io), in the version that `packageManager` in `package.json` names;
- Docker with Compose, for PostgreSQL and the smoke test.

To start, install the packages, copy `.env.example` to `.env`, point `DATABASE_URL` in it at a PostgreSQL, such as one started with `docker run -d -e POSTGRES_PASSWORD=password -p 5432:5432 postgres:19.0-alpine`, set `BETTER_AUTH_SECRET`, and set the API keys of the providers you will ask, or the key secret, `AI_VISIBILITY_KEY_SECRET`, to enter them in Settings. Set the key secret to add destinations too, and `AI_VISIBILITY_ALLOW_PRIVATE_DESTINATIONS="true"` to deliver to a receiver on your own machine, such as at `http://localhost:8080`. `ORIGIN` is the address of `pnpm dev`, `http://localhost:5173`, which the set-up link leads to. Then:

```bash
pnpm db:migrate              # apply the migrations to the database
pnpm dev                     # start the app
pnpm worker                  # start the worker, which starts the scheduled runs, makes the calls and delivers the days
pnpm cli import <file>       # import the organisation's settings file, such as settings.example.toml
pnpm cli link                # print a set-up link to the app that pnpm dev starts
pnpm cli run                 # start a run by hand, whose calls the worker makes
pnpm cli status              # show the latest runs, the failed calls and the month's use
pnpm cli metrics             # print the metrics for the 28 days up to yesterday
pnpm cli check               # make one short call to each provider switched on
pnpm cli settings            # print the settings as a settings file
pnpm cli export answers      # print the answers of the last 90 days as CSV
```

The tests of an adapter play back HTTP responses recorded from the provider, and never call it. To record one, put a key in `.env`, import a settings file with the provider settings you need, run `pnpm cli check --save <folder>`, and copy `<folder>/<provider>.json` to `test/recordings/<provider>/<name>.json`. Check the file before you commit it: it must hold no key and nothing about the account. A response that cannot be provoked on purpose, such as a rate limit, is built by hand from the provider's documented format, and says so in its `built` field.

`pnpm lint`, `pnpm check` and `pnpm test` lint, type-check and test the code, and GitHub Actions runs them for every pull request. The tests start a PostgreSQL of their own in Docker, and each test gets a fresh, migrated database. `pnpm test:e2e` runs the browser tests, with Playwright, against the built app and a PostgreSQL of their own, as [`CONTRIBUTING.md`](CONTRIBUTING.md) describes. The analysis and the metrics are covered by automated tests, since they are the core of the tool.

`test/smoke-test.sh` tests the Compose stack as a whole, and GitHub Actions runs it for every pull request too. It builds the image under the name that `compose.yaml` runs, with a version of its own, and starts the stack from it in a Compose project of its own, as an installation runs a release. It waits for the migrations and for `/health` through Caddy, imports the example settings file in the worker's container, and prints the example organisation's metrics there with `metrics`. It runs `link`, checks that the page its set-up link leads to answers through Caddy and opens the link, sets the tool up with it, and checks that the app signs the administrator in. It runs `link` with the administrator's email, and checks the page of that password link the same way. It checks that the app and the worker run without a key secret, with Settings saying how to set one; that they start again with one, with Settings taking API keys; and that they refuse to start with one shorter than 32 characters. Then it backs the database up with `bin/backup`, restores the dump with `bin/restore` into a fresh database, and checks that it holds the same data. It sets no API key, so no provider is asked, and it removes the stack, its volumes and its image when it is done. Locally, Caddy takes the ports 18080 and 18443 on 127.0.0.1, or those in `SMOKE_TEST_HTTP_PORT` and `SMOKE_TEST_HTTPS_PORT`.

To run the code you have checked out with Compose, build the image under a version of your own, such as `docker build --tag ghcr.io/kntnt/kntnt-ai-visibility:dev .`, and set `AI_VISIBILITY_VERSION="dev"` in `.env`. Compose uses an image it already has rather than fetch one.

Each release gets a tag, `vX.Y.Z`, once `package.json` holds its version and `CHANGELOG.md` its section. When the tag is pushed, GitHub Actions builds the image for amd64 and arm64 and publishes it on GitHub's container registry as `ghcr.io/kntnt/kntnt-ai-visibility:X.Y.Z`, and nothing else: there is no `latest`. It refuses a tag that is not the version in `package.json`.

### Layout

- `src/routes/` holds the app's pages: `(tool)/` those in the frame, for users signed in, such as `settings/`, `status/` and `destinations/`, with the downloads in `download/`; `sign-in/`, `set-up/` and `set-password/` those outside it; and `health/` the `/health` that `src/lib/server/health.ts` answers. `src/hooks.server.ts` decides, at every request, whether the installation is set up and who is signed in, and `src/lib/server/app.ts` starts the app's database and Better Auth, which `src/lib/server/auth.ts` sets up. The components are in `src/lib/components/`: those of [shadcn-svelte](https://www.shadcn-svelte.com) in `ui/`, and the Overview's, Settings', Status's and Destinations' in `overview/`, `settings/`, `status/` and `destinations/`, and the page's frame, with its header and the warning about a destination that fails, in `frame/`. The texts are in `messages/`, `en.json` in British English and `sv.json` in Swedish, which Paraglide turns into code in `src/lib/paraglide/`.
- `src/lib/server/installation.ts` reads whether the installation has an administrator and how many organisations it holds, `src/lib/server/links.ts` makes and checks the links that `link` and the administrators make, `src/lib/server/set-up.ts` is the set-up that a set-up link opens, and `src/lib/server/users.ts` adds, changes and removes the users and sets the passwords that the password links choose. `src/lib/server/access.ts` refuses anyone but an administrator Settings and Status, and an observer Destinations.
- `src/lib/server/` holds the server code that the app and the worker share, such as the database schema in `db/`. It is imported as `#lib/server/…` with file extensions, and reads its configuration from `process.env`.
- `src/worker/main.ts` is the worker, which runs the background jobs apart from the app. `jobs.ts` starts the jobs on the job queue, which `queue.ts` starts: [pg-boss](https://github.com/timgit/pg-boss), kept in the same database. `migrate.ts` applies the migrations, for the `migrate` service.
- `src/worker/cli.ts` runs the commands, each in a file of its own in `src/worker/commands/`.
- `src/worker/settings/` is the settings module, which reviews and saves every change to the settings, from Settings and the import alike: `review-and-save.ts`, with the edits that name each item by its id in `edits.ts`, the rules a save checks in `checks.ts`, and its change records worked out in `changes.ts`. `file.ts` reads a settings file and `from-file.ts` turns it into edits, for `import`, and `to-file.ts` writes the settings as one, for `settings`. `test-calls.ts` makes the test calls of a save in Settings, and `missing.ts` says what the settings lack, for the Overview's note.
- `src/lib/settings/` holds Settings' draft, in `draft.svelte.ts`, and the edits each section puts in it, such as `questions.ts`, and `src/lib/server/settings-edits.ts` reads the edits the browser sends. `src/lib/correction-rule.ts` is the rule that tells a correction from a new question, `src/lib/domain-patterns.ts` turns a domain's simple mode into a pattern and back, and `src/lib/calls-a-month.ts` works out the calls a month.
- `src/worker/keys.ts` encrypts, decrypts and looks up the API keys, with the key secret.
- `src/lib/change-records.ts` puts the change records into words, in the reader's language, with days, numbers and countries as it writes them, or in English for the commands, with them as stored, and `src/lib/server/change-records.ts` writes them, with who made them. `src/lib/server/status.ts` holds the queries that Status and `status` share.
- `src/worker/planner.ts` starts the scheduled runs that are due, `src/worker/runs.ts` starts a run with its calls, and `src/worker/calls.ts` makes a call and stores its answer. `src/worker/settings/days.ts` works out the days of the week each question is asked on.
- `src/lib/analysis/` is the analysis, which finds the hits in an answer by the rules for a hit. It is pure, with no database and no clock, so that the worker and the app can share it, and `rulesVersion` names the version of the rules. `src/lib/server/hits.ts` writes the hits it finds, and `src/worker/analysis.ts` is the worker's job that analyses the answers awaiting analysis.
- `src/lib/server/metrics.ts` works out the metrics from the hits in the database, and the answers behind each figure, for `metrics`, the Overview, the exports and the deliveries, with the margins of error from `src/lib/server/intervals.ts`. It also gives the daily counts and the answers counted, in pages, for the exports and the deliveries. `src/lib/overview/` reads the Overview's choices from its address and shapes what it shows, `src/lib/server/overview.ts` asks the metrics for it, and `src/lib/server/answer-text.ts` renders an answer's text with its hits marked.
- `src/lib/server/exports.ts` is the export module, which gives each file of the exports as what it holds, its columns and its rows, in pages, for the downloads and `export`, and the writers in `src/lib/server/writers/` turn it into CSV, Excel or JSON without knowing which file it is. `src/lib/exports.ts` names the files and the formats, for the Download menu too.
- `src/lib/server/destinations.ts` adds, changes, switches, tests and removes the destinations, for Destinations, sends everything again from a day, and gives the warning about a destination that fails. `src/worker/destinations/` delivers the days: `deliveries.ts` decides when a day is complete and delivers the days, `format.ts` makes each delivery, in the format that [Destinations and receivers](#destinations-and-receivers) describes, `send.ts` signs and sends every delivery, the test delivery too, after `address.ts` has checked its address, `revisions.ts` and `digests.ts` find the days due a revision, `retries.ts` gives the pauses between the attempts, and `secret.ts` makes the secrets and encrypts them with the key secret. `src/lib/server/noted-days.ts` notes the days whose hits or daily counts may have changed.
- `src/lib/print.ts` holds what printing needs, such as the page numbers, and `src/lib/print-preview.ts` lays out the Overview's print preview with Paged.js. The print rules themselves are in `src/routes/layout.css`.
- `src/worker/providers.ts` holds the interface that every provider's adapter implements, with what each declares for its card in Settings, and names the providers the tool can ask. The adapters are in `src/worker/providers/`, one file each, such as `claude.ts`, with what they share in `http.ts`: the fetch through which they reach their provider, the saving of exchanges for `check`, the sorting of failures, and the check of the effort.
- `drizzle/` holds the migrations, which `pnpm db:generate` writes from the schema. A migration of SQL written by hand, such as the triggers that refuse to change or remove answers, is made with `pnpm db:generate --custom --name <name>`.
- `Dockerfile` builds the one image that `migrate`, `app` and `worker` run, and `compose.yaml` runs them with PostgreSQL and Caddy, which `Caddyfile` sets up.
- `bin/` holds `backup` and `restore`, which back up and restore the database from the host.
- `.github/workflows/` holds what GitHub Actions runs: `ci.yml` checks every pull request and every push to `main`, and `release.yml` publishes the image of each release.
- `test/` holds what the tests share, such as the throwaway database, and the smoke test of the Compose stack. The tests themselves sit beside the code, as `*.test.ts`, and so do the browser tests, as `*.e2e.ts`, with what they share in `test/browser/`. Tests of the collection as a whole start it with `test/collection.ts`, with a clock they set and fake providers from `test/fake-provider.ts` that give the answers and failures the test scripts. Tests of an adapter give it a fetch from `test/playback.ts`, which plays back a recording from `test/recordings/`, and the browser tests run a playback server, `test/browser/playback-server.ts`, that every app they start asks in place of the providers. Tests of the metrics store answers on the days, from the providers and to the questions they choose with `test/metrics.ts`, and analyse them with the real analysis. The tests of the deliveries, and the browser tests, send them to a fake receiver from `test/receiver.ts`, which checks their signatures as a receiver does, and the browser tests download and read the files of the exports with `test/browser/downloads.ts`. The tests of the analysis need no database: they give it answers made up in the forms the providers write.

The worker and the commands run with Node straight from the TypeScript sources, with no build step of their own.

### Technical documentation

What the first version is to do, and why, is set out in [the product requirements](docs/product-requirements.md), and how it is built in [the technical design](docs/technical-design.md). The words the project uses, in code and documents alike, are defined in [`GLOSSARY.md`](GLOSSARY.md). The code is written with [Claude Code](https://claude.com/claude-code), and the conventions it follows are in [`AGENTS.md`](AGENTS.md). [Svelte's official plugin for Claude Code](https://svelte.dev/docs/ai/mcp) gives it current documentation and checks of the Svelte code.

## Contributing

Contributions are welcome, and [`CONTRIBUTING.md`](CONTRIBUTING.md) says how. A receiver is a program of its own, and its author's alone. Work that goes into this repository comes in under [the contributor agreement](CONTRIBUTOR-AGREEMENT.md), by which its author keeps the copyright and gives Kntnt Sweden AB a licence to it.

## Acknowledgements

Kntnt AI Visibility is built on SvelteKit, shadcn-svelte, Drizzle ORM, Better Auth, pg-boss and the AI SDK, runs beside PostgreSQL and Caddy, and uses many libraries. [`ACKNOWLEDGEMENTS.md`](ACKNOWLEDGEMENTS.md) names them, with thanks, and says how their licences fit.

## Licence

Copyright (C) 2026 Kntnt Sweden AB

Kntnt AI Visibility is free software: you can redistribute it and/or modify it under the terms of the GNU Affero General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version.

Kntnt AI Visibility is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the GNU Affero General Public License for more details.

[`LICENSE`](LICENSE) holds the licence's text. Its identifier is `AGPL-3.0-or-later`. Whoever runs a changed version of the tool for others over a network must offer them its source, as the licence's section 13 says.

## Name

The licence covers the code, not the name. The name Kntnt AI Visibility is a trademark of Kntnt Sweden AB. Anyone may say truthfully that they use, build on or host Kntnt AI Visibility; other uses of the name take Kntnt's permission, as [`TRADEMARKS.md`](TRADEMARKS.md) says.

## Changelog

All notable changes are recorded in [`CHANGELOG.md`](CHANGELOG.md), which follows [Keep a Changelog](https://keepachangelog.com/) and [Semantic Versioning](https://semver.org/). Each release is also on the [GitHub releases page](https://github.com/Kntnt/kntnt-ai-visibility/releases).
