#!/usr/bin/env bash
# Builds and starts the preview variants on the Docker host, each as a site of its own next to the
# live one. The live site, its settings and its update task are not touched.
#   variants.sh [reviewed|notes]     all variants, or only the one named
#   variants.sh --stop [name]        stop and remove them again
#
# reviewed   the developers' unreleased version at a fixed, reviewed commit, with corrections (engine/changes/reviewed.lua)
# notes      the released version with the patch notes entered (engine/changes/notes.lua)
#
# The commits are fixed in variants.json on purpose: new upstream changes only get in after a review
# with scripts/review-dev.sh.
set -euo pipefail
HOST="${POB_DOCKER_HOST:-dockerhost}"
REMOTE="${POB_REMOTE_DIR:-pob2-web}"
WEB="$(cd "$(dirname "$0")/.." && pwd)"
STOP=""; [ "${1:-}" = "--stop" ] && { STOP=1; shift; }
read_value() { python -c "import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]][sys.argv[3]])" "$WEB/variants.json" "$1" "$2" | tr -d '\r'; }
[ -n "$STOP" ] || bash "$WEB/scripts/deploy.sh" --sync
for name in ${1:-reviewed notes}; do
	if [ -n "$STOP" ]; then
		ssh -o BatchMode=yes "$HOST" "docker rm -f pob2-web-$name >/dev/null 2>&1; docker rmi pob2-web:$name >/dev/null 2>&1; echo '$name stopped'"
		continue
	fi
	commit="$(read_value "$name" commit)"; port="$(read_value "$name" port)"
	ssh -o BatchMode=yes "$HOST" bash -s -- "$REMOTE" "$name" "$commit" "$port" <<'REMOTE_SCRIPT'
set -euo pipefail
cd "$HOME/$1"; name="$2"; commit="$3"; port="$4"
dir="variants/$name"
if [ ! -d "$dir/.git" ]; then
	mkdir -p variants
	git clone -q --filter=blob:none --no-checkout https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2.git "$dir"
fi
git -C "$dir" cat-file -e "$commit^{commit}" 2>/dev/null || git -C "$dir" fetch -q origin
git -C "$dir" checkout -q --detach "$commit"
echo "$name: building from $(git -C "$dir" log -1 --format='%h %cs %s')"
docker build -q --build-context "upstream=$dir" -t "pob2-web:$name-candidate" repo/web >/dev/null
report="$(docker run --rm --init -e POB_VARIANT="$name" "pob2-web:$name-candidate" node dist/selfcheck.js 2>/dev/null)" || { echo "$report"; echo "$name: the self-check failed, the previous version stays"; docker rmi "pob2-web:$name-candidate" >/dev/null; exit 1; }
echo "$report" | grep '"checks"'; echo "$report" | sed -n '/"notes"/,/\]/p'
docker tag "pob2-web:$name-candidate" "pob2-web:$name"; docker rmi "pob2-web:$name-candidate" >/dev/null
docker rm -f "pob2-web-$name" >/dev/null 2>&1 || true
docker run -d --init --name "pob2-web-$name" --restart unless-stopped --security-opt no-new-privileges:true \
	-p "$port:8092" -e POB_VARIANT="$name" -e POB_MAX_WORKERS=2 "pob2-web:$name" >/dev/null
for _ in $(seq 1 30); do curl -fs "localhost:$port/api/health" >/dev/null && break; sleep 1; done
curl -fs "localhost:$port/api/health" >/dev/null && echo "$name: running on port $port"
REMOTE_SCRIPT
done
