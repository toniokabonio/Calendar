#!/bin/bash
# Studio Planner for Mac: stops the background planner and removes the app.
# Your planner data is kept (in the Studio Planner folder in your home folder)
# so installing again picks up where you left off.
set -u
APPDIR="$HOME/Library/Application Support/Studio Planner"
LABEL="com.studioplanner.app"
PORT="__PORT__"
echo "Stopping Studio Planner…"
launchctl bootout "gui/$(id -u)/$LABEL" >/dev/null 2>&1
rm -f "$HOME/Library/LaunchAgents/$LABEL.plist"
rm -rf "$APPDIR/app" "$APPDIR/node"
echo "Done. It no longer runs on this Mac (port $PORT is free)."
echo "Your planner data is still in: $HOME/Studio Planner"
echo "You can close this window."
