#!/usr/bin/env bash
# Remove Lumen Isle from the Steam Frame (keeps Chromium XR; its own uninstaller is in ~/.local/state).
SHARE="$HOME/.local/share/lumen-isle"
pkill -f 'lumen-isle/tools/serve.py' 2>/dev/null; pkill -f 'tools/mirror_relay.py' 2>/dev/null; pkill -f 'avahi-publish -a -R lumen.local' 2>/dev/null
[ -f "$SHARE/steam-shortcut.py" ] && python3 "$SHARE/steam-shortcut.py" remove "Lumen Isle" "$SHARE/steam-appid"
rm -rf "$HOME/lumen-isle" "$SHARE" "$HOME/.config/lumen-isle"
echo "Lumen Isle removed. (Your saved coins/furniture live in Chromium XR's profile and are left alone.)"
