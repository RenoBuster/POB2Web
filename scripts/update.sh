#!/usr/bin/env bash
# Keeps the web version on the newest Path of Building.
#
# Looks at the upstream repository; when there is a new version it builds a candidate image,
# runs the self-check inside it and only then switches the running service over. If the build
# or the self-check fails, the running version stays as it is and the status file says why.
#
# Meant to run from cron on the Docker host (see install-update-task.sh). Safe to run by hand:
#   update.sh           check and update if there is something new
#   update.sh --force   rebuild and redeploy even without a new upstream version
#                       (use this after changing our own code under web/)
#
# Settings (environment):
#   POB_HOME    base folder on the host            (default ~/pob2-web)
#   POB_TRACK   upstream branch to follow          (default master = released versions; dev = every change)
#   POB_DOMAIN  public domain name; when set, Caddy serves the app over HTTPS with a
#               Let's Encrypt certificate (see compose.https.yml)
# The same settings can be kept in $POB_HOME/settings.env.
set -uo pipefail

HOME_DIR="${POB_HOME:-$HOME/pob2-web}"
# Optional settings for this host: POB_TRACK, POB_PORT, POB_MAX_WORKERS, POB_DOMAIN (turns on HTTPS).
if [ -f "$HOME_DIR/settings.env" ]; then set -a; . "$HOME_DIR/settings.env"; set +a; fi
TRACK="${POB_TRACK:-master}"
UPSTREAM_URL="https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2.git"
UPSTREAM_DIR="$HOME_DIR/upstream"
WEB_DIR="$HOME_DIR/repo/web"
STATE_DIR="$HOME_DIR/state"
STATUS="$STATE_DIR/update.json"
DEPLOYED="$STATE_DIR/deployed"
FORCE="${1:-}"

mkdir -p "$STATE_DIR"
exec 9>"$STATE_DIR/update.lock"
flock -n 9 || { echo "another update is running"; exit 0; }

export POB_UPSTREAM_DIR="$UPSTREAM_DIR" POB_STATE_DIR="$STATE_DIR"
compose() {
	if [ -n "${POB_DOMAIN:-}" ]; then
		docker compose -f "$WEB_DIR/compose.yml" -f "$WEB_DIR/compose.https.yml" "$@"
	else
		docker compose -f "$WEB_DIR/compose.yml" "$@"
	fi
}
now() { date -u +%Y-%m-%dT%H:%M:%SZ; }
version_of() { sed -n 's/.*<Version number="\([^"]*\)".*/\1/p' "$1/manifest.xml" | head -1; }

# status <state> <message>: what the web app shows about updates.
write_status() {
	local state="$1" message="$2"
	local running_version="" running_commit=""
	if [ -f "$DEPLOYED" ]; then
		running_commit="$(sed -n 1p "$DEPLOYED")"
		running_version="$(sed -n 2p "$DEPLOYED")"
	fi
	printf '{"state":"%s","message":"%s","track":"%s","checked":"%s","runningVersion":"%s","runningCommit":"%s","candidateVersion":"%s","candidateCommit":"%s","lastChange":"%s"}\n' \
		"$state" "$(printf '%s' "$message" | tr -d '"\\' | tr '\n' ' ' | cut -c1-600)" "$TRACK" "$(now)" \
		"$running_version" "$running_commit" "${NEW_VERSION:-}" "${NEW_COMMIT:-}" "$( [ -f "$DEPLOYED" ] && sed -n 3p "$DEPLOYED" )" >"$STATUS.tmp"
	mv "$STATUS.tmp" "$STATUS"
}

fail() {
	echo "$(now) HELD: $1"
	# Put the upstream checkout back to what is running, so a manual rebuild stays consistent.
	if [ -n "${OLD_COMMIT:-}" ]; then git -C "$UPSTREAM_DIR" checkout -q --detach "$OLD_COMMIT" 2>/dev/null; fi
	write_status "held" "$1"
	exit 1
}

