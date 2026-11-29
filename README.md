# Lumen Isle

A cozy floating island in the sky, built for WebXR. Open it in a VR headset's browser (Steam Frame, Quest, Vision Pro…)
and press **Enter Lumen Isle**. On a desktop it runs as a walk-around preview (W A S D, drag to look, M for the menu).

Everything is procedural — geometry, sky, water, creatures, music and sound are generated in code. No build step:
plain ES modules + three.js r170 (vendored).

## Controls (VR)
- **Left stick** walk · **right stick left/right** snap turn · **right stick forward, release** teleport
- **Squeeze** grab / throw · **Y / X** (or palm up) wrist menu: time of day, music, return to plaza

## Things to do
- Throw glowing orbs (hold one up high and the birds and Lumi come to you)
- Play the crystal xylophone, ring the gong, skip stones off the pier, stack blocks, release wish lanterns
- Ring toss on the west beach, paint light trails with the magic wand, blow bubbles
- Point at **Lumi** (the fox spirit) and pull the trigger for a guided tour
- Stay for nightfall: fireflies, aurora, jellyfish lanterns, and a sky whale circling the island

## Run locally
```sh
python3 -m http.server 8090   # then open http://localhost:8090
```
WebXR needs a secure context: `localhost` or HTTPS.
