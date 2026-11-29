#!/usr/bin/env bash
# One shot: deploy Lumen Isle to the Steam Frame, start the mirror relay on this Mac, open the tunnels,
# launch Chromium XR on the Frame and drop into VR. Prints the link others on your Wi-Fi can use to watch.
# Usage: tools/play-on-frame.sh            (FRAME_HOST=steamos@frame.local by default)
set -uo pipefail
HOST="${FRAME_HOST:-steamos@frame.local}"
DIR="$(cd "$(dirname "$0")/.." && pwd)"
SSH="ssh -o ConnectTimeout=8 -o BatchMode=yes"
GAMEID=16296126508366299136   # Chromium XR's Steam library shortcut
cd "$DIR"

echo "→ checking the Frame…"
$SSH "$HOST" true 2>/dev/null || { echo "✗ Can't reach $HOST. Wake the headset (and check it's on Wi-Fi), then run this again."; exit 1; }

echo "→ deploying…"
bash tools/deploy.sh || exit 1

echo "→ mirror relay…"
if curl -s --max-time 2 http://127.0.0.1:8091/status | grep -q relay && curl -s --max-time 2 -o /dev/null -w '%{http_code}' http://127.0.0.1:8091/index.html | grep -q 200; then
  echo "  already running"
else
  pkill -f 'tools/mirror-relay.mjs' 2>/dev/null; sleep 0.5
  nohup node tools/mirror-relay.mjs >"${TMPDIR:-/tmp}/lumen-relay.log" 2>&1 &
  sleep 1; echo "  started (log: ${TMPDIR:-/tmp}/lumen-relay.log)"
fi

echo "→ tunnels…"
pkill -f "ssh -f -N .*9222:127.0.0.1:9222 $HOST" 2>/dev/null
pkill -f "ssh -f -N .*8091:127.0.0.1:8091 $HOST" 2>/dev/null
$SSH -f -N -o ExitOnForwardFailure=no -o ServerAliveInterval=15 \
  -L 9222:127.0.0.1:9222 -R 8091:127.0.0.1:8091 "$HOST"

echo "→ Chromium XR on the Frame…"
$SSH "$HOST" "bash -s" <<REMOTE
if curl -s --max-time 2 127.0.0.1:9222/json/version >/dev/null; then echo "  already running"; exit 0; fi
DISPLAY=:0 nohup steam steam://rungameid/$GAMEID >/dev/null 2>&1 &
for i in \$(seq 1 30); do curl -s --max-time 1 127.0.0.1:9222/json/version >/dev/null && { echo "  started"; exit 0; }; sleep 1; done
echo "  ✗ Chromium XR didn't start (is SteamVR running?)"; exit 1
REMOTE
[ $? -eq 0 ] || exit 1

echo "→ entering VR…"
node tools/frame-enter.mjs || echo "  (if the headset shows the title screen, press 'Enter Lumen Isle')"

echo
echo "★ Lumen Isle is running on the Frame."
echo "  Watch on this Mac:          http://localhost:8091/?spectate"
for ip in $(ifconfig | awk '/inet /{print $2}' | grep -v '^127\.'); do
  echo "  Watch from your network:    http://$ip:8091/?spectate"
done
echo "  (T = over-the-shoulder view, F = fullscreen)"