# --- 1. what is the newest upstream version?
if [ ! -d "$UPSTREAM_DIR/.git" ]; then
	git clone -q --depth 1 --branch "$TRACK" "$UPSTREAM_URL" "$UPSTREAM_DIR" || fail "could not clone the upstream repository"
fi
OLD_COMMIT="$(git -C "$UPSTREAM_DIR" rev-parse HEAD 2>/dev/null)"
if ! git -C "$UPSTREAM_DIR" fetch -q --depth 1 origin "$TRACK"; then
	NEW_COMMIT="" NEW_VERSION=""
	write_status "unreachable" "the upstream repository could not be reached; still running the current version"
	echo "$(now) upstream not reachable"
	exit 0
fi
NEW_COMMIT="$(git -C "$UPSTREAM_DIR" rev-parse FETCH_HEAD)"
RUNNING_COMMIT="$( [ -f "$DEPLOYED" ] && sed -n 1p "$DEPLOYED" )"

if [ "$NEW_COMMIT" = "$RUNNING_COMMIT" ] && [ "$FORCE" != "--force" ]; then
	NEW_VERSION="$(sed -n 2p "$DEPLOYED")"
	write_status "current" "up to date"
	exit 0
fi

# --- 2. build a candidate from it
git -C "$UPSTREAM_DIR" checkout -q --detach "$NEW_COMMIT" || fail "could not check out upstream commit $NEW_COMMIT"
NEW_VERSION="$(version_of "$UPSTREAM_DIR")"
echo "$(now) building candidate: Path of Building $NEW_VERSION ($NEW_COMMIT)"
write_status "updating" "building version $NEW_VERSION"
if ! POB_IMAGE_TAG=candidate compose build >"$STATE_DIR/build.log" 2>&1; then
	fail "version $NEW_VERSION could not be built: $(grep -iE 'error' "$STATE_DIR/build.log" | tail -2 | tr '\n' ' ')"
fi

# --- 3. prove it works before anyone uses it
if ! docker run --rm --init pob2-web:candidate node dist/selfcheck.js >"$STATE_DIR/selfcheck.json" 2>"$STATE_DIR/selfcheck.log"; then
	REASONS="$(sed -n '/"failures"/,/\]/p' "$STATE_DIR/selfcheck.json" | grep '^ *"' | grep -v failures | head -4 | tr -d '"' | tr '\n' ' ')"
	fail "version $NEW_VERSION failed the self-check and was not put live: ${REASONS:-see selfcheck.log}"
fi

# --- 4. switch over, keeping the previous image for a quick way back
docker image inspect pob2-web:latest >/dev/null 2>&1 && docker tag pob2-web:latest pob2-web:previous
docker tag pob2-web:candidate pob2-web:latest
if ! compose up -d >"$STATE_DIR/deploy.log" 2>&1; then
	docker image inspect pob2-web:previous >/dev/null 2>&1 && docker tag pob2-web:previous pob2-web:latest && compose up -d >>"$STATE_DIR/deploy.log" 2>&1
	fail "version $NEW_VERSION passed the self-check but the service did not start; went back to the previous version"
fi
for _ in $(seq 1 30); do
	[ "$(docker inspect -f '{{.State.Health.Status}}' pob2-web 2>/dev/null)" = "healthy" ] && break
	sleep 2
done
if [ "$(docker inspect -f '{{.State.Health.Status}}' pob2-web 2>/dev/null)" != "healthy" ]; then
	docker image inspect pob2-web:previous >/dev/null 2>&1 && docker tag pob2-web:previous pob2-web:latest && compose up -d >>"$STATE_DIR/deploy.log" 2>&1
	fail "version $NEW_VERSION did not become healthy after starting; went back to the previous version"
fi

printf '%s\n%s\n%s\n' "$NEW_COMMIT" "$NEW_VERSION" "$(now)" >"$DEPLOYED"
write_status "current" "updated to version $NEW_VERSION"
docker image prune -f >/dev/null 2>&1
echo "$(now) now running Path of Building $NEW_VERSION ($NEW_COMMIT)"
