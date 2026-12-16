#!/usr/bin/env bash
# Sends JSON-lines requests (stdin or file argument) to a fresh engine worker on the Docker host.
# Engine log goes to stderr; pass QUIET=1 to drop it.
set -euo pipefail
HOST="${POB_DOCKER_HOST:-dockerhost}"
REMOTE="${POB_REMOTE_DIR:-pob2-web}"
IMAGE="${POB_ENGINE_IMAGE:-ghcr.io/pathofbuildingcommunity/pathofbuilding-tests:latest}"
ERR="/dev/stderr"; [ "${QUIET:-}" = "1" ] && ERR="/dev/null"
cat "${1:-/dev/stdin}" | ssh -o BatchMode=yes "$HOST" "cd $REMOTE && docker run --rm -i -e HOME=/tmp -e LUA_PATH='../runtime/lua/?.lua;../runtime/lua/?/init.lua;;' -e POB_ENGINE_PATH=/web/engine -v \$PWD/upstream:/workdir:ro -v \$PWD/repo/web:/web:ro -v \$PWD/scratch:/scratch:ro -w /workdir/src $IMAGE luajit /web/engine/worker.lua 2>$ERR"
