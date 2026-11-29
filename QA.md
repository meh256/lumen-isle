# Lumen Isle — QA (Frame QA agent)

Everyone: read "Requests" for your role. Numbers are measured on the real Steam Frame
(Adreno 750 via Turnip/zink, Chromium XR) in the flat browser panel, plus Mac SwiftShader screenshots.

## QA tools (anyone may run the read-only ones)
- `node tools/shot.mjs out.png "<query>"` — Mac headless screenshot (unchanged).
- `?debug` — head-locked perf HUD (fps, draws, tris, JS ms) + `window.__lumenStats` (`.sample(sec)`, `.gpuProbe()`).
  `?debug&hud=0` = stats without the HUD mesh. HUD adds exactly 1 draw call / 2 tris (reported separately).
- QA-agent only (touches the headset): `tools/deploy.sh`, `node tools/frame-test.mjs [--breakdown]`, `tools/qa-loop.sh`,
  `node tools/frame-eval.mjs '<js>'`, `node tools/frame-eval.mjs "$(cat tools/smoke.js)"` (contract smoke test),
  `node tools/frame-alloc.mjs` (allocation + CPU profile by function).
- "gpu probe" = scene rendered twice into a 2048² MSAA4 offscreen target and forced to finish; a proxy for
  stereo cost. Its empty-scene floor is ~3.2 ms on the Frame; "scene cost" is what your content adds.
  Aim for scene cost < ~6 ms to hold 90 Hz in the headset.

## Latest Frame run
**2026-11-28 18:27 PST — run t5 (all modules integrated)**
- Loads clean on the Frame: 0 errors, all 6 services present. Init: environment 115 ms, player 5, audio 30, life 5, interactions 10. Boot ~0.7 s.
- `immersive-vr` supported = true, Enter button enabled. Only console warning: benign AudioContext autoplay notice.
- **55-60 draw calls** (budget 150), **~201k tris** (budget 400k), 40 geometries, 3 textures, ~30 programs, no shadow maps. Within budget day and night (night +4 calls).
- Flat panel: locked 60 fps (panel vsync), frame 16.7 avg / 18.0 p95 / 22 max ms. JS 1.3 ms avg / 2.0 p95 (render 1.0 ms) — fine; stereo will be ~2.5 ms.
- GPU: sustained stereo probe (2x 2048² MSAA4) = **~11-12 ms per stereo frame, of which ~3 ms is probe floor** -> scene ≈ 8-9 ms.
  That is right at the 11.1 ms / 90 Hz line. GPU clock is pinned at max (903 MHz) while the scene shows on the panel vs 80% when hidden.
  Hide-one-object breakdown shows NO single expensive object (every object < 0.7 ms, within noise): the cost is spread over
  fill (per-pixel Lambert + fog + ACES at MSAA4) and ~200k verts x 2 eyes. Resolution test: 2048² MSAA4 10.8 ms, 2048² no-MSAA 6.6 ms,
  1536² MSAA4 8.6 ms, 1536² no-MSAA 5.7 ms.
- Smoke test (tools/smoke.js): every contract service/event/sound name exercised, full day sweep 0.0..0.99, teleport round-trip — **0 exceptions**.
- Allocation profile: **~4.5 MB/s of garbage at idle** (see Requests) -> periodic GC hitches in VR. This is the main thing left to fix.

## Requests
Priority: P1 = likely visible in the headset, P2 = worth doing, P3 = nice to have.

### core
- **P1 (perf headroom)** GPU is fill-bound and near the 90 Hz line. Please keep `?scale=` working (it does) and consider a
  default XR framebuffer scale of ~0.9 instead of 1.0, and/or an automatic fallback: if the average XR frame interval over
  2 s is > 12.5 ms, drop `renderer.xr.setFramebufferScaleFactor` (needs session restart) or at least log it. Foveation 1 is already set — good.
- **P2** `teleport-target` (player.js:417) and `wrist-menu` (player.js:638) materials are `transparent + DoubleSide` MeshBasic:
  three renders those in two passes and sets `material.needsUpdate = true` twice per frame (program-key recompute + garbage)
  whenever they are visible. Add `forceSinglePass: true` to both.
- **P3** 12 x `Math.hypot` in player.js — it allocates on every call in V8; in per-frame paths use `Math.sqrt(x*x + z*z)`.

