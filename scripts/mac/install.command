#!/bin/bash
# Studio Planner for Mac: installs or updates the planner so it runs in the
# background on this Mac (it starts by itself when you log in).
# Double-click this file in Finder. Your planner stays on this Mac, in the
# "Studio Planner" folder in your home folder (data, daily backups, logs).
# The app itself lives in ~/Library/Application Support/Studio Planner.
set -u
cd "$(dirname "$0")" || exit 1
HERE="$(pwd)"
APPDIR="$HOME/Library/Application Support/Studio Planner"
LABEL="com.studioplanner.app"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
ULABEL="com.studioplanner.updater"
UPLIST="$HOME/Library/LaunchAgents/$ULABEL.plist"
PORT="__PORT__"
KEY="__FEED_KEY__"
ONLINE="https://calendar-plum-omega.vercel.app"
DATADIR="$HOME/Studio Planner"
DATA="$DATADIR/data.json"

fail() {
  echo
  echo "Something went wrong: $1"
  echo "Send Claude a screenshot of this window."
  read -r -p "Press Return to close. " _
  exit 1
}

echo "Installing Studio Planner…"
[ -f "$HERE/studio-planner.tar.gz" ] || fail "studio-planner.tar.gz is missing from this folder."
mkdir -p "$APPDIR" "$DATADIR/inbox" "$DATADIR/logs" "$DATADIR/updates" "$HOME/Library/LaunchAgents" || fail "couldn't create the app folders"

# Unpack the new version beside the old one, stop the old one, then swap.
rm -rf "$APPDIR/.new" && mkdir "$APPDIR/.new" || fail "couldn't prepare the app folder"
tar -xzf "$HERE/studio-planner.tar.gz" -C "$APPDIR/.new" || fail "couldn't unpack the app"
if [ -f "$APPDIR/.new/updater.sh" ]; then
  cp "$APPDIR/.new/updater.sh" "$APPDIR/updater.sh" && chmod 755 "$APPDIR/updater.sh" || fail "couldn't put the updater in place"
fi
launchctl bootout "gui/$(id -u)/$LABEL" >/dev/null 2>&1 && sleep 1
rm -rf "$APPDIR/app" "$APPDIR/node"
mv "$APPDIR/.new/app" "$APPDIR/app" && mv "$APPDIR/.new/node" "$APPDIR/node" && rm -rf "$APPDIR/.new" || fail "couldn't put the app in place"
xattr -dr com.apple.quarantine "$APPDIR" 2>/dev/null
"$APPDIR/node/bin/node" -v >/dev/null 2>&1 || fail "the app's Node didn't start"

# Earlier versions kept the data inside Application Support; move it to the
# Studio Planner folder in your home folder.
if [ -d "$APPDIR/data" ] && [ ! -s "$DATA" ]; then
  echo "Moving your planner to ~/Studio Planner…"
  mv "$APPDIR/data"/* "$DATADIR"/ 2>/dev/null
  rmdir "$APPDIR/data" 2>/dev/null
  rm -rf "$APPDIR/logs"
fi
# Never fall back to the (older) online copy while the Mac's own planner is still in the old place.
[ -s "$APPDIR/data/data.json" ] && fail "couldn't move your planner to the Studio Planner folder in your home folder"

# Requests Claude left for you (to-dos, work log entries) go to the app's inbox.
if [ -d "$HERE/inbox" ]; then
  for f in "$HERE"/inbox/*.json; do [ -f "$f" ] && mv "$f" "$DATADIR/inbox/"; done
fi

# First install only: bring your planner over from the online copy.
if [ ! -s "$DATA" ]; then
  echo "Copying your planner from the online copy…"
  curl -fsS -m 60 -H "x-feed-key: $KEY" "$ONLINE/api/feed/move" -o "$DATA.download" || fail "couldn't download your planner"
  "$APPDIR/node/bin/node" -e '
    const d = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    if (!Array.isArray(d.clients) || !Array.isArray(d.tasks)) process.exit(1);
    console.log(`  ${d.clients.length} clients, ${d.projects.length} projects, ${d.tasks.length} tasks`);
  ' "$DATA.download" || fail "the download didn't look like your planner"
  mv "$DATA.download" "$DATA"
else
  echo "Keeping the planner that's already on this Mac."
fi

cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$APPDIR/node/bin/node</string>
    <string>$APPDIR/app/server.js</string>
  </array>
  <key>WorkingDirectory</key><string>$APPDIR/app</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>NODE_ENV</key><string>production</string>
    <key>PORT</key><string>$PORT</string>
    <key>HOSTNAME</key><string>127.0.0.1</string>
    <key>DATA_FILE</key><string>$DATA</string>
    <key>TIMER_FEED_KEY</key><string>$KEY</string>
    <key>APP_TIMEZONE</key><string>America/New_York</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ProcessType</key><string>Interactive</string>
  <key>StandardOutPath</key><string>$DATADIR/logs/app.log</string>
  <key>StandardErrorPath</key><string>$DATADIR/logs/app.log</string>
</dict>
</plist>
PLIST
plutil -lint "$PLIST" >/dev/null || fail "the background service settings didn't check out"
launchctl bootstrap "gui/$(id -u)" "$PLIST" || fail "macOS didn't start the background service"

echo "Starting…"
for _ in $(seq 1 60); do
  curl -fsS -o /dev/null "http://127.0.0.1:$PORT/week" 2>/dev/null && break
  sleep 0.5
done
curl -fsS -o /dev/null "http://127.0.0.1:$PORT/week" || fail "the planner didn't start (details in $DATADIR/logs/app.log)"

# Updates from Claude: a small background helper installs any new version that
# arrives in ~/Studio Planner/updates (and puts the old one back if it fails).
if [ -f "$APPDIR/updater.sh" ]; then
  launchctl bootout "gui/$(id -u)/$ULABEL" >/dev/null 2>&1
  cat > "$UPLIST" <<UPLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$ULABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>$APPDIR/updater.sh</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>STUDIO_PLANNER_PORT</key><string>$PORT</string>
    <key>PATH</key><string>/usr/bin:/bin:/usr/sbin:/sbin</string>
  </dict>
  <key>WatchPaths</key>
  <array>
    <string>$DATADIR/updates</string>
  </array>
  <key>StartInterval</key><integer>120</integer>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>$DATADIR/logs/update.log</string>
  <key>StandardErrorPath</key><string>$DATADIR/logs/update.log</string>
</dict>
</plist>
UPLIST
  plutil -lint "$UPLIST" >/dev/null || fail "the updater's settings didn't check out"
  launchctl bootstrap "gui/$(id -u)" "$UPLIST" || fail "macOS didn't start the updater"
fi

# Menu bar timer: point the SwiftBar plugin at this Mac.
if [ -f "$HERE/planner-timer.1s.sh" ]; then
  mkdir -p "$HOME/Documents/SwiftBar"
  cp "$HERE/planner-timer.1s.sh" "$HOME/Documents/SwiftBar/planner-timer.1s.sh" && chmod 755 "$HOME/Documents/SwiftBar/planner-timer.1s.sh"
  rm -f "${TMPDIR:-/tmp}/studio-planner-timer.txt"
  open -g "swiftbar://refreshallplugins" >/dev/null 2>&1
fi

# Leftovers from copying the app onto this Mac.
rm -f "$HERE"/.part.[0-9][0-9] 2>/dev/null

open "http://localhost:$PORT/week"
echo
echo "Done. Studio Planner is running on this Mac at http://localhost:$PORT"
echo "It starts by itself when you log in, and installs updates from Claude by itself."
echo "You can close this window."
