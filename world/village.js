// world/village.js — Lumen Village: houses (incl. the player's enterable home), square, props, villagers.
// OWNER: village agent. See CONTRACT.md "Round 3". Provides the `village` and `colliders` services.
// Layout lives in village/layout.js (also imported by env/terrain.js + env/flora.js for flattening / clearing).
// Budget: ~8 draw calls (statics, player house, signs, villagers, smoke, lamp pools, ≤2 speech bubbles).
import * as THREE from 'three';
import { U, patch, paint, C } from './env/util.js';
import { V, HOUSES, PLAYER_HOUSE, ROAD, toLocal } from './village/layout.js';
import { createColliders } from './village/colliders.js';
import { buildStructures, PH } from './village/structures.js';
import { buildTown } from './village/town.js';
import { createVillagers, VILLAGERS } from './village/villagers.js';

export async function init(ctx) {
  const { scene, params, rig, camera } = ctx;
  const terrain = ctx.get('terrain');
  const getHeight = (x, z) => (terrain?.getHeight ? terrain.getHeight(x, z) : V.y);

  // ---------------------------------------------------------------- services first (the build module needs them)
  const colliders = createColliders();
  ctx.provide('colliders', colliders);

  const ph = PLAYER_HOUSE, FLOOR_Y = V.y + 0.03, _l = [0, 0];
  const inHalfX = ph.w / 2 - PH.T, inHalfZ = ph.d / 2 - PH.T;
  const playerHouse = {
    origin: new THREE.Vector3(ph.cx, FLOOR_Y, ph.cz),      // interior floor centre
    yaw: ph.yaw,                                           // local +Z → the door (faces the village square)
    interior: { halfX: inHalfX - 0.06, halfZ: inHalfZ - 0.06 },
    floorY: FLOOR_Y,
    isInside(p) {
      if (!p) return false;
      toLocal(ph, p.x, p.z, _l);
      return Math.abs(_l[0]) < inHalfX && Math.abs(_l[1]) < inHalfZ && (!Number.isFinite(p.y) || (p.y > FLOOR_Y - 1.5 && p.y < FLOOR_Y + 6));
    },
    // extras (not in the contract, handy for placement code)
    wallHeight: PH.H, ridgeHeight: PH.H + PH.RISE, doorHalfWidth: PH.DOOR_HALF,
    door: new THREE.Vector3(ph.cx + (ph.d / 2) * ph.s, FLOOR_Y, ph.cz + (ph.d / 2) * ph.c),
    toWorld(lx, lz, out = new THREE.Vector3()) { return out.set(ph.cx + lx * ph.c + lz * ph.s, FLOOR_Y, ph.cz - lx * ph.s + lz * ph.c); },
    toLocal(p, out = new THREE.Vector3()) { toLocal(ph, p.x, p.z, _l); return out.set(_l[0], (p.y ?? FLOOR_Y) - FLOOR_Y, _l[1]); },
  };
  const village = {
    center: new THREE.Vector3(V.x, V.y, V.z), radius: V.rIn, groundY: V.y,
    entrance: new THREE.Vector3(V.x - 13, V.y, V.z),
    houses: HOUSES.map((h) => ({
      id: h.id, owner: h.owner, door: new THREE.Vector3(h.doorX, V.y, h.doorZ), yaw: h.yaw,
      footprint: { cx: h.cx, cz: h.cz, halfX: h.w / 2, halfZ: h.d / 2, yaw: h.yaw },
    })),
    playerHouse,
    villagers: [],
  };
  ctx.provide('village', village);

  // ---------------------------------------------------------------- static geometry
  const B = buildStructures({ getHeight, colliders, jobs: Object.fromEntries(VILLAGERS.map((v) => [v.name, v.job])), extra: buildTown });
  const group = new THREE.Group(); group.name = 'village'; scene.add(group);
  const glowStatic = { value: 0.15 }, glowInterior = { value: 0.25 };
  const mk = (geo, mat, name) => { const m = new THREE.Mesh(geo, mat); m.name = name; m.matrixAutoUpdate = false; group.add(m); return m; };
  const statics = mk(B.statics, patch(new THREE.MeshLambertMaterial({ vertexColors: true }), { glow: glowStatic }), 'village-statics');
  const home = mk(B.interior, patch(new THREE.MeshLambertMaterial({ vertexColors: true }), { glow: glowInterior }), 'village-player-house');
  const signs = mk(B.signs, new THREE.MeshLambertMaterial({ map: B.signTexture }), 'village-signs');
  // furnishings + the town are separate meshes so they can be culled apart (and furnishings hidden from far away)
  const furnish = B.furnish && mk(B.furnish, home.material, 'village-furnish');
  const townStatics = B.townStatics && mk(B.townStatics, statics.material, 'town-statics');
  const townShell = B.townShell && mk(B.townShell, home.material, 'town-shells');
  const townFurnish = B.townFurnish && mk(B.townFurnish, home.material, 'town-furnish');
  for (const m of group.children) m.geometry.computeBoundingSphere();
  const _hp = new THREE.Vector3();
  // the two moving landmarks: windmill sails (always turning) and the lighthouse beam (night only)
  let sails = null, beam = null;
  if (B.moving?.sails) {
    const s = B.moving.sails; sails = new THREE.Mesh(s.geo, statics.material); sails.name = 'town-windmill-sails';
    sails.position.set(s.x, s.y, s.z); sails.rotation.set(0, s.yaw, 0, 'YXZ'); group.add(sails);
  }
  if (B.moving?.beam) {
    const b = B.moving.beam; beam = new THREE.Mesh(b.geo, new THREE.MeshBasicMaterial({ color: 0xfff2b0, transparent: true, opacity: 0.0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide, forceSinglePass: true }));
    beam.name = 'town-lighthouse-beam'; beam.position.set(b.x, b.y, b.z); beam.rotation.z = -0.05; beam.visible = false; beam.renderOrder = 5; group.add(beam);
  }

  // chimney smoke: one instanced mesh, animated entirely in the vertex shader
  let smoke;
  {
    const PUFFS = 5, n = B.smoke.length * PUFFS, g = paint(new THREE.IcosahedronGeometry(0.26, 1), C(0xf6f3ee), 0, 0);
    const phase = new Float32Array(n), m4 = new THREE.Matrix4();
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x4a4744 });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = U.time;
      sh.vertexShader = 'attribute float aPhase;\nuniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `
        float ph = fract(uTime * 0.11 + aPhase);
        float sz = (0.45 + 1.4 * ph) * smoothstep(0.0, 0.12, ph) * (1.0 - smoothstep(0.65, 1.0, ph));
        vec3 transformed = position * sz;
        transformed.y += ph * 3.4;
        transformed.x += sin(ph * 4.0 + aPhase * 30.0) * 0.16 + ph * ph * 1.1;
        transformed.z += cos(ph * 3.0 + aPhase * 17.0) * 0.16;`);
    };
    mat.customProgramCacheKey = () => 'lumen-village-smoke';
    smoke = new THREE.InstancedMesh(g, mat, n);
    B.smoke.forEach((p, i) => { for (let k = 0; k < PUFFS; k++) { m4.makeTranslation(p.x, p.y, p.z); smoke.setMatrixAt(i * PUFFS + k, m4); phase[i * PUFFS + k] = (k + (i * 0.37) % 1) / PUFFS + i * 0.173; } });
    g.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phase, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.7, 0), 3.2);
    smoke.computeBoundingSphere(); smoke.name = 'village-smoke'; smoke.matrixAutoUpdate = false; group.add(smoke);
  }
  // warm light pools under the lanterns (night only)
  let pools;
  {
    const g = new THREE.CircleGeometry(1, 14); g.rotateX(-Math.PI / 2);
    const n = g.attributes.position.count, col = new Float32Array(n * 3), w = new THREE.Color(0xffa040);
    for (let i = 0; i < n; i++) { const k = i === 0 ? 1 : 0; col[i * 3] = w.r * k; col[i * 3 + 1] = w.g * k; col[i * 3 + 2] = w.b * k; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    pools = new THREE.InstancedMesh(g, mat, B.lamps.length);
    const m4 = new THREE.Matrix4(), s = new THREE.Vector3(2.6, 1, 2.6), q = new THREE.Quaternion(), p = new THREE.Vector3();
    B.lamps.forEach((l, i) => { p.set(l.x, getHeight(l.x, l.z) + 0.1, l.z); pools.setMatrixAt(i, m4.compose(p, q, s)); });
    pools.computeBoundingSphere(); pools.name = 'village-lamp-pools'; pools.matrixAutoUpdate = false; pools.renderOrder = 4; pools.visible = false; group.add(pools);
  }

  // ---------------------------------------------------------------- villagers
  const folk = createVillagers(ctx, { colliders, getHeight });
  for (const v of folk.list) village.villagers.push(v);

  function update(dt, t) {
    const night = U.night.value;
    glowStatic.value = 0.12 + 1.15 * night;
    glowInterior.value = 0.2 + 0.42 * night;
    pools.visible = night > 0.03; pools.material.opacity = 0.6 * night;
    const pl = ctx.get('player'); if (pl?.headPosition) pl.headPosition(_hp); else camera.getWorldPosition(_hp);
    if (furnish) { const dx = _hp.x - V.x, dz = _hp.z - V.z; furnish.visible = dx * dx + dz * dz < 44 * 44; }
    if (townFurnish) { const dx = _hp.x - 55, dz = _hp.z - 14, far = dx * dx + dz * dz > 50 * 50; townFurnish.visible = !far; }
    if (sails) sails.rotation.z = t * 0.5;
    if (beam) { beam.visible = night > 0.05; if (beam.visible) { beam.rotation.y = t * 0.35; beam.material.opacity = 0.2 * night; } }
    folk.update(dt, t);
  }
  ctx.onUpdate(update);

  // ---------------------------------------------------------------- debug hooks
  const tris = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3;
  const stats = {
    statics: tris(B.statics), shells: tris(B.interior), furnish: B.furnish ? tris(B.furnish) : 0, townStatics: B.townStatics ? tris(B.townStatics) : 0,
    townShells: B.townShell ? tris(B.townShell) : 0, townFurnish: B.townFurnish ? tris(B.townFurnish) : 0, signs: tris(B.signs), villagers: folk.tris,
    smoke: 80 * smoke.count, pools: 14 * pools.count,
  };
  stats.total = Object.values(stats).reduce((a, b) => a + b, 0);
  const tp = (v) => { const p = ctx.get('player'); if (p?.teleportTo) p.teleportTo(v); else { rig.position.set(v.x, getHeight(v.x, v.z), v.z); } };
  window.__lumenVillage = {
    village, colliders, stats,
    state: () => ({
      center: village.center.toArray(), floorY: FLOOR_Y, tris: stats, drawCalls: group.children.length + 1 + 2,
      playerHouse: { origin: playerHouse.origin.toArray().map((n) => +n.toFixed(2)), yaw: +playerHouse.yaw.toFixed(3), interior: playerHouse.interior },
      colliders: { boxes: colliders.boxes.length, circles: colliders.circles.length },
      timeOfDay: +(ctx.get('sky')?.timeOfDay?.() ?? -1).toFixed(3),
      villagers: folk.list.map((v) => ({ name: v.name, state: v.state, at: folk.graph.nodes[v.node].key, pos: [+v.position.x.toFixed(1), +v.position.y.toFixed(1), +v.position.z.toFixed(1)] })),
    }),
    teleportToVillage: () => tp(village.entrance),
    teleportHome: () => tp(playerHouse.origin),
  };
  if (params.has('village') && !params.has('cam')) {   // desktop overview of the village
    const view = () => { rig.position.set(V.x - 21, getHeight(V.x - 21, V.z), V.z); rig.rotation.set(0, -Math.PI / 2, 0); camera.position.set(0, 9.5, 0); camera.rotation.set(-0.36, 0, 0, 'YXZ'); };
    view(); ctx.on('ready', view);
  }
  ctx.log?.('village ready', JSON.stringify(stats));
}
