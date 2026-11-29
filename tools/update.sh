#!/usr/bin/env bash
# Runs ON the Frame before each launch: if GitHub has a newer Lumen Isle, download it (quietly, time-limited).
# Skipped when ~/lumen-isle/.dev exists (a developer deploy) or ~/.config/lumen-isle/no-update exists.
REPO=meh256/lumen-isle
DIR="$(cd "$(dirname "$0")/.." && pwd)"
[ -e "$DIR/.dev" ] || [ -e "$HOME/.config/lumen-isle/no-update" ] && exit 0
SHA="$(curl -fsS --max-time 4 -H 'Accept: application/vnd.github.sha' "https://api.github.com/repos/$REPO/commits/main" 2>/dev/null)" || exit 0
[[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || exit 0
[ "$SHA" = "$(cat "$DIR/.version" 2>/dev/null)" ] && exit 0
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
curl -fsSL --max-time 60 "https://codeload.github.com/$REPO/tar.gz/$SHA" | tar -xz -C "$TMP" || exit 0
NEW="$(echo "$TMP"/lumen-isle-*)"
[ -f "$NEW/index.html" ] || exit 0
# swap the files in place (the running launcher keeps its already-open copy)
find "$DIR" -mindepth 1 -maxdepth 1 ! -name '.version' -exec rm -rf {} +
cp -a "$NEW"/. "$DIR"/ && echo "$SHA" > "$DIR/.version"
chmod +x "$DIR"/tools/*.sh "$DIR"/tools/*.py 2>/dev/null
pkill -f 'tools/mirror_relay.py' 2>/dev/null   # restart the relay on the new code
echo "updated to ${SHA:0:7}"