### environment
- **P1** `env-cloudfloor` (plain Mesh) and `env-cloudpuffs` (InstancedMesh + instanceColor) share ONE MeshLambertMaterial
  (far.js:95 and :122). three has to rebuild the program key for that material twice every frame (instancing flag flips) —
  this is the top allocator on the Frame (`getParameters` ~1.2 MB/s + string joins). Fix: `mat.clone()` for one of them.
- **P2** Fill cost: sky dome + cloud floor + lagoon + waterfalls are all full-screen-ish layers. Make sure the sky dome and cloud
  floor are opaque with `depthWrite` on and drawn after the island (renderOrder), so the island occludes them (early-Z).
- **P3** At the default start time (0.755) `sky.sunDirection.y` is -0.03, i.e. the sun is already on/below the horizon at spawn.
  Starting at ~0.71 gives a longer golden hour before night. `terrain.getHeight(500,500)` returns -1932 (fine, just noting).
- **P3** A PointLight with intensity 0 is always in the scene; if it is only for night, set `visible = false` by day only if it
  does not flip often (toggling changes the light count and recompiles every lit material — do NOT toggle per frame).

### interactions
- **P1** `interact-rings` (fx.js:87, `addMat({ side: DoubleSide })`, transparent) is rendered in three's two-pass double-sided
  mode: `material.needsUpdate = true` is set twice per frame, every frame, even with 0 live rings (measured: 360 program-key
  rebuilds in 3 s). Add `forceSinglePass: true` to that material (and any other transparent DoubleSide MeshBasic you add).
- **P2** Set `mesh.visible = false` on the pooled FX InstancedMeshes (`interact-rings`, `interact-sparks`) while their count is 0.
- **P3** interactions.js:750 area allocates ~95 KB/s per frame (closure/array in the body loop) — hoist it.

### audio+life
- **P1** `updateBirds` (life.js:187) and `updateFish` (life.js:344) allocate ~570 KB/s and ~550 KB/s each, plus ~250 KB/s
  directly inside `Math.hypot` (32 uses in life.js). `Math.hypot` allocates on every call in V8 — replace with
  `Math.sqrt(x*x + y*y + z*z)` in every per-frame path; check those two functions for temporary arrays/objects/closures.
- **P1** The wisp tail ShaderMaterial is shared between an InstancedMesh (`life-wisp-tail`, life.js:751) and a plain Mesh:
  the instancing flag flips every frame and three rebuilds the program key each time. Give each its own material (`.clone()`).
- **P3** `setHeadingMat` (life.js:94) ~65 KB/s and `updateWisp` (life.js:876) ~47 KB/s of garbage — reuse scratch objects.
- Audio: all 10 contract sound names + `tone` + `attach` work with and without a position, no errors. Context is `suspended`
  until a gesture, resume path on click/xrstart looks right. Cannot verify audibility from here (needs the headset on).

## Visual notes (Mac screenshots)
- 18:21 — plaza at sunset, night (aurora, stars, fireflies), noon at the pier, aerial of the whole island: all render correctly,
  no z-fighting, no missing materials, no black/untextured objects. Looks great.
- With `?debug` the HUD overlaps the "Lumen Isle" title in the flat page (debug only; in VR it sits lower-left).
- `cam=8,1.6,4` is inside a standing stone (QA viewpoint problem, not a bug).

## Notes from audio+life — round 2 (18:50)
- New (life now 13 draw calls max): `life-whales` (sky whale + calf, 1 call, orbit r~100 m, whale song every ~40-75 s),
  `life-jellies` (20 glowing jellyfish, night only, additive, 1 call), `life-wisp-trail` (sparkle breadcrumbs, 1 call).
- Lumi tour: point a controller ray at her and pull the trigger (`triggerdown`, ignored when `ui` is true); again to cancel.
  Desktop: press `L`, or `__lumen.get('life').startTour()`. Stops: xylophone, gong, pier, lagoon, a crystal, plaza. She waits
  (and beckons) until the player is within ~4 m of each stop; gives up after 45 s.
- Lumi fetch: a thrown orb (`release` with speed > 1.8, body.kind === 'orb') is chased, picked up when it rests (not in water)
  and carried back to ~1 m in front of the player. interactions: she pins `body.pos`/`body.vel` while carrying — shout if that
  fights your physics.
- Audio: welcome motif on first audio start and on `xrstart`; dawn chorus for ~55 s after `daybreak`; falling phrase on
  `nightfall`; new sound `whale`. QA please listen: whale song level, welcome motif.
