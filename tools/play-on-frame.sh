#!/usr/bin/env bash
# One shot from the Mac: deploy Lumen Isle to the Steam Frame, start its game server + mirror relay there,
# launch Chromium XR and drop into VR. The mirror runs on the headset itself:
#   http://lumen.local:8091/?spectate   (anyone on the same Wi-Fi)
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

echo "→ game server + mirror on the Frame…"
# retire the old Mac-side relay / lumen.local alias / tunnels if they're still around
pkill -f 'tools/mirror-relay.mjs' 2>/dev/null; pkill -f 'dns-sd -P Lumen' 2>/dev/null
pkill -f 'lumen-tunnel-loop' 2>/dev/null; pkill -f "ssh .*9222:127.0.0.1:9222 .*$HOST" 2>/dev/null
sleep 1
MSG="$($SSH "$HOST" 'bash ~/lumen-isle/tools/frame-services.sh')" || exit 1
echo "  $MSG"

echo "→ DevTools tunnel (auto-reconnecting)…"
nohup bash -c "exec -a lumen-tunnel-loop bash -c 'while true; do ssh -N -o BatchMode=yes -o ConnectTimeout=8 \
  -o ServerAliveInterval=5 -o ServerAliveCountMax=3 -o ExitOnForwardFailure=yes \
  -L 9222:127.0.0.1:9222 $HOST; sleep 3; done'" >/dev/null 2>&1 &

echo "→ Chromium XR on the Frame…"
$SSH "$HOST" "bash -s" <<REMOTE
if curl -s --max-time 2 127.0.0.1:9222/json/version >/dev/null; then echo "  already running"; exit 0; fi
DISPLAY=:0 nohup steam steam://rungameid/$GAMEID >/dev/null 2>&1 &
for i in \$(seq 1 30); do curl -s --max-time 1 127.0.0.1:9222/json/version >/dev/null && { echo "  started"; exit 0; }; sleep 1; done
echo "  ✗ Chromium XR didn't start (is SteamVR running?)"; exit 1
REMOTE
[ $? -eq 0 ] || exit 1
for i in $(seq 1 15); do curl -s --max-time 1 127.0.0.1:9222/json/version >/dev/null && break; sleep 1; done

echo "→ entering VR…"
node tools/frame-enter.mjs || echo "  (if the headset shows the title screen, press 'Enter Lumen Isle')"

echo
echo "★ Lumen Isle is running on the Frame."
echo "  Watch from any device on your Wi-Fi:  http://lumen.local:8091/?spectate"
echo "  (T = over-the-shoulder view, F = fullscreen)"
