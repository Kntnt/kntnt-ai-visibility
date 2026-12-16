#!/usr/bin/env bash
# The smoke test of the Compose stack, which GitHub Actions runs: it builds the
# image from this folder, under the name and version that compose.yaml runs,
# starts the stack as `docker compose up` does with a published version, waits
# for the migrations and for /health, imports the example settings file in the
# worker's container, and prints the example organisation's metrics there. It
# runs `link`, checks that the page its set-up link leads to responds behind
# Caddy and opens the link, sets the tool up with it, and checks that the app
# signs the administrator in. It runs `link` with the administrator's email,
# and checks the page of that password link the same way. It checks that every
# service is hardened and keeps its log to a bounded size, that the app and
# the worker run with an init process and name the release on their start
# lines, as status does on its first line, and that the worker is healthy, by
# the heartbeat its planner notes. It checks that the app and the worker run
# without a key secret, with Settings saying how to set one; that they start
# again with one, with Settings taking API keys; and that they refuse to start
# with one shorter than 32 characters, in one line of their log, with no stack
# trace. Then it backs the database up with bin/backup, restores the dump with
# bin/restore into a fresh database, and checks that it holds the same data.
# Last, it upgrades the installation to a newer release with bin/upgrade and
# no terminal, and then makes an upgrade fail on purpose, and checks that
# --roll-back brings back the release that ran, with its data. It sets no API
# key, so no provider is asked.
#
# The installation is a clone, at a release's tag, of a repository of the
# test's own, made from this folder's files as they are, but those that git
# ignores. The repository has three releases, of versions that no release
# has, each with its image built here: the installation's, a newer one, and
# one whose migrate fails, which runs the newer one's image. Nothing is
# published, and GitHub is not asked.
#
# Run it locally with `test/smoke-test.sh`. The stack gets a Compose project of
# its own, published on 127.0.0.1 at the ports in SMOKE_TEST_HTTP_PORT and
# SMOKE_TEST_HTTPS_PORT, 18080 and 18443 unless set. The stack, its volumes and
# its images are removed at the end, whether the test passes or not.

set -euo pipefail
cd "$(dirname "$0")/.."

https_port="${SMOKE_TEST_HTTPS_PORT:-18443}"
work="$(mktemp -d)"
upstream="$work/upstream"
installation="$work/installation"

# The releases of the test's own, and their images, as a release publishes them.
repository=ghcr.io/kntnt/kntnt-ai-visibility
old="9999.$$.0"
new="9999.$$.1"
broken="9999.$$.2"
image="$repository:$old"
# The release that the installation runs, as it names itself.
release="Kntnt AI Visibility $old"

# Every `docker compose` below, and in any script it runs, works on the test's
# own project, with the installation's compose.yaml alone and its .env, never
# the developer's .env or compose.override.yaml.
export COMPOSE_PROJECT_NAME="ai-visibility-smoke-test-$$"
export COMPOSE_FILE=compose.yaml
unset COMPOSE_ENV_FILES

# Git makes the test's commits, and bin/upgrade checks them out, with no
# configuration of the developer's, such as a signature or a hook.
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
export GIT_AUTHOR_NAME='Smoke test' GIT_AUTHOR_EMAIL=smoke-test@example.com
export GIT_COMMITTER_NAME='Smoke test' GIT_COMMITTER_EMAIL=smoke-test@example.com

# Runs one of the tool's commands in the worker's container, as docs/running.md shows.
cli() {
	docker compose exec -T worker node src/worker/cli.ts "$@"
}

step() {
	echo "--- $*"
}

# Asks the page at a path behind Caddy what it says of a link's token, as the
# page does when it opens the link: SvelteKit's response, in JSON, to the page's
# action `open`, sent from the page's origin, which the app checks.
open_link() {
	curl --silent --show-error --fail --cacert "$work/root.crt" \
		--header "Origin: https://localhost:$https_port" --header 'x-sveltekit-action: true' \
		--form-string "token=$2" "https://localhost:$https_port$1?/open" 2>&1
}

fail() {
	echo "FAILED: $*" >&2
	docker compose logs --no-color >&2 || true
	exit 1
}

# The database's schema and data, as plain SQL, to compare a restored database
# with the one backed up. pg-boss's schema, and the data of runs, calls and the
# worker's heartbeat, are left out: the worker changes them by itself, such as
# when it starts the day's scheduled run, which may become due at any moment,
# and each minute, when it notes its heartbeat.
data() {
	docker compose exec -T postgres pg_dump --username postgres --restrict-key smoketest \
		--exclude-schema pgboss --exclude-table-data public.run --exclude-table-data public.call \
		--exclude-table-data public.worker_heartbeat postgres
}

