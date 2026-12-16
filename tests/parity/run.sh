#!/usr/bin/env bash
# Runs every test build through the unmodified engine and compares the live web version with it.
#   bash web/tests/parity/run.sh [base url]
set -euo pipefail
HOST="${POB_DOCKER_HOST:-dockerhost}"
REMOTE="${POB_REMOTE_DIR:-pob2-web}"
IMAGE="${POB_ENGINE_IMAGE:-ghcr.io/pathofbuildingcommunity/pathofbuilding-tests:latest}"
BASE="${1:-http://127.0.0.1:8092}"
HERE="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$(mktemp -d)"
trap 'rm -rf "$OUT"' EXIT
result=0
for fixture in "$HERE"/fixtures/*.xml; do
	name="$(basename "$fixture" .xml)"
	ssh -o BatchMode=yes "$HOST" "cd $REMOTE && docker run --rm -e HOME=/tmp -e LUA_PATH='../runtime/lua/?.lua;../runtime/lua/?/init.lua;;' -v \$PWD/upstream:/workdir:ro -v \$PWD/repo/web:/web:ro -w /workdir/src $IMAGE luajit /web/tests/parity/reference.lua /web/tests/fixtures/$name.xml 2>/dev/null" > "$OUT/$name.txt"
	[ -s "$OUT/$name.txt" ] || { echo "$name: the reference run produced nothing"; result=1; continue; }
	python "$HERE/parity/compare.py" "$BASE" "$fixture" "$OUT/$name.txt" || result=1
done
exit $result
