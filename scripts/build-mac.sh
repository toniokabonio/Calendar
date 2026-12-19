#!/bin/bash
# Builds the Mac version of Studio Planner: a self-contained folder with the
# app and its own Node, plus the installer you double-click on the Mac.
#
#   FEED_KEY=… scripts/build-mac.sh OUT_DIR
#
# OUT_DIR gets: studio-planner.tar.gz (+ .sha256), Install Studio Planner.command,
# Uninstall Studio Planner.command and planner-timer.1s.sh (menu bar plugin).
# FEED_KEY is the private key for the timer feed and the one-time move; it is
# written into the installer and the plugin, never into the repository.
set -euo pipefail
OUT="${1:?usage: FEED_KEY=… scripts/build-mac.sh OUT_DIR}"
: "${FEED_KEY:?set FEED_KEY}"
NODE_VERSION="${NODE_VERSION:-22.24.0}"
NODE_SHA256="${NODE_SHA256:-3c50870c74752340f1413be9b5005f1b1d71dbbe8e1a890a9425568614a75b5b}"
PORT="${PORT:-3141}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

echo "› Building the app"
cd "$ROOT"
# The build's name: open pages and the updater use it to tell versions apart.
APP_BUILD="$(git rev-parse --short HEAD 2>/dev/null || echo dev)-$(date -u +%Y%m%d%H%M%S)"
export APP_BUILD
STANDALONE=1 npx next build >/dev/null
mkdir -p "$WORK/bundle/app" "$WORK/bundle/node/bin"
cp -R .next/standalone/. "$WORK/bundle/app/"
mkdir -p "$WORK/bundle/app/.next"
cp -R .next/static "$WORK/bundle/app/.next/static"
[ -d public ] && cp -R public "$WORK/bundle/app/public"
# Linux-only image libraries and any env files don't belong on the Mac.
rm -rf "$WORK/bundle/app/node_modules/@img" "$WORK/bundle/app/node_modules/sharp"
find "$WORK/bundle/app" -maxdepth 1 -name '.env*' -delete

echo "› Adding Node $NODE_VERSION for Apple silicon"
NODE_TGZ="node-v$NODE_VERSION-darwin-arm64.tar.gz"
curl -fsSL -o "$WORK/$NODE_TGZ" "https://nodejs.org/dist/v$NODE_VERSION/$NODE_TGZ"
echo "$NODE_SHA256  $WORK/$NODE_TGZ" | sha256sum -c - >/dev/null
tar -xzf "$WORK/$NODE_TGZ" -C "$WORK" "node-v$NODE_VERSION-darwin-arm64/bin/node" "node-v$NODE_VERSION-darwin-arm64/LICENSE"
mv "$WORK/node-v$NODE_VERSION-darwin-arm64/bin/node" "$WORK/bundle/node/bin/node"
mv "$WORK/node-v$NODE_VERSION-darwin-arm64/LICENSE" "$WORK/bundle/node/LICENSE"
echo "$APP_BUILD" > "$WORK/bundle/app/VERSION"
# The background updater installs the versions Claude sends (see scripts/mac/update.sh).
cp "$ROOT/scripts/mac/update.sh" "$WORK/bundle/updater.sh" && chmod 755 "$WORK/bundle/updater.sh"

echo "› Packing"
mkdir -p "$OUT"
tar -czf "$OUT/studio-planner.tar.gz" -C "$WORK/bundle" app node updater.sh
sha256sum "$OUT/studio-planner.tar.gz" | awk '{print $1}' > "$OUT/studio-planner.tar.gz.sha256"
for f in install uninstall; do
  name=$([ $f = install ] && echo "Install Studio Planner.command" || echo "Uninstall Studio Planner.command")
  sed -e "s|__FEED_KEY__|$FEED_KEY|g" -e "s|__PORT__|$PORT|g" "$ROOT/scripts/mac/$f.command" > "$OUT/$name"
  chmod 755 "$OUT/$name"
done
npx tsx -e "
import { swiftBarPlugin } from '$ROOT/lib/menubar';
import { writeFileSync } from 'node:fs';
writeFileSync('$OUT/planner-timer.1s.sh', swiftBarPlugin('http://localhost:$PORT', process.env.FEED_KEY!), { mode: 0o755 });
"
ls -la "$OUT"
