#!/usr/bin/env bash
# Reviews the developers' unreleased version before anything of it gets into the preview:
# data against the patch notes, and effects that got lost on the way.
#   review-dev.sh [commit]       default: the newest commit of the upstream branch "dev"
# No running service is changed, but web/ is copied to the host first (deploy.sh --sync), where the
# hourly update builds from once a new version is released: have it in a finished state.
# To take a reviewed commit over, put it into variants.json and run variants.sh reviewed.
set -euo pipefail
HOST="${POB_DOCKER_HOST:-dockerhost}"
REMOTE="${POB_REMOTE_DIR:-pob2-web}"
IMAGE="${POB_ENGINE_IMAGE:-ghcr.io/pathofbuildingcommunity/pathofbuilding-tests:latest}"
WEB="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$(mktemp -d)"
trap 'rm -rf "$OUT"' EXIT
bash "$WEB/scripts/deploy.sh" --sync
PINNED="$(python -c "import json,sys; print(json.load(open(sys.argv[1]))['reviewed']['commit'])" "$WEB/variants.json" | tr -d '\r')"
ssh -o BatchMode=yes "$HOST" bash -s -- "$REMOTE" "$IMAGE" "${1:-origin/dev}" "$PINNED" <<'REMOTE_SCRIPT'
set -euo pipefail
cd "$HOME/$1"; image="$2"; wanted="$3"; pinned="$4"
mkdir -p review
[ -d review/dev/.git ] || git clone -q --filter=blob:none --no-checkout https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2.git review/dev
git -C review/dev fetch -q origin
git -C review/dev checkout -q --detach "$wanted"
echo "reviewing $(git -C review/dev log -1 --format='%h %cs %s')"
echo "in the preview: $pinned; since then:"
git -C review/dev log --format='   %h %cs %s' "$pinned..HEAD" | head -60
dump() { docker run --rm -e HOME=/tmp -e POB_VARIANT="$3" -e LUA_PATH='../runtime/lua/?.lua;../runtime/lua/?/init.lua;;' -v "$PWD/$1:/workdir:ro" -v "$PWD/repo/web:/web:ro" -v "$PWD/review:/review" -w /workdir/src "$image" luajit /web/review/dump.lua "/review/$2.json" >/dev/null 2>&1; }
dump upstream release ""; dump review/dev dev ""; dump review/dev fixed reviewed
REMOTE_SCRIPT
scp -q "$HOST:$REMOTE/review/release.json" "$HOST:$REMOTE/review/dev.json" "$HOST:$REMOTE/review/fixed.json" "$OUT/"
python "$WEB/review/check.py" "$OUT/release.json" "$OUT/dev.json" "$OUT/fixed.json" "$WEB"/review/claims-*.json
