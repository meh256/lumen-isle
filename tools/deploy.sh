#!/usr/bin/env bash
# Deploy Lumen Isle to the Steam Frame and make sure it is served at http://localhost:8090 ON the Frame
# (127.0.0.1 only; localhost is a secure context, so WebXR works). Idempotent.
# Usage: tools/deploy.sh            (FRAME_HOST=steamos@frame.local by default)
set -euo pipefail
HOST="${FRAME_HOST:-steamos@frame.local}"
PORT="${FRAME_PORT:-8090}"
SRC="$(cd "$(dirname "$0")/.." && pwd)"
SSH="ssh -o ConnectTimeout=10 -o BatchMode=yes"

rsync -az --delete -e "$SSH" \
  --exclude '.git' --exclude '/*.png' --exclude '.dev' --exclude '.version' --exclude '.DS_Store' --exclude 'node_modules' \
  "$SRC/" "$HOST:lumen-isle/"
$SSH "$HOST" "touch ~/lumen-isle/.dev"   # developer deploy: the Steam tile won't auto-update over it

# Reuse the server if something already listens on 127.0.0.1:$PORT, otherwise start it detached.
$SSH "$HOST" "PORT=$PORT bash -s" <<'REMOTE'
set -e
up() { python3 - <<PY
import socket,sys
s=socket.socket(); s.settimeout(1)
sys.exit(0 if s.connect_ex(('127.0.0.1',$PORT))==0 else 1)
PY
}
if up; then
  echo "server: already running on 127.0.0.1:$PORT"
else
  cd "$HOME/lumen-isle"
  nohup setsid python3 "$HOME/lumen-isle/tools/serve.py" "$HOME/lumen-isle" "$PORT" 127.0.0.1 \
    >"$HOME/.lumen-isle-server.log" 2>&1 < /dev/null &
  for i in 1 2 3 4 5 6 7 8 9 10; do up && break; sleep 0.3; done
  up && echo "server: started on 127.0.0.1:$PORT" || { echo "server: FAILED to start"; cat "$HOME/.lumen-isle-server.log"; exit 1; }
fi
python3 - <<PY
import urllib.request
r=urllib.request.urlopen('http://127.0.0.1:$PORT/index.html',timeout=5)
print('check: GET /index.html ->', r.status, r.headers.get('Cache-Control'))
PY
REMOTE
echo "deployed $SRC -> $HOST:~/lumen-isle  (http://localhost:$PORT on the Frame)"