# Whether app and worker both run.
app_and_worker_run() {
	local running
	running="$(docker compose ps --status running --format '{{.Service}}')"
	[[ $'\n'$running$'\n' == *$'\napp\n'* && $'\n'$running$'\n' == *$'\nworker\n'* ]]
}

# Whether the worker has started, in the container it runs in now: it says so,
# naming the release, once it has reached the database.
worker_started() {
	local logs
	for _ in $(seq 60); do
		logs="$(docker compose logs --no-log-prefix worker 2>&1)"
		[[ $logs == *"info worker: $release started"* ]] && return 0
		sleep 1
	done
	return 1
}

# Whether a service has refused to start, saying why in the one line given: its
# log holds that line, as a line of its own, and no stack trace, and its process
# has ended, so that its container has stopped or restarted.
refused_to_start() {
	local service="$1" line="$2" logs container state
	for _ in $(seq 60); do
		logs="$(docker compose logs --no-log-prefix "$service" 2>&1)"
		container="$(docker compose ps --all --quiet "$service")"
		state="$(docker inspect --format '{{.State.Status}} {{.RestartCount}}' "$container" 2>/dev/null)"
		if [[ $'\n'$logs$'\n' == *$'\n'"$line"$'\n'* && $state != 'running 0' ]]; then
			if [[ $logs == *$'\n    at '* ]]; then
				echo "$service wrote a stack trace: $logs" >&2
				return 1
			fi
			return 0
		fi
		sleep 1
	done
	return 1
}

# The page of Settings, as the administrator signed in sees it.
settings_page() {
	curl --silent --show-error --fail --cacert "$work/root.crt" --cookie "$work/cookies" \
		"https://localhost:$https_port/settings" 2>&1
}

# Commits the upstream repository's files as a release of the version given,
# with the version in package.json, and tags it.
tag_release() {
	sed -E "s/^([[:space:]]*\"version\": *)\"[^\"]*\"/\1\"$1\"/" "$upstream/package.json" >"$work/package.json"
	mv "$work/package.json" "$upstream/package.json"
	git -C "$upstream" add --all
	git -C "$upstream" commit --quiet --no-verify --message "Release $1"
	git -C "$upstream" tag "v$1"
}

# Gives the release about to be tagged an Upgrading section in the changelog,
# with the fixed first line given.
add_upgrading() {
	awk -v version="$1" -v line="$2" '
		/^## \[Unreleased\]/ { print "## [" version "] – 2027-01-01\n\n### Upgrading\n\n" line "\n" }
		{ print }
	' "$upstream/CHANGELOG.md" >"$work/CHANGELOG.md"
	mv "$work/CHANGELOG.md" "$upstream/CHANGELOG.md"
}

# Runs bin/upgrade in the installation, with no terminal, keeping what it
# printed in `upgraded` and its exit code in `code`.
upgrade() {
	code=0
	upgraded="$(bin/upgrade "$@" </dev/null 2>&1)" || code=$?
}

# The installation's backups, by name, with their permissions.
backups() {
	ls -l backups | awk 'NR > 1 { print $1, $NF }'
}

cleanup() {
	if [[ -f $installation/.env ]]; then
		(cd "$installation" && docker compose down --volumes --remove-orphans >/dev/null 2>&1) || true
	fi
	docker image rm "$repository:$old" "$repository:$new" "$repository:$broken" >/dev/null 2>&1 || true
	rm -rf "$work"
}
trap cleanup EXIT

# No API key reaches the stack, whatever the shell holds: Compose prefers the
# shell's variables to the environment file's.
for name in $(compgen -e); do
	if [[ $name == AI_VISIBILITY_* ]]; then unset "$name"; fi
done

step "Tagging releases of the test's own, in a repository made from this folder's files"
mkdir "$upstream"
git -C "$upstream" init --quiet
git ls-files -z --cached --others --exclude-standard | while IFS= read -r -d '' file; do
	if [[ -e $file || -L $file ]]; then printf '%s\0' "$file"; fi
