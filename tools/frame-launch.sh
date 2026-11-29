#!/usr/bin/env bash
# Runs ON the Steam Frame (the "Lumen Isle" Steam library shortcut points here).
# Starts the game server and the mirror (http://lumen.local:8091/?spectate), then opens Lumen Isle in Chromium XR.
DIR="$(cd "$(dirname "$0")/.." && pwd)"
bash "$DIR/tools/update.sh" || true
bash "$DIR/tools/frame-services.sh"
exec "$HOME/.local/bin/chromium-xr" --new-window "http://localhost:8090/"
