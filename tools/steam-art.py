#!/usr/bin/env python3
"""Give the "Lumen Isle" Steam library shortcut its artwork (tall + wide tiles, hero banner, logo).
Runs ON the Frame. Uses steam-shortcut.py (from Chromium XR, BSD-3) to talk to the Steam client's DevTools.
Usage: steam-art.py APPID LUMEN_DIR"""
import base64, importlib.util, json, os, sys

appid, root = int(sys.argv[1]), sys.argv[2]
helper = os.path.expanduser('~/.local/share/lumen-isle/steam-shortcut.py')
spec = importlib.util.spec_from_file_location('steam_shortcut', helper)
ss = importlib.util.module_from_spec(spec); spec.loader.exec_module(ss)

# Steam asset types: 0 = tall capsule, 1 = hero, 2 = logo, 3 = wide capsule
for name, kind in (('grid', 0), ('hero', 1), ('logo', 2), ('wide', 3)):
    path = os.path.join(root, 'art', name + '.png')
    if not os.path.isfile(path):
        continue
    with open(path, 'rb') as f:
        b64 = base64.b64encode(f.read()).decode()
    ss.evaluate(f'SteamClient.Apps.SetCustomArtworkForApp({appid}, {json.dumps(b64)}, "png", {kind})')
    print('set', name)
