#!/usr/bin/env bash
# Runs ON the Steam Frame (the "Lumen Isle" Steam library shortcut points here).
# Starts the local game server if it isn't running, then opens Lumen Isle in Chromium XR.
DIR="$(cd "$(dirname "$0")/.." && pwd)"
PORT=8090
up() { python3 -c "import socket,sys; s=socket.socket(); s.settimeout(1); sys.exit(0 if s.connect_ex(('127.0.0.1',$PORT))==0 else 1)"; }
if ! up; then
  nohup setsid python3 "$DIR/tools/serve.py" "$DIR" "$PORT" 127.0.0.1 >"$HOME/.lumen-isle-server.log" 2>&1 </dev/null &
  for i in $(seq 1 20); do up && break; sleep 0.25; done
fi
exec "$HOME/.local/bin/chromium-xr" --new-window "http://localhost:$PORT/"
