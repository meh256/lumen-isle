// world/environment.js — Lumen Isle environment. OWNER: environment agent. See CONTRACT.md.
// Terrain (analytic heightfield + craggy underside), lagoon, sea of clouds, sky dome with day/night cycle,
// instanced vegetation/props, distant islets with waterfalls. Everything procedural; ~25 draw calls.
import { U } from './env/util.js';
import * as T from './env/terrain.js';
import { createSky } from './env/sky.js';
import { createLagoon, createWaterfalls } from './env/water.js';
import { ISLETS, buildIslets, buildClouds, fallOrigin } from './env/far.js';
import { buildFlora, STONE_RING } from './env/flora.js';

export async function init(ctx) {
  const { scene } = ctx;

  // ---- terrain service first: everybody else depends on it
  const terrain = {
    getHeight: T.getHeight,
    isWater: T.isWater,
    waterLevel: T.WATER,
    bounds: { radius: T.BOUNDS_R, radiusAt: T.boundsRadiusAt },   // radius = the round part; radiusAt(x, z) follows the east lobe
    // extras (optional for other modules)
    groundHeight: T.groundHeight,          // height ignoring the pier deck
    edgeRadius: (x, z) => T.edgeRadius(Math.atan2(z, x)),
    lagoon: { x: T.LAGOON.x, z: T.LAGOON.z, radius: T.LAGOON.r },
    plaza: { x: 0, z: 0, radius: T.PLAZA_R },
    pier: { x: T.PIER.x, halfWidth: T.PIER.halfW, zStart: T.PIER.zStart, zEnd: T.PIER.zEnd, y: T.PIER.y },
    standingStones: STONE_RING,
    crystals: [],
    islets: ISLETS,
  };
  ctx.provide('terrain', terrain);

  // ---- sky / lights / fog / time
  const sky = createSky(ctx);
  ctx.provide('sky', sky.api);

  // ---- world geometry
  const island = T.buildIsland();
  scene.add(island.mesh);
  scene.add(createLagoon());
  scene.add(buildIslets());
  const brook = T.streamPath(), lip = brook[brook.length - 1];
  const mainFall = { x: lip.x, y: lip.y, z: lip.z + 0.4, ang: Math.atan2(lip.z, lip.x), width: 3.4, noFadeIn: true };
  terrain.stream = brook; terrain.mainFall = mainFall;
  scene.add(createWaterfalls([...ISLETS.filter((i) => i.fall).map(fallOrigin), mainFall], [{ points: brook, width: 4.6 }]));
  const clouds = buildClouds();
  scene.add(clouds.group);
  const flora = buildFlora();
  scene.add(flora.group);
  for (const c of flora.crystals) terrain.crystals.push(c);
  terrain.lanterns = flora.lanterns;

  ctx.onUpdate((dt, t) => {
    U.time.value = t;
    sky.update(dt);
    flora.update(U.night.value, U.dayLight.value);
    clouds.spin.rotation.y = t * 0.0035;
  });
  sky.update(0); flora.update(U.night.value, U.dayLight.value);
  ctx.log?.('environment ready', JSON.stringify({ islandTris: island.tris, cloudPuffs: clouds.count, ...flora.counts }));
}
