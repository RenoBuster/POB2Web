#!/usr/bin/env bash
# One command that says whether everything still works. Needs Docker and Python 3, nothing else.
#   bash web/scripts/check.sh          builds an image and runs every check against it
#   bash web/scripts/check.sh --keep   the same, and leaves it running to look at
#
# On Windows use Git Bash. In PowerShell "bash" may start the one of the Linux subsystem.
#
# Settings (environment):
#   POB_UPSTREAM_DIR   checkout of PathOfBuilding-PoE2 to check against (default: the folder above web/)
#   POB_CHECK_PORT     port for the trial run (default 8099)
# Nothing that is running already is touched: the image is pob2-web:check, the container pob2-web-check.
set -uo pipefail

WEB="$(cd "$(dirname "$0")/.." && pwd)"
UPSTREAM="$(cd "${POB_UPSTREAM_DIR:-$WEB/..}" 2>/dev/null && pwd)"
PORT="${POB_CHECK_PORT:-8099}"
IMAGE=pob2-web:check
NAME=pob2-web-check
if [ ! -f "$UPSTREAM/src/HeadlessWrapper.lua" ]; then
	echo "There is no checkout of Path of Building at ${UPSTREAM:-${POB_UPSTREAM_DIR:-$WEB/..}}. Get one:"
	echo "  git clone --depth 1 --branch master https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2.git upstream"
	echo "  POB_UPSTREAM_DIR=upstream bash $0"
	exit 2
fi
# Git Bash on Windows would turn the container's paths into Windows ones.
OUT="$(mktemp -d)"
if command -v cygpath >/dev/null; then WEB="$(cygpath -m "$WEB")"; UPSTREAM="$(cygpath -m "$UPSTREAM")"; OUT="$(cygpath -m "$OUT")"; export MSYS_NO_PATHCONV=1; fi
# Windows has a python3 that only opens the Store, so take the first one that really runs.
PYTHON=""
for name in python3 python py; do "$name" -c "import sys; sys.exit(sys.version_info < (3, 8))" >/dev/null 2>&1 && { PYTHON="$name"; break; }; done
[ -n "$PYTHON" ] || { echo "Python 3.8 or newer is needed."; exit 2; }
docker info >/dev/null 2>&1 || { echo "Docker does not answer. Is it running?"; exit 2; }
KEEP="${1:-}"
cleanup() {
	rm -rf "$OUT"
	[ "$KEEP" = "--keep" ] || docker rm -f "$NAME" >/dev/null 2>&1
}
trap cleanup EXIT

failed=0
step() { printf '\n== %s\n' "$1"; }
result() { if [ "$1" -eq 0 ]; then echo "   ok"; else echo "   FAILED"; failed=1; fi; }

step "build (this is the type check as well)"
docker build -q --build-context "upstream=$UPSTREAM" -t "$IMAGE" "$WEB" >"$OUT/build.log" 2>&1 || { tail -30 "$OUT/build.log"; echo "   FAILED, nothing else can be checked"; exit 1; }
echo "   ok, with Path of Building $(sed -n 's/.*<Version number="\([^"]*\)".*/\1/p' "$UPSTREAM/manifest.xml" | head -1)"

step "models, against cases worked out by hand"
for test in "army engine/model" "plant_trigger engine/model" "steps engine/model" "overlay engine" "unique_pools engine"; do
	set -- $test
	docker run --rm -v "$WEB:/web:ro" -w /web "$IMAGE" luajit "tests/model/$1_test.lua" "$2" >"$OUT/model.txt" 2>&1
	code=$?; [ $code -eq 0 ] || grep -v '^ok' "$OUT/model.txt" | head -10
	echo "   $1"; result $code
done

step "self-check, every feature with real builds (about 90 seconds)"
docker run --rm --init "$IMAGE" node dist/selfcheck.js >"$OUT/selfcheck.json" 2>"$OUT/selfcheck.log"
code=$?; cat "$OUT/selfcheck.json"; [ $code -eq 0 ] || tail -20 "$OUT/selfcheck.log"; result $code

step "the same numbers as the untouched original"
docker rm -f "$NAME" >/dev/null 2>&1
docker run -d --init --name "$NAME" -p "$PORT:8092" -e POB_FILTER_UPDATES=false "$IMAGE" >/dev/null
for _ in $(seq 1 60); do docker exec "$NAME" wget -qO- http://127.0.0.1:8092/api/health >/dev/null 2>&1 && break; sleep 1; done
for fixture in "$WEB"/tests/fixtures/*.xml; do
	name="$(basename "$fixture")"
	docker run --rm -e HOME=/tmp -e LUA_PATH='../runtime/lua/?.lua;../runtime/lua/?/init.lua;;' -v "$WEB/tests:/tests:ro" -w /app/src "$IMAGE" luajit /tests/parity/reference.lua "/tests/fixtures/$name" >"$OUT/reference.txt" 2>"$OUT/reference.log" || tail -5 "$OUT/reference.log"
	"$PYTHON" "$WEB/tests/parity/compare.py" "http://127.0.0.1:$PORT" "$fixture" "$OUT/reference.txt"; result $?
done

step "connector for chat applications"
"$PYTHON" "$WEB/tests/mcp-check.py" "http://127.0.0.1:$PORT" "$WEB/presets/raging-swarm-lich.xml" >"$OUT/mcp.txt" 2>&1
code=$?; [ $code -eq 0 ] || grep -v '^ok' "$OUT/mcp.txt" | head -10; result $code

echo
[ "$KEEP" = "--keep" ] && echo "It is running on http://127.0.0.1:$PORT. Stop it with: docker rm -f $NAME"
[ $failed -eq 0 ] && echo "All good." || echo "Something failed, see above."
exit $failed
