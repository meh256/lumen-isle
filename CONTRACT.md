# Lumen Isle — shared build contract

A WebXR virtual world for the Steam Frame (Snapdragon SM8650, Chromium XR, SteamVR OpenXR runtime).
Plain ES modules + vendored three.js r170. No build step, no npm, no external assets: everything is
procedural (geometry, textures via canvas/shaders, sound via WebAudio synthesis).

## The world (shared creative brief)
A floating island in the sky at golden hour. Soft grass hills, a crystal-clear lagoon, glowing
crystal formations, stylised low-poly trees, rocks, a small wooden pier and a central plaza with a
ring of standing stones. Distant smaller floating islands and a sea of clouds below. A slow day/night
cycle (about 6 minutes per full cycle, starting at golden hour): sunset → night with stars, aurora and
fireflies → dawn. Things to do: walk/teleport around, pick up and throw glowing orbs, play a giant
crystal xylophone, ring a gong, skip stones on the lagoon, stack blocks, feed/attract creatures
(birds circling, fish in the lagoon, butterflies by day, fireflies at night). Generative ambient music
and spatial sound everywhere. Style: stylised, warm, magical — think a calm cozy fantasy, not realism.

## Performance budget (hard requirement — mobile GPU, stereo, 90 Hz)
- Target < 150 draw calls, < 400k triangles total, at most 1 shadow-casting light (shadow map ≤ 1024)
  or no shadows at all (prefer baked/fake blob shadows).
- Use InstancedMesh for anything repeated (trees, grass tufts, rocks, particles).
- MeshLambertMaterial / MeshStandardMaterial with flatShading or vertex colors; avoid many transparent
  layers and post-processing. No per-frame allocations in update loops.
- No textures larger than 1024². Keep shader cost low (fog is fine).

## World coordinates
- Y up, metres. Player spawns at the plaza around (0, terrainHeight, 6) facing -Z (toward the lagoon).
- Island usable area roughly radius 60 m around the origin. Lagoon centred near (0, *, -25), radius ~12.
- Plaza (flat, standing stones) centred at (0, *, 0), radius ~8. Keep it flat at height 0.
- Xylophone and gong near the plaza edge at x≈+6 and x≈−6. Pier on the lagoon's south shore.

## Module system (main.js — owned by the core agent)
Each module is `world/<name>.js` exporting `export async function init(ctx)`.
Load order: environment, player, audio, life, interactions, debug. A module failing must not break others.

`ctx` gives you:
- `THREE, scene, camera, rig, renderer, params` (URLSearchParams)
- `rig` is the player group: move the rig to move the player. `camera` is its child (XR head pose).
- `ctx.onUpdate((dt, t, xrFrame) => {})` per-frame callback.
- `ctx.provide(name, api)` / `ctx.get(name)` service registry. `ctx.emit(type, detail)` / `ctx.on(type, fn)` events.
- `ctx.isXR()`; events `xrstart`, `xrend`, `ready`.

## Services (who provides what — use them via ctx.get, null-check them)
- `terrain` (environment): `{ getHeight(x, z) -> y, isWater(x, z) -> bool, waterLevel, bounds: {radius} }`
- `sky` (environment): `{ timeOfDay() -> 0..1 (0.0=midnight,0.25=dawn,0.5=noon,0.75=sunset), setTime(v), sunDirection: Vector3, isNight() }`
- `player` (player): `{ controllers: [{ handedness, grip, ray, gamepad, buttons }], headPosition(): Vector3, teleportTo(v3), haptic(hand, intensity, ms) }`
- `audio` (audio): `{ ctx: AudioContext, play(name, { position, volume, pitch }), tone(freq, {position, duration, type}), attach(object3d, name) }`
  Named sounds at minimum: `grab, throw, impact, splash, chime, gong, step, whoosh, pickup, ui`.
- `interact` (interactions): `{ addGrabbable(mesh, opts) }` — any module can register grabbable objects.
- `life` (life): `{ attractTo(position) }` — creatures gather toward a point (e.g., when an orb is held up).
- Events: `grab {object, hand}`, `release {object, hand, velocity}`, `impact {object, position, speed}`,
  `splash {position}`, `note {index, freq, position}`, `nightfall`, `daybreak`.

## File ownership (only edit your own files!)
- core agent: `index.html`, `main.js`, `world/player.js`
- environment agent: `world/environment.js` (+ `world/env/*` if you split)
- interactions agent: `world/interactions.js` (+ `world/interact/*`)
- audio+life agent: `world/audio.js`, `world/life.js`
- Frame QA agent: `world/debug.js`, `tools/*`, `QA.md`
If you need something from another module, code defensively against its absence and write the request
in `QA.md` under "Requests" (everyone reads QA.md).

