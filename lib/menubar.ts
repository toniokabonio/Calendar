import type { TimerState } from './timerstore';

/** What the menu bar plugin reads: a few plain lines that a shell script can use. */
export function timerFeedText(t: TimerState | null): string {
  if (!t) return 'none\n';
  const label = t.label.replace(/[\r\n|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Focus hour';
  return `running\n${Math.round(t.endsAt / 1000)}\n${Math.round(t.startedAt / 1000)}\n${label}\n`;
}

/**
 * The SwiftBar plugin. SwiftBar runs it every second; it asks the planner for
 * the timer every 15 seconds (20 when none is running) in the background and
 * counts down by itself in between, so the menu bar never waits on the network.
 */
export function swiftBarPlugin(origin: string, key: string): string {
  return `#!/bin/bash
# <xbar.title>Studio Planner timer</xbar.title>
# <xbar.desc>The Hourly builder's countdown in the menu bar.</xbar.desc>
# <swiftbar.hideAbout>true</swiftbar.hideAbout>
# <swiftbar.hideRunInTerminal>true</swiftbar.hideRunInTerminal>
# <swiftbar.hideLastUpdated>true</swiftbar.hideLastUpdated>
# <swiftbar.hideDisablePlugin>true</swiftbar.hideDisablePlugin>
# <swiftbar.hideSwiftBar>true</swiftbar.hideSwiftBar>

FEED="${origin}/api/feed/timer"
KEY="${key}"
APP="${origin}/plan"
CACHE="\${TMPDIR:-/tmp}/studio-planner-timer.txt"

# Menu actions: +5 min or Stop, then show the new state straight away.
if [ -n "$1" ]; then
  curl -fsS -m 10 -X POST -H "x-feed-key: $KEY" "$FEED?action=$1" -o "$CACHE.tmp" && mv "$CACHE.tmp" "$CACHE"
  exit 0
fi

now=$(date +%s)
state=$(head -n1 "$CACHE" 2>/dev/null)
changed=$(stat -f %m "$CACHE" 2>/dev/null || echo 0)
every=15
[ "$state" = "none" ] && every=20
if [ ! -s "$CACHE" ]; then
  curl -fsS -m 5 -H "x-feed-key: $KEY" "$FEED" -o "$CACHE.tmp" && mv "$CACHE.tmp" "$CACHE"
elif [ $((now - changed)) -ge $every ]; then
  # Check in the background so the countdown never stutters.
  touch "$CACHE"
  ( curl -fsS -m 10 -H "x-feed-key: $KEY" "$FEED" -o "$CACHE.tmp" && mv "$CACHE.tmp" "$CACHE" ) >/dev/null 2>&1 &
fi

state=$(sed -n 1p "$CACHE" 2>/dev/null)
if [ "$state" != "running" ]; then
  echo "◷ | size=13"
  echo "---"
  echo "No timer running"
  echo "Open Hourly builder | href=$APP"
  exit 0
fi

ends=$(sed -n 2p "$CACHE")
label=$(sed -n 4p "$CACHE")
short="$label"
[ \${#short} -gt 24 ] && short="\${short:0:23}…"
left=$((ends - now))
if [ $left -le 0 ]; then
  # One chime when the hour ends (not again for the same hour).
  if [ $left -gt -30 ] && [ "$(cat "$CACHE.rang" 2>/dev/null)" != "$ends" ]; then
    echo "$ends" > "$CACHE.rang"
    ( afplay /System/Library/Sounds/Glass.aiff >/dev/null 2>&1 & )
  fi
  echo "✓ Hour's up · $short | color=#e5484d"
else
  printf "⏱ %02d:%02d  %s | font=Menlo size=12\\n" $((left / 60)) $((left % 60)) "$short"
fi
echo "---"
echo "$label | disabled=true"
echo "+5 min | bash=\\"$0\\" param1=plus5 terminal=false refresh=true"
echo "Stop | bash=\\"$0\\" param1=stop terminal=false refresh=true"
echo "---"
echo "Open Hourly builder | href=$APP"
`;
}