done | tar --null -T - -cf - | tar -xf - -C "$upstream"
tag_release "$old"
git -c advice.detachedHead=false clone --quiet --branch "v$old" "$upstream" "$installation"
# Later than the clone, so that bin/upgrade fetches them.
add_upgrading "$new" 'This release asks for steps of your own, below.'
tag_release "$new"
add_upgrading "$broken" 'No step of your own is needed.'
failing_migrate="    command: [node, -e, \"console.error('error migrate: A migration failed, on purpose.'); process.exit(1)\"]"
awk -v line="$failing_migrate" '$0 == "    command: [node, src/worker/migrate.ts]" { print line; next } { print }' \
	"$upstream/compose.yaml" >"$work/compose.yaml"
mv "$work/compose.yaml" "$upstream/compose.yaml"
grep -qF "$failing_migrate" "$upstream/compose.yaml" || fail 'the migrate of the release that fails could not be made to fail'
tag_release "$broken"
cd "$installation"

mkdir "$work/settings"
cp settings.example.toml "$work/settings/"
cat >.env <<EOF
AI_VISIBILITY_VERSION=$old
AI_VISIBILITY_ADDRESS=localhost
AI_VISIBILITY_HTTP_PORT=127.0.0.1:${SMOKE_TEST_HTTP_PORT:-18080}
AI_VISIBILITY_HTTPS_PORT=127.0.0.1:$https_port
AI_VISIBILITY_SETTINGS=$work/settings
POSTGRES_PASSWORD=$(openssl rand -hex 16)
BETTER_AUTH_SECRET=$(openssl rand -base64 32)
# The worker asks GitHub for no release, since no test reaches GitHub.
AI_VISIBILITY_CHECK_FOR_RELEASES=false
EOF

step "Building the image of the installation's release"
git -C "$upstream" archive "v$old" | docker build --tag "$image" - || fail 'the image did not build'

step 'Starting the stack'
docker compose up --detach --wait --wait-timeout 300 || fail 'the stack did not start'

step 'migrate, app and worker run the image of the version in .env'
for service in migrate app worker; do
	[[ $(docker compose ps --all --format '{{.Image}}' "$service") == "$image" ]] ||
		fail "$service does not run $image"
done

step 'migrate applied the migrations and exited'
[[ $(docker compose ps --all --format '{{.State}} {{.ExitCode}}' migrate) == 'exited 0' ]] ||
	fail 'migrate did not exit with 0'
[[ $(docker compose logs --no-log-prefix migrate) == *'info migrate: The database is migrated.'* ]] ||
	fail 'migrate did not say that it migrated the database'

step 'Every service is hardened, keeps its log to a bounded size, and only Caddy publishes ports; app and worker run with an init process'
for container in $(docker compose ps --all --quiet); do
	read -r name read_only cap_drop security_opt tmpfs ports log_driver log_size log_files init < <(
		docker inspect --format '{{index .Config.Labels "com.docker.compose.service"}} {{.HostConfig.ReadonlyRootfs}} {{json .HostConfig.CapDrop}} {{json .HostConfig.SecurityOpt}} {{json .HostConfig.Tmpfs}} {{len .HostConfig.PortBindings}} {{.HostConfig.LogConfig.Type}} {{index .HostConfig.LogConfig.Config "max-size"}} {{index .HostConfig.LogConfig.Config "max-file"}} {{json .HostConfig.Init}}' "$container"
	)
	[[ $read_only == true ]] || fail "$name has a file system that is not read-only"
	[[ $cap_drop == '["ALL"]' ]] || fail "$name does not drop every capability"
	[[ $security_opt == *'"no-new-privileges:true"'* ]] || fail "$name can gain new privileges"
	[[ $tmpfs == *'"/tmp":'* ]] || fail "$name has no temporary /tmp"
	[[ $log_driver == json-file && $log_size =~ ^[0-9]+[kmg]$ && $log_files =~ ^[0-9]+$ ]] ||
		fail "$name keeps its log without a bound: $log_driver, max-size $log_size, max-file $log_files"
	if [[ $name == caddy ]]; then
		[[ $ports != 0 ]] || fail 'caddy publishes no ports'
	else
		[[ $ports == 0 ]] || fail "$name publishes ports"
	fi
	if [[ $name == app || $name == worker ]]; then
		[[ $init == true ]] || fail "$name runs without an init process, which would keep signals from Node"
	fi
done

step 'The app and the worker name the release on their start lines'
[[ $(docker compose logs --no-log-prefix app) == *"info app: $release started"* ]] ||
	fail "the app did not say that $release started"
worker_started || fail "the worker did not say that $release started"

