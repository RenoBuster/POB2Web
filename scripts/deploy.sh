#!/usr/bin/env bash
# Puts our own code (web/) on the Docker host and rebuilds the service there.
# The upstream calculation engine is handled by update.sh on the host itself.
#   deploy.sh          copy web/, rebuild, self-check, go live
#   deploy.sh --sync   only copy web/ (the engine bridge is picked up after a container restart in dev mode)
set -euo pipefail
HOST="${POB_DOCKER_HOST:-dockerhost}"
REMOTE="${POB_REMOTE_DIR:-pob2-web}"
TRACK="${POB_TRACK:-master}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
# Catch mistakes here, before anything is copied.
if [ -d web/server/node_modules ] && [ -d web/app/node_modules ]; then
	(cd web/server && npx tsc -p . --noEmit) && (cd web/app && npx tsc -p . --noEmit) || { echo "type check failed, nothing was deployed"; exit 1; }
fi
tar -c --exclude=.git --exclude=node_modules --exclude=dist --exclude=.vite --exclude=web/state web | ssh -o BatchMode=yes "$HOST" "mkdir -p $REMOTE/repo && rm -rf $REMOTE/repo/web.new && mkdir $REMOTE/repo/web.new && tar -x -C $REMOTE/repo/web.new && rm -rf $REMOTE/repo/web.old && { [ ! -d $REMOTE/repo/web ] || mv $REMOTE/repo/web $REMOTE/repo/web.old; } && mv $REMOTE/repo/web.new/web $REMOTE/repo/web && rm -rf $REMOTE/repo/web.new $REMOTE/repo/web.old"
[ "${1:-}" = "--sync" ] && exit 0
ssh -o BatchMode=yes "$HOST" "POB_HOME=\$HOME/$REMOTE POB_TRACK=$TRACK bash \$HOME/$REMOTE/repo/web/scripts/update.sh --force; tail -n 3 \$HOME/$REMOTE/state/update.json 2>/dev/null"
# What the self-check noticed without calling it a failure, e.g. a ready-made build that new game data has made invalid.
ssh -o BatchMode=yes "$HOST" "grep -h '\"checks\"' \$HOME/$REMOTE/state/selfcheck.json; sed -n '/\"notes\"/,/\]/p' \$HOME/$REMOTE/state/selfcheck.json"
