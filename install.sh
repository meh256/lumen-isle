#!/usr/bin/env bash
# Lumen Isle installer for the Steam Frame.
#   curl -fsSL https://meh256.github.io/lumen-isle/install.sh | bash
# Run it in Desktop Mode (Konsole). It:
#   1. installs Chromium XR (the WebXR browser for the Frame) if you don't have it yet (~142 MB download),
#   2. downloads Lumen Isle to ~/lumen-isle,
#   3. adds "Lumen Isle" to your Steam library.
# The Steam tile keeps the game up to date and starts the mirror so people on your Wi-Fi can watch.
# Uninstall: bash ~/lumen-isle/tools/uninstall-frame.sh
set -euo pipefail
{ # whole script in one block: bash reads all of it before running anything (safe for curl | bash)

REPO=meh256/lumen-isle
XR_REPO=saphid/chromium-webxr-steam-frame
XR_TAG=v158.0.8127.36-1
DEST="$HOME/lumen-isle"
SHARE="$HOME/.local/share/lumen-isle"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT

c() { printf '\033[%sm%s\033[0m\n' "$1" "$2"; }
step() { echo; c '1;33' "▸ $*"; }
die() { echo; c '1;31' "✗ $*"; exit 1; }

c '1;35' '
   ✦  Lumen Isle — an island in the sky  ✦
'
[ "$(uname -m)" = aarch64 ] || c 33 "Heads up: this is made for the Steam Frame (arm64); you're on $(uname -m)."
command -v curl >/dev/null || die "curl is missing."

# ---- 1. Chromium XR
if [ -x "$HOME/.local/bin/chromium-xr" ]; then
  step "Chromium XR is already installed ✓"
  curl -fsSL "https://codeload.github.com/$XR_REPO/tar.gz/refs/tags/$XR_TAG" | tar -xz -C "$TMP"
else
  step "Installing Chromium XR, the browser that runs WebXR on the Frame (142 MB)…"
  curl -fL --progress-bar -o "$TMP/chromium-xr-arm64.tar.xz" \
    "https://github.com/$XR_REPO/releases/download/$XR_TAG/chromium-xr-arm64.tar.xz" || die "Download failed. Check the Wi-Fi and try again."
  curl -fsSL "https://codeload.github.com/$XR_REPO/tar.gz/refs/tags/$XR_TAG" | tar -xz -C "$TMP"
  bash "$TMP"/chromium-webxr-steam-frame-*/frame/install.sh "$TMP/chromium-xr-arm64.tar.xz" || die "Chromium XR didn't install (see above)."
fi
XR_SRC="$(echo "$TMP"/chromium-webxr-steam-frame-*)"
mkdir -p "$SHARE"
cp "$XR_SRC/frame/steam-shortcut.py" "$SHARE/" && cp "$XR_SRC/LICENSE" "$SHARE/steam-shortcut.LICENSE"

# ---- 2. Lumen Isle
step "Downloading Lumen Isle…"
SHA="$(curl -fsS --max-time 10 -H 'Accept: application/vnd.github.sha' "https://api.github.com/repos/$REPO/commits/main" || true)"
curl -fsSL "https://codeload.github.com/$REPO/tar.gz/refs/heads/main" | tar -xz -C "$TMP" || die "Download failed."
NEW="$(echo "$TMP"/lumen-isle-*)"
rm -rf "$DEST.old"; [ -d "$DEST" ] && mv "$DEST" "$DEST.old"
mv "$NEW" "$DEST" && rm -rf "$DEST.old"
[ -n "$SHA" ] && echo "$SHA" > "$DEST/.version"
chmod +x "$DEST"/tools/*.sh "$DEST"/tools/*.py
echo "  installed in $DEST"

# ---- 3. Steam library tile
step "Adding Lumen Isle to your Steam library…"
if appid=$(python3 "$SHARE/steam-shortcut.py" ensure "Lumen Isle" "$DEST/tools/frame-launch.sh" "$DEST" "$DEST/art/icon.png" "$SHARE/steam-appid"); then
  echo "  done (app id $appid)"
  python3 "$DEST/tools/steam-art.py" "$appid" "$DEST" >/dev/null 2>&1 || true
else
  c 33 "  Couldn't add it automatically. In Steam: Games › Add a Non-Steam Game › Browse… and pick $DEST/tools/frame-launch.sh"
fi

c '1;32' '
✓ Lumen Isle is installed!
'
cat <<'TXT'
  Play:   go back to Game Mode › Library › Non-Steam › Lumen Isle, then press "Enter Lumen Isle".
  Watch:  people on the same Wi-Fi can watch you play at  http://lumen.local:8091/?spectate
          (the title screen also shows a QR code for phones).

  How to play
    · Left stick walks · right stick turns, push it forward to teleport
    · Squeeze to grab and throw · Y / X opens the wrist menu
    · Throw the golden orbs through the rings on the west beach to earn coins
    · Press B for the toolbox and furnish your house in the village
    · Grab the rod on the pier to go fishing · point at Lumi the fox for a tour

  Lumen Isle updates itself when you start it. Turn off the Wi-Fi mirror with:
    mkdir -p ~/.config/lumen-isle && touch ~/.config/lumen-isle/no-mirror
TXT
}
