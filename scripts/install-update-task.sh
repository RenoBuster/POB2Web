#!/usr/bin/env bash
# Installs (or removes) the automatic update task on the Docker host: a cron entry for the
# current user that runs update.sh once an hour.
#   install-update-task.sh            install or refresh
#   install-update-task.sh --remove   remove
set -euo pipefail

HOME_DIR="${POB_HOME:-$HOME/pob2-web}"
if [ -f "$HOME_DIR/settings.env" ]; then . "$HOME_DIR/settings.env"; fi
TRACK="${POB_TRACK:-master}"
MARK="# pob2-web update task"
LINE="23 * * * * POB_HOME=$HOME_DIR /bin/bash $HOME_DIR/repo/web/scripts/update.sh >> $HOME_DIR/state/update.log 2>&1 $MARK"

current="$(crontab -l 2>/dev/null | grep -vF "$MARK" || true)"
if [ "${1:-}" = "--remove" ]; then
	printf '%s\n' "$current" | sed '/^$/d' | crontab -
	echo "update task removed"
	exit 0
fi
mkdir -p "$HOME_DIR/state"
{ printf '%s\n' "$current" | sed '/^$/d'; echo "$LINE"; } | crontab -
echo "update task installed: every hour at minute 23, following upstream branch '$TRACK'"
crontab -l | grep -F "$MARK"