step 'The worker is healthy, by the heartbeat its planner notes'
[[ $(docker compose ps --format '{{.Health}}' worker) == healthy ]] ||
	fail "the worker is $(docker compose ps --format '{{.Health}}' worker), not healthy"

step 'Caddy serves /health with a certificate for the address'
docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt "$work/root.crt" >/dev/null 2>&1 ||
	fail 'Caddy has no certificate authority of its own for localhost'
health=''
for _ in $(seq 30); do
	if health="$(curl --silent --show-error --fail --cacert "$work/root.crt" "https://localhost:$https_port/health" 2>&1)"; then
		break
	fi
	sleep 1
done
[[ $health == 'The collection is running.' ]] || fail "/health responded: $health"

step 'Caddy passes on the security headers that the app gives a static file'
headers="$(curl --silent --show-error --fail --cacert "$work/root.crt" --head "https://localhost:$https_port/robots.txt" 2>&1)" ||
	fail "/robots.txt responded: $headers"
for header in 'x-content-type-options: nosniff' 'referrer-policy: same-origin' 'strict-transport-security: max-age=31536000'; do
	grep --quiet --ignore-case --fixed-strings "$header" <<<"$headers" ||
		fail "/robots.txt came without $header: $headers"
done

step 'Every line that the app has written begins with its level and the app'
unmarked="$(docker compose logs --no-log-prefix app | grep -Ev '^(info|warn|error) app( \[[0-9A-Z]{8}\])?: ')" &&
	fail "the app wrote lines without a level: $unmarked"

step 'The worker imports the example settings file from the mounted folder'
imported="$(cli import /settings/settings.example.toml 2>&1)" || fail "import failed: $imported"
[[ $imported == 'Changes to the settings of Example Ltd (example):'* ]] ||
	fail "import printed: $imported"
status="$(cli status 2>&1)" || fail "status failed: $status"
[[ $status == "$release"$'\nOrganisation: Example Ltd (example)\n'* ]] || fail "status printed: $status"

step 'The worker prints the metrics of the example organisation, which has no answers'
metrics="$(cli metrics 2>&1)" || fail "metrics failed: $metrics"
[[ $metrics == $'Organisation: Example Ltd (example)\nDay: '* ]] || fail "metrics printed: $metrics"
[[ $metrics == *$'\nComparison: none, by default, since there are no answers a year earlier or in the previous period\nBasis: 0 answers\n'* ]] ||
	fail "metrics printed: $metrics"
[[ $metrics == *$'\nExposure rate of Example Ltd: – (–) of 0 answers\n'* ]] || fail "metrics printed: $metrics"

step 'The tool says that it is not set up, and the worker prints a set-up link to the public address'
page="$(curl --silent --show-error --fail --cacert "$work/root.crt" "https://localhost:$https_port/" 2>&1)" ||
	fail "/ responded: $page"
[[ $page == *'The tool is not set up yet'* ]] || fail '/ does not say that the tool is not set up'
linked="$(cli link 2>&1)" || fail "link failed: $linked"
[[ $linked == *$'\n'"https://localhost:$https_port/set-up#"* ]] || fail "link printed: $linked"

step 'The page the set-up link leads to responds behind Caddy, and opens the link'
page="$(curl --silent --show-error --fail --cacert "$work/root.crt" "https://localhost:$https_port/set-up" 2>&1)" ||
	fail "/set-up responded: $page"
[[ $page == *'Set up the tool'* ]] || fail '/set-up does not ask to set the tool up'
opened="$(open_link /set-up "${linked##*#}")" || fail "/set-up did not open the link: $opened"
# The response's data is a JSON string in which the page's values are quoted again.
[[ $opened == *'\"valid\"'* && $opened == *'Example Ltd'* ]] || fail "/set-up opened the link as: $opened"

step 'The set-up link makes the first administrator, whom the app signs in behind Caddy'
# As a browser sends the form: from the page's origin, which the app checks
# against the public address, and for HTML, or SvelteKit responds with JSON.
set_up="$(curl --silent --show-error --cacert "$work/root.crt" --cookie-jar "$work/cookies" \
	--header "Origin: https://localhost:$https_port" --header 'Accept: text/html' --output /dev/null \
	--write-out '%{http_code} %{redirect_url}' \
	--form-string "token=${linked##*#}" --form-string 'name=Ada Lovelace' \
	--form-string 'email=ada@example.com' --form-string 'password=a password long enough' \
	"https://localhost:$https_port/set-up?/setUp" 2>&1)" || fail "the set-up failed: $set_up"