## Testing
- Local server: `python3 -m http.server 8090` in `frame-world/` (one may already be running; check `curl -s localhost:8090`).
- Desktop screenshot: `node tools/shot.mjs <out.png> "<query>"` e.g. `"cam=0,1.6,6,0,-5&debug"` — headless Chrome with
  SwiftShader WebGL, prints console errors. `?cam=x,y,z,yawDeg,pitchDeg` positions the camera. `?time=0.8` may set time of day.
- The Steam Frame (one physical headset, only the QA agent drives it): `tools/deploy.sh` rsyncs to
  `~/lumen-isle` on the Frame, served at `http://localhost:8090` there (secure context for WebXR).

## Round 3: village + building economy (2 agents in parallel)
### `village` service (village agent: world/village.js, world/village/*; may make minimal edits to world/env/* for flattening/tree exclusion and to world/player.js for collisions)
```
ctx.provide('village', {
  center: Vector3, radius,
  houses: [{ id, owner: 'player'|villagerName, door: Vector3, yaw, footprint }],
  playerHouse: {
    origin: Vector3,          // world position of the interior floor centre (y = floor height)
    yaw: number,              // rotation of the house (radians, about +Y)
    interior: { halfX, halfZ }, // usable floor half-extents in house-local metres (local +Z = toward door)
    floorY: number,
    isInside(worldPos) -> bool,
  },
  villagers: [...],
})
```
Also `ctx.provide('colliders', { addBox(cx, cz, halfX, halfZ, yaw), addCircle(x, z, r), resolve(pos, radius) })`
so the player can't walk through walls (player.js calls colliders.resolve when moving / teleporting).
### `build` (build agent: world/build.js, world/build/*)
- Coins: listen to ctx.on('score', d) emitted by ring toss (world/interact/extras.js);
  count only throws of the golden toss orbs: d.object?.name startsWith 'toss-orb' (coins = d.points). Persist in localStorage.
- Toolbox HUD, furniture catalog, placement inside village.playerHouse (wait for the service via ctx.on('service')).

## Round 4: the town, shops and Lumen Park (east lobe)
- The island is no longer round: `terrain.edgeRadius` has an east lobe (env/terrain.js `LOBE`). Walk limit:
  `terrain.bounds.radiusAt(x, z)` (player.js uses it); `bounds.radius` is still the round part.
- Layout data in `world/village/layout.js`: `STREETS`, `SQUARE`, `PARK`, `BUILDINGS` (`SHOPS`, `CONDOS`), `UNITS`, masks
  (`flatFactor`, `pathDist`, `keepOut`, `inHouse`). Town geometry: `world/village/town.js` (merged into `town-statics`,
  `town-shells`, `town-furnish`; furnishings are hidden beyond ~50 m). Villager houses are hollow and furnished
  (`village-furnish`), villagers stand inside their homes at night instead of vanishing.
- `world/shops.js` + `world/village/stock.js`: goods on each shop's window table are grabbables; grabbing buys
  (`build.addCoins(-price)`), food is eaten at the mouth. Events: `shop-buy {shop, item, price}`, `shop-eat {item}`.
- `world/park.js`: Lumen Park. Rides seat the player with `player.ride = { update(dt, rig) }` (null to release).
- Budget after round 4: ~75-95 draw calls and up to ~390k triangles when the whole town and park are in view. Not yet measured on the headset.
- `world/village/landmarks.js`: windmill (`town-windmill-sails` spins), lighthouse (`town-lighthouse-beam`, night only), allotment,
  picnic, hopscotch, town clock. `world/letters.js`: a daily letter at the player's mailbox (`letter-read` event, +5 coins).
  `world/townlife.js`: animals, hidden stars, town sounds. Wrist menu quick travel: Plaza / Home / Shops / Park.
- Measured on the Mac (headless): 47-72 draw calls, 280k triangles at the plaza, up to ~367k looking across the fountain square.
- `world/townlife.js` (+ `world/townlife/`): one shader-animated animal mesh (cat, dog, hens, pigeons), 12 hidden stars
  (localStorage `lumen-stars`, +10 coins each, +100 for all, respawn at `daybreak`), shop door bells, fountain and hearth loops.
  Events: `star-found {id, count, total}`, `pet {animal, hand}`. Debug: `window.__lumenTownLife` (`checkStars()` after moving props).
- `world/park.js`: the roller coaster is rideable too (`__lumenPark.ride('coaster')`, pad at park-local (0.75, -8.5)); the rig only yaws.
