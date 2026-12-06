# Lumen Isle

A cozy floating island in the sky, built for WebXR. Open it in a VR headset's browser (Steam Frame, Quest, Vision Pro…)
and press **Enter Lumen Isle**. On a desktop it runs as a walk-around preview (W A S D, drag to look, M for the menu).

Everything is procedural — geometry, sky, water, creatures, music and sound are generated in code. No build step:
plain ES modules + three.js r170 (vendored).

## Play on a Steam Frame
In Desktop Mode, open Konsole and run:
```sh
curl -fsSL https://meh256.github.io/lumen-isle/install.sh | bash
```
It installs [Chromium XR](https://github.com/saphid/chromium-webxr-steam-frame) (the WebXR browser for the Frame) if needed,
puts the game in `~/lumen-isle` and adds **Lumen Isle** to your Steam library. The Steam tile updates the game on launch and
starts a mirror so anyone on the same Wi-Fi can watch at **http://lumen.local:8091/?spectate**.
Step-by-step guide to share: https://meh256.github.io/lumen-isle/frame.html

## Controls (VR)
- **Left stick** walk · **right stick left/right** snap turn · **right stick forward, release** teleport
- **Squeeze** grab / throw · **Y / X** (or palm up) wrist menu: time of day, music, return to plaza

## Things to do
- Throw glowing orbs (hold one up high and the birds and Lumi come to you)
- Play the crystal xylophone, ring the gong, skip stones off the pier, stack blocks, release wish lanterns
- Ring toss on the west beach, paint light trails with the magic wand, blow bubbles
- Point at **Lumi** (the fox spirit) and pull the trigger for a guided tour
- Stay for nightfall: fireflies, aurora, jellyfish lanterns, and a sky whale circling the island
- Visit the village: every house is open, so walk in and say hello (nobody minds). Your own home has the blue roof
- Stroll down **Market Street** (through the village's south gate): five shops where coins from ring toss buy toys,
  cookies, ice cream, flowers and books. Pick a thing up from the table by the window and it's yours; hold food to your mouth to eat it
- Meet the townsfolk in the flats on **Condo Row**, sit by the fountain, try the playground
- **Lumen Park**, past the fountain: ride the Ferris wheel and the carousel, watch the roller coaster, pop balloons for coins
- Pet the town cat and the dog, scatter the pigeons at the fountain, and hunt for the **twelve hidden gold stars**
- The roller coaster is rideable too: stand on the gold star pad between the striped poles
- Follow the stepping stones to the **windmill** (north-east meadow) and the **lighthouse** (eastern tip; its beam sweeps at night)
- Check the mailbox outside your house each morning for a letter from a neighbour (and a little pocket money)
- The wrist menu has quick travel: Plaza, Home, Shops, Park

## Run locally
```sh
python3 -m http.server 8090   # then open http://localhost:8090
```
WebXR needs a secure context: `localhost` or HTTPS.