[[ $set_up == "303 https://localhost:$https_port/" ]] || fail "the set-up responded: $set_up"
page="$(curl --silent --show-error --fail --cacert "$work/root.crt" --cookie "$work/cookies" \
	"https://localhost:$https_port/" 2>&1)" || fail "/ responded to the administrator: $page"
[[ $page == *'Ada Lovelace'* ]] || fail '/ does not show the administrator signed in'

step 'The worker prints a password link for the administrator, whose page responds behind Caddy and opens it'
rescue="$(cli link ada@example.com 2>&1)" || fail "link ada@example.com failed: $rescue"
[[ $rescue == *$'\n'"https://localhost:$https_port/set-password#"* ]] || fail "link ada@example.com printed: $rescue"
page="$(curl --silent --show-error --fail --cacert "$work/root.crt" "https://localhost:$https_port/set-password" 2>&1)" ||
	fail "/set-password responded: $page"
[[ $page == *'Choose a password'* ]] || fail '/set-password does not ask to choose a password'
opened="$(open_link /set-password "${rescue##*#}")" || fail "/set-password did not open the link: $opened"
[[ $opened == *'\"valid\"'* && $opened == *'ada@example.com'* ]] || fail "/set-password opened the link as: $opened"

step 'Without a key secret, app and worker run, and Settings says how to set one'
app_and_worker_run || fail 'app and worker do not run without a key secret'
worker_started || fail 'the worker did not start without a key secret'
page="$(settings_page)" || fail "/settings responded: $page"
[[ $page == *'To enter a key here, set the key secret AI_VISIBILITY_KEY_SECRET in .env'* ]] ||
	fail '/settings does not say how to set the key secret'

step 'With a key secret, app and worker start again, and Settings takes API keys'
echo "AI_VISIBILITY_KEY_SECRET=$(openssl rand -base64 32)" >>.env
docker compose up --detach --wait --wait-timeout 300 || fail 'the stack did not start with a key secret'
app_and_worker_run || fail 'app and worker do not run with a key secret'
worker_started || fail 'the worker did not start with a key secret'
page="$(settings_page)" || fail "/settings responded with a key secret: $page"
[[ $page == *'No key is saved yet.'* && $page != *'set the key secret'* ]] ||
	fail '/settings does not take API keys with a key secret'
status="$(cli status 2>&1)" || fail "status failed with a key secret: $status"

step 'With a key secret shorter than 32 characters, app and worker refuse to start'
AI_VISIBILITY_KEY_SECRET=too-short docker compose up --detach --no-deps app worker >/dev/null 2>&1 ||
	fail 'app and worker could not be given a short key secret'
for service in app worker; do
	refused_to_start "$service" "error $service: AI_VISIBILITY_KEY_SECRET has 9 characters; it needs at least 32. Make one with openssl rand -base64 32." ||
		fail "$service did not refuse to start with a short key secret, in one line"
done
docker compose up --detach --wait --wait-timeout 300 || fail 'the stack did not start again with the key secret'
worker_started || fail 'the worker did not start again with the key secret'

step 'bin/backup writes a dump in custom format to standard output, and nothing else'
bin/backup >"$work/backup.dump" 2>"$work/backup.err" || fail "bin/backup failed: $(<"$work/backup.err")"
[[ ! -s $work/backup.err ]] || fail "bin/backup printed: $(<"$work/backup.err")"
[[ $(head -c 5 "$work/backup.dump") == PGDMP ]] || fail 'bin/backup wrote no dump in custom format'
backed_up="$(data)" || fail 'the data could not be read'

step 'bin/restore fails on what is not a dump, and leaves the database as it was'
if restored="$(echo 'not a dump' | bin/restore 2>&1)"; then
	fail "bin/restore succeeded with what is not a dump: $restored"
fi
[[ $restored == *'The restore failed'* ]] || fail "bin/restore printed: $restored"
[[ $(data) == "$backed_up" ]] || fail 'the failed restore changed the database'
app_and_worker_run || fail 'app and worker do not run after the failed restore'

step 'bin/restore restores the dump into a fresh database'
docker compose down --volumes >/dev/null 2>&1 || fail 'the stack did not come down'
docker compose up --detach --wait --wait-timeout 300 || fail 'the stack did not start again'
if status="$(cli status 2>&1)"; then fail "the fresh database holds the example already: $status"; fi
restored="$(bin/restore <"$work/backup.dump" 2>&1)" || fail "bin/restore failed: $restored"
app_and_worker_run || fail 'app and worker do not run after the restore'
restored_data="$(data)" || fail 'the restored data could not be read'
diff <(echo "$backed_up") <(echo "$restored_data") >&2 || fail 'the restored database does not hold the data backed up'
status="$(cli status 2>&1)" || fail "status failed after the restore: $status"
[[ $status == "$release"$'\nOrganisation: Example Ltd (example)\n'* ]] ||
	fail "status printed after the restore: $status"

step 'Building the image of a newer release, and of one whose migrate fails, which runs the same'
git -C "$upstream" archive "v$new" | docker build --tag "$repository:$new" - || fail 'the newer image did not build'
docker tag "$repository:$new" "$repository:$broken"
before="$(data)" || fail 'the data could not be read'

step 'bin/upgrade stops, changing nothing, without a terminal, where a release between asks for steps and --steps-taken is not given'
upgrade --roll-back "$new"
[[ $code == 3 ]] || fail "bin/upgrade exited with $code: $upgraded"
[[ $upgraded == *"These releases ask for steps of your own, which their Upgrading sections in the changelog give: $new."* &&
	$upgraded == *'Nothing is changed, since standard input is no terminal'* ]] || fail "bin/upgrade printed: $upgraded"
[[ $(git describe --tags --exact-match) == "v$old" && ! -e backups ]] || fail "bin/upgrade changed the installation: $upgraded"
[[ $(cli status 2>&1) == "$release"$'\n'* ]] || fail "bin/upgrade changed the release that runs: $upgraded"

step 'bin/upgrade upgrades to the newer release, without a terminal, with the data as before and one backup, readable by its owner alone'
upgrade --roll-back --steps-taken "$new"
[[ $code == 0 ]] || fail "bin/upgrade exited with $code: $upgraded"
status="$(cli status 2>&1)" || fail "status failed after the upgrade: $status"
[[ $status == "Kntnt AI Visibility $new"$'\nOrganisation: Example Ltd (example)\n'* ]] ||
	fail "status printed after the upgrade: $status"
for service in migrate app worker; do
	[[ $(docker compose ps --all --format '{{.Image}}' "$service") == "$repository:$new" ]] ||
		fail "$service does not run $repository:$new after the upgrade"
done
[[ $(git describe --tags --exact-match) == "v$new" ]] || fail 'the checkout is not at the newer release'
grep -qx "AI_VISIBILITY_VERSION=\"$new\"" .env || fail ".env does not name the newer release: $(grep AI_VISIBILITY_VERSION .env)"
[[ $(backups) =~ ^-rw-------[^\ ]*\ before-$new-[0-9-]+\.dump$ ]] || fail "backups/ holds: $(backups)"
upgraded_data="$(data)" || fail 'the upgraded data could not be read'
diff <(echo "$before") <(echo "$upgraded_data") >&2 || fail 'the upgraded database does not hold the data as before'

step 'bin/upgrade --roll-back goes back where the switch fails, with the data as before, keeping the latest backup alone'
upgrade --roll-back "$broken"
[[ $code == 4 ]] || fail "bin/upgrade exited with $code: $upgraded"
[[ $upgraded == *'  error migrate: A migration failed, on purpose.'* ]] ||
	fail "bin/upgrade did not print the error line of the release that failed: $upgraded"
[[ $upgraded == *"Went back to $new, which runs with the data as before the upgrade"* ]] ||
	fail "bin/upgrade printed: $upgraded"
status="$(cli status 2>&1)" || fail "status failed after going back: $status"
[[ $status == "Kntnt AI Visibility $new"$'\n'* ]] || fail "status printed after going back: $status"
for service in migrate app worker; do
	[[ $(docker compose ps --all --format '{{.Image}}' "$service") == "$repository:$new" ]] ||
		fail "$service does not run $repository:$new after going back"
done
[[ $(git describe --tags --exact-match) == "v$new" ]] || fail 'the checkout is not back at the newer release'
grep -qx "AI_VISIBILITY_VERSION=\"$new\"" .env || fail ".env does not name the newer release again: $(grep AI_VISIBILITY_VERSION .env)"
[[ $(backups) =~ ^-rw-------[^\ ]*\ before-$broken-[0-9-]+\.dump$ ]] || fail "backups/ holds: $(backups)"
restored_data="$(data)" || fail 'the data after going back could not be read'
diff <(echo "$before") <(echo "$restored_data") >&2 || fail 'the database after going back does not hold the data as before'

echo 'The smoke test passed.'
