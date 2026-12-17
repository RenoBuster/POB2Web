#!/usr/bin/env bash
# Copies our own code (web/) to the Docker host. The upstream tree (src/, runtime/, spec/)
# is only copied with --all, because it rarely changes.
set -euo pipefail
HOST="${POB_DOCKER_HOST:-dockerhost}"
REMOTE="${POB_REMOTE_DIR:-pob2-web}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
if [ "${1:-}" = "--all" ]; then
	git archive HEAD src runtime/lua spec manifest.xml help.txt changelog.txt | ssh -o BatchMode=yes "$HOST" "mkdir -p $REMOTE/repo && tar -x -C $REMOTE/repo"
fi
tar -c --exclude=.git --exclude=node_modules --exclude=dist --exclude=.vite web | ssh -o BatchMode=yes "$HOST" "mkdir -p $REMOTE/repo && tar -x -C $REMOTE/repo"
