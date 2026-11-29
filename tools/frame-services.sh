#!/usr/bin/env bash
# Runs ON the Steam Frame. Idempotent: makes sure these are running, starting whatever isn't.
#   - game server   http://localhost:8090        (127.0.0.1 only; localhost is a secure context for WebXR)
#   - mirror relay  http://lumen.local:8091/?spectate  (whole local network)
#   - lumen.local   Bonjour/mDNS name for this headset
DIR="$(cd "$(dirname "$0")/.." && pwd)"
up() { python3 -c "import socket,sys; s=socket.socket(); s.settimeout(1); sys.exit(0 if s.connect_ex(('127.0.0.1',$1))==0 else 1)"; }
start() { nohup setsid "$@" </dev/null >/dev/null 2>&1 & }

if ! up 8090; then
  nohup setsid python3 "$DIR/tools/serve.py" "$DIR" 8090 127.0.0.1 >"$HOME/.lumen-isle-server.log" 2>&1 </dev/null &
fi
if [ -e "$HOME/.config/lumen-isle/no-mirror" ]; then
  pkill -f 'tools/mirror_relay.py' 2>/dev/null; pkill -f 'avahi-publish -a -R lumen.local' 2>/dev/null
  echo "game: http://localhost:8090   mirror: off (~/.config/lumen-isle/no-mirror)"; exit 0
fi
if ! curl -s --max-time 1 http://127.0.0.1:8091/status | grep -q relay; then
  nohup setsid python3 "$DIR/tools/mirror_relay.py" "$DIR" 8091 0.0.0.0 >"$HOME/.lumen-isle-mirror.log" 2>&1 </dev/null &
fi
IP="$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for(i=1;i<NF;i++) if($i=="src") print $(i+1)}')"
if [ -n "$IP" ] && command -v avahi-publish >/dev/null && ! pgrep -f "avahi-publish -a -R lumen.local $IP" >/dev/null; then
  pkill -f 'avahi-publish -a -R lumen.local' 2>/dev/null
  start avahi-publish -a -R lumen.local "$IP"
fi
for i in $(seq 1 20); do up 8090 && up 8091 && break; sleep 0.25; done
echo "game: http://localhost:8090   mirror: http://lumen.local:8091/?spectate (or http://${IP:-frame.local}:8091/?spectate)"
