#!/bin/bash
# Studio Planner's background updater (launchd agent com.studioplanner.updater).
# When a new version arrives in ~/Studio Planner/updates it installs it and
# restarts the planner; if the new version doesn't start, it puts the old one
# back. A new version is two files, the checksum written last:
#   studio-planner.tar.gz         (app + node + this updater)
#   studio-planner.tar.gz.sha256  (its SHA-256)
# The result goes to ~/Studio Planner/updates/last-update.txt and logs/update.log.
set -u
APPDIR="$HOME/Library/Application Support/Studio Planner"
DATADIR="$HOME/Studio Planner"
UPD="$DATADIR/updates"
LABEL="com.studioplanner.app"
PORT="${STUDIO_PLANNER_PORT:-3141}"
PKG="$UPD/studio-planner.tar.gz"
SUM="$PKG.sha256"
LOG="$DATADIR/logs/update.log"

mkdir -p "$UPD" "$DATADIR/logs"
[ -f "$PKG" ] && [ -f "$SUM" ] || exit 0

# One run at a time (a lock older than 10 minutes is left over from a crash).
LOCK="$UPD/.lock"
if ! mkdir "$LOCK" 2>/dev/null; then
  [ -n "$(find "$LOCK" -maxdepth 0 -mmin +10 2>/dev/null)" ] || exit 0
  rm -rf "$LOCK" && mkdir "$LOCK" || exit 0
fi
trap 'rm -rf "$LOCK"' EXIT

stamp() { date '+%Y-%m-%d %H:%M:%S'; }
log() { echo "$(stamp) $*" >> "$LOG"; }
report() {
  printf '%s %s\n' "$(stamp)" "$*" > "$UPD/last-update.txt"
  log "$*"
}
sha() { if command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1"; else sha256sum "$1"; fi | awk '{print $1}'; }
cleanup() { rm -rf "$APPDIR/.new" "$APPDIR/.old"; rm -f "$PKG" "$SUM" "$UPD"/.part.* "$UPD"/.incoming*; }
# Is the planner answering? With a build name: is it that build (so an old
# server that hasn't quit yet doesn't count)?
running() {
  for _ in $(seq 1 60); do
    if [ -n "${1:-}" ]; then
      curl -fsS -m 5 "http://127.0.0.1:$PORT/api/version" 2>/dev/null | grep -qF "\"build\":\"$1\"" &&
        curl -fsS -o /dev/null -m 10 "http://127.0.0.1:$PORT/week" 2>/dev/null && return 0
    else
      curl -fsS -o /dev/null -m 5 "http://127.0.0.1:$PORT/week" 2>/dev/null && return 0
    fi
    sleep 0.5
  done
  return 1
}

want="$(awk '{print $1; exit}' "$SUM")"
have="$(sha "$PKG")"
if [ "$want" != "$have" ]; then
  report "Update rejected: the file was incomplete or damaged (checksum didn't match). Still on the old version."
  cleanup
  exit 1
fi

log "Installing update…"
rm -rf "$APPDIR/.new" && mkdir -p "$APPDIR/.new" || { report "Update failed: couldn't prepare the app folder."; exit 1; }
if ! tar -xzf "$PKG" -C "$APPDIR/.new" || [ ! -f "$APPDIR/.new/app/server.js" ] || [ ! -x "$APPDIR/.new/node/bin/node" ]; then
  report "Update failed: couldn't unpack it. Still on the old version."
  cleanup
  exit 1
fi
xattr -dr com.apple.quarantine "$APPDIR/.new" 2>/dev/null
if ! "$APPDIR/.new/node/bin/node" -v >/dev/null 2>&1; then
  report "Update failed: its Node didn't run. Still on the old version."
  cleanup
  exit 1
fi

NEWBUILD="$(tr -d '[:space:]' < "$APPDIR/.new/app/VERSION" 2>/dev/null)"

# Swap in the new version, keeping the old one until the new one answers.
rm -rf "$APPDIR/.old" && mkdir "$APPDIR/.old"
mv "$APPDIR/app" "$APPDIR/.old/app" 2>/dev/null
mv "$APPDIR/node" "$APPDIR/.old/node" 2>/dev/null
mv "$APPDIR/.new/app" "$APPDIR/app" && mv "$APPDIR/.new/node" "$APPDIR/node"
launchctl kickstart -k "gui/$(id -u)/$LABEL" >/dev/null 2>&1

if running "$NEWBUILD"; then
  # The updater can update itself too (swapped by rename, so this run is unaffected).
  if [ -f "$APPDIR/.new/updater.sh" ]; then
    cp "$APPDIR/.new/updater.sh" "$APPDIR/updater.sh.tmp" && chmod 755 "$APPDIR/updater.sh.tmp" && mv "$APPDIR/updater.sh.tmp" "$APPDIR/updater.sh"
  fi
  report "Installed version ${NEWBUILD:-?}."
  cleanup
  exit 0
fi

# The new version didn't come up: put the old one back.
rm -rf "$APPDIR/app" "$APPDIR/node"
mv "$APPDIR/.old/app" "$APPDIR/app" && mv "$APPDIR/.old/node" "$APPDIR/node"
launchctl kickstart -k "gui/$(id -u)/$LABEL" >/dev/null 2>&1
if running; then
  report "Update failed: the new version didn't start, so the old one is back (details in logs/app.log)."
else
  report "Update failed and the old version didn't restart either. Double-click Install Studio Planner.command to repair it."
fi
cleanup
exit 1
