// world/village/landmarks.js — the things you can see from far away, and the small outdoor stories in between:
// the windmill on the north-east meadow (turning sails), the lighthouse at the island's eastern tip (a sweeping beam
// at night), the allotment garden behind the flats, a picnic by the fountain, chalk hopscotch, bikes, a hay cart,
// the town clock, weather vanes. Statics go into the town's merged mesh; the two moving parts are returned as
// geometry + pivot for village.js to animate (2 extra draw calls, the beam only at night).
// OWNER: village agent.
import * as THREE from 'three';
import { paint, merge, C } from '../env/util.js';
import { CONDOS, PARK, MILL, LIGHT, toWorld } from './layout.js';
import { box, cyl, octa, place, prism, fence, rand, R, tone, WOOD, WOOD2, STONE, STONE2, LAMP, GOLD } from './structures.js';
import { CD } from './town.js';


export function buildLandmarks({ L, lamps, colliders, getHeight, Y }) {
  const at = (list, x, z, yaw = 0, y = getHeight(x, z)) => L.push(...place(list, x, y, z, yaw));
  const PV = C(0xb0a388), PV2 = C(0x8f8474), pv = (cx, cy, cz, nx, ny, nz, o) => { o.copy(PV).lerp(PV2, rand()); };
  const stone = (x, z, r = 0.34) => { const g = new THREE.CircleGeometry(r, 6); g.rotateX(-Math.PI / 2); g.rotateY(rand() * 3); g.translate(x, getHeight(x, z) + 0.05, z); L.push(paint(g, pv, 0, 0)); };
  const trail = (pts, step = 1.25) => { for (let i = 0; i < pts.length - 1; i++) { const [ax, az] = pts[i], [bx, bz] = pts[i + 1], l = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(l / step)); for (let k = 0; k < n; k++) { const t = k / n; stone(ax + (bx - ax) * t + R(-0.15, 0.15), az + (bz - az) * t + R(-0.15, 0.15), R(0.28, 0.4)); } } };
  const sunflower = (x, z, h = 1.3) => at([cyl(0.025, 0.03, h, 4, 0, h / 2, 0, 0x4f9e3c), box(0.2, 0.02, 0.09, 0.1, h * 0.5, 0, 0x4f9e3c, { rz: 0.4 }), box(0.2, 0.02, 0.09, -0.1, h * 0.66, 0, 0x4f9e3c, { rz: -0.4 }),
    cyl(0.17, 0.17, 0.03, 8, 0, h, 0.03, 0xffcf4a, { rx: Math.PI / 2 - 0.3, glow: 0.3 }), cyl(0.08, 0.08, 0.04, 6, 0, h, 0.045, 0x6a4a2c, { rx: Math.PI / 2 - 0.3 })], x, z, R(-0.6, 0.6));
  const sack = (x, z, y0 = 0) => at([octa(0.3, 0, 0.26, 0, 0xe8dcc0, { sy: 0.85 }), octa(0.08, 0, 0.52, 0, 0xc9b68a)], x, z, rand() * 3, getHeight(x, z) + y0);
  const bike = (x, z, yaw, col) => { at([cyl(0.3, 0.3, 0.03, 10, -0.5, 0.3, 0, 0x2a2a30, { rx: Math.PI / 2 }), cyl(0.3, 0.3, 0.03, 10, 0.5, 0.3, 0, 0x2a2a30, { rx: Math.PI / 2 }), cyl(0.24, 0.24, 0.035, 10, -0.5, 0.3, 0, 0xcfd4da, { rx: Math.PI / 2 }), cyl(0.24, 0.24, 0.035, 10, 0.5, 0.3, 0, 0xcfd4da, { rx: Math.PI / 2 }),
    box(0.75, 0.04, 0.04, 0.05, 0.62, 0, col, { rz: 0.1 }), box(0.6, 0.04, 0.04, -0.2, 0.45, 0, col, { rz: -0.55 }), box(0.56, 0.04, 0.04, 0.27, 0.46, 0, col, { rz: 0.62 }), box(0.04, 0.4, 0.04, 0.45, 0.72, 0, 0x8f9aa0, { rz: 0.25 }), box(0.04, 0.04, 0.42, 0.4, 0.92, 0, 0x2a2a30),
    box(0.22, 0.04, 0.1, -0.3, 0.78, 0, 0x4a3222), box(0.04, 0.2, 0.04, -0.3, 0.68, 0, 0x8f9aa0), box(0.22, 0.16, 0.2, 0.62, 0.74, 0, 0xc9a26a)], x, z, yaw); colliders.addCircle(x, z, 0.35, 'bike'); };

  // ================================================================ the windmill
  const mill = { x: MILL.x, z: MILL.z, y: getHeight(MILL.x, MILL.z) };
  {
    const { x, z } = mill, face = Math.atan2(59 - x, 10 - z);   // the sails look back toward the town
    const P = [cyl(1.55, 2.35, 6.4, 10, 0, 3.2, 0, 0xe9e2d2, { vary: 0.06 }), cyl(2.5, 2.6, 0.5, 10, 0, 0.25, 0, STONE, { vary: 0.1 }), cyl(1.95, 2.05, 0.14, 10, 0, 3.1, 0, WOOD2), cyl(1.62, 1.62, 0.2, 10, 0, 6.45, 0, WOOD2)];
    { const g = new THREE.ConeGeometry(1.9, 1.7, 10, 1); g.translate(0, 7.4, 0); const rc = C(0xa8483a); P.push(paint(g, (cx, cy, cz, nx, ny, nz, o) => { o.copy(rc).multiplyScalar(0.86 + 0.24 * rand()); }, 0, 0)); }
    P.push(octa(0.14, 0, 8.4, 0, GOLD, { glow: 0.8 }), cyl(0.02, 0.02, 0.5, 4, 0, 8.6, 0, 0x3a3a44), box(0.5, 0.03, 0.03, 0, 8.85, 0, 0x3a3a44), octa(0.1, 0.3, 8.85, 0, 0xd9463a, { sy: 0.6 }));          // weather vane
    for (let i = 0; i < 12; i++) { const a = i * 0.5236; P.push(box(0.05, 0.7, 0.05, Math.cos(a) * 2.0, 3.5, Math.sin(a) * 2.0, WOOD)); }                                                          // gallery railing
    P.push(cyl(2.05, 2.05, 0.05, 12, 0, 3.86, 0, WOOD, { open: true }));
    // door + windows on the town side (local +Z after the yaw below)
    P.push(box(0.95, 1.9, 0.12, 0, 1.1, 2.18, 0x7a4a2c, { rx: -0.12, vary: 0.08 }), box(1.15, 0.14, 0.16, 0, 2.1, 2.07, WOOD2, { rx: -0.12 }), box(0.07, 0.07, 0.06, 0.3, 1.1, 2.26, GOLD, { glow: 0.6 }),
      box(0.55, 0.65, 0.1, 0, 4.4, 1.83, 0xffe9b0, { glow: 1, rx: -0.12 }), box(0.62, 0.05, 0.12, 0, 4.4, 1.84, WOOD2, { rx: -0.12 }), box(0.05, 0.7, 0.12, 0, 4.4, 1.84, WOOD2, { rx: -0.12 }),
      box(0.1, 0.6, 0.5, 1.9, 4.6, 0, 0xffe9b0, { glow: 1, rz: 0.12 }), box(0.1, 0.6, 0.5, -1.9, 4.6, 0, 0xffe9b0, { glow: 1, rz: -0.12 }), box(1.6, 0.1, 1.0, 0, 0.05, 2.9, STONE2, { vary: 0.08 }));
    P.push(cyl(0.16, 0.16, 1.3, 6, 0, 6.2, 1.9, WOOD2, { rx: Math.PI / 2 }));                                                                                                                      // the axle
    at(P, x, z, face, mill.y - 0.15);
    colliders.addCircle(x, z, 2.65, 'windmill');
    lamps.push(new THREE.Vector3(x + Math.sin(face) * 3.4, mill.y + 1.9, z + Math.cos(face) * 3.4));
    // the miller's yard: sacks, a millstone, a cart, sunflowers, a bit of fence
    const yard = (lx, lz) => [x + lx * Math.cos(face) + lz * Math.sin(face), z - lx * Math.sin(face) + lz * Math.cos(face)];
    for (const [lx, lz, y0] of [[1.7, 3.3, 0], [2.2, 3.0, 0], [1.95, 3.15, 0.42], [-2.6, 2.6, 0]]) { const [sx, sz] = yard(lx, lz); sack(sx, sz, y0); }
    { const [sx, sz] = yard(-1.9, 3.2); at([cyl(0.55, 0.55, 0.16, 10, 0, 0.5, 0, STONE2, { rx: 1.25, vary: 0.1 }), cyl(0.1, 0.1, 0.18, 6, 0, 0.5, 0, 0x3a3a44, { rx: 1.25 })], sx, sz, face); colliders.addCircle(sx, sz, 0.4, 'millstone'); }
    { const [sx, sz] = yard(4.2, 1.6); at([box(1.7, 0.1, 0.95, 0, 0.62, 0, WOOD, { vary: 0.1 }), box(1.7, 0.4, 0.06, 0, 0.85, 0.45, WOOD2), box(1.7, 0.4, 0.06, 0, 0.85, -0.45, WOOD2), box(0.06, 0.4, 0.9, -0.82, 0.85, 0, WOOD2),
      cyl(0.42, 0.42, 0.07, 10, -0.35, 0.42, 0.55, WOOD2, { rx: Math.PI / 2 }), cyl(0.42, 0.42, 0.07, 10, -0.35, 0.42, -0.55, WOOD2, { rx: Math.PI / 2 }), box(1.3, 0.06, 0.06, 1.45, 0.5, 0.3, WOOD2, { rz: -0.2 }), box(1.3, 0.06, 0.06, 1.45, 0.5, -0.3, WOOD2, { rz: -0.2 }),
      octa(0.5, 0, 1.05, 0, 0xe6c66e, { sy: 0.6 }), octa(0.4, -0.4, 1.0, 0.1, 0xd9b85a, { sy: 0.6 })], sx, sz, face + 0.5); colliders.addCircle(sx, sz, 0.9, 'cart'); }
    for (let i = 0; i < 14; i++) { const [sx, sz] = yard(-4.6 + (i % 7) * 0.55 + R(-0.1, 0.1), 0.4 + ((i / 7) | 0) * 0.7 + R(-0.1, 0.1)); sunflower(sx, sz, R(1.1, 1.6)); }
    { const [ax, az] = yard(-5.3, -0.4), [bx, bz] = yard(-5.3, 2.3), [cx, cz] = yard(-2.9, 4.3); fence(L, colliders, ax, az, bx, bz, getHeight(ax, az)); fence(L, colliders, bx, bz, cx, cz, getHeight(bx, bz)); }
    trail([[60.6, -9.4], [66.4, -9.3], [71.5, -8.6], [76.2, -7.4]]);
  }
  // sails: four lattice blades in the XY plane around the origin (village.js spins this about its local Z)
  const sails = [];
  for (let k = 0; k < 4; k++) {
    const B = [box(0.12, 4.3, 0.1, 0, 2.3, 0, WOOD2), box(1.0, 3.3, 0.03, 0.56, 2.65, 0, 0xf6efdc, { vary: 0.05 })];
    for (let i = 0; i < 6; i++) B.push(box(1.05, 0.05, 0.06, 0.56, 1.1 + i * 0.62, 0.02, WOOD));
    B.push(box(0.05, 3.3, 0.06, 1.08, 2.65, 0.02, WOOD));
    for (const g of B) { g.rotateZ(k * Math.PI / 2); sails.push(g); }
  }
  sails.push(cyl(0.3, 0.3, 0.3, 8, 0, 0, 0, WOOD2, { rx: Math.PI / 2 }), octa(0.2, 0, 0, 0.2, GOLD, { glow: 0.6 }));
  const face = Math.atan2(59 - mill.x, 10 - mill.z);

  // ================================================================ the lighthouse
  const lh = { x: LIGHT.x, z: LIGHT.z, y: getHeight(LIGHT.x, LIGHT.z) };
  {
    const { x, z } = lh, TOP = 9.2;
    const g = new THREE.CylinderGeometry(1.1, 1.75, TOP, 10, 6); g.translate(0, TOP / 2, 0);
    const red = C(0xd9463a), white = C(0xf6f1e6);
    const P = [paint(g, (cx, cy, cz, nx, ny, nz, o) => { o.copy(Math.floor(cy / (TOP / 6)) % 2 ? white : red).multiplyScalar(0.92 + 0.12 * rand()); }, 0, 0),
      cyl(2.0, 2.15, 0.5, 10, 0, 0.2, 0, STONE, { vary: 0.1 }), cyl(1.75, 1.5, 0.22, 10, 0, TOP + 0.1, 0, 0x3a3a44), cyl(0.85, 0.85, 1.3, 8, 0, TOP + 0.85, 0, 0xfff2b0, { glow: 2.6 }), cyl(1.0, 1.0, 0.1, 8, 0, TOP + 1.55, 0, 0x3a3a44)];
    { const c = new THREE.ConeGeometry(1.15, 1.0, 8, 1); c.translate(0, TOP + 2.1, 0); P.push(paint(c, tone(0xd9463a, 0.08), 0, 0)); }
    P.push(octa(0.14, 0, TOP + 2.75, 0, GOLD, { glow: 0.8 }));
    for (let i = 0; i < 10; i++) { const a = i * 0.6283; P.push(box(0.05, 0.75, 0.05, Math.cos(a) * 1.62, TOP + 0.58, Math.sin(a) * 1.62, 0x3a3a44)); }
    P.push(cyl(1.66, 1.66, 0.05, 10, 0, TOP + 0.95, 0, 0x3a3a44, { open: true }));
    for (let i = 0; i < 8; i++) { const a = i * 0.785; P.push(box(0.05, 1.3, 0.05, Math.cos(a) * 0.86, TOP + 0.85, Math.sin(a) * 0.86, 0x3a3a44)); }     // lantern-room glazing bars
    P.push(box(0.85, 1.8, 0.12, 0, 1.2, 1.66, 0x2f4a6a, { rx: -0.07 }), box(1.05, 0.14, 0.18, 0, 2.15, 1.6, 0xf6f1e6, { rx: -0.07 }), box(1.4, 0.1, 0.9, 0, 0.3, 2.3, STONE2), box(0.07, 0.07, 0.06, 0.26, 1.2, 1.74, GOLD, { glow: 0.6 }));
    for (const [yy, rr] of [[4.0, 1.44], [6.6, 1.27]]) P.push(box(0.4, 0.55, 0.1, 0, yy, rr, 0xffe9b0, { glow: 1, rx: -0.07 }), box(0.46, 0.05, 0.12, 0, yy, rr + 0.01, 0x3a3a44, { rx: -0.07 }));
    const yaw = Math.atan2(PARK.x - x, PARK.z - z);
    at(P, x, z, yaw, lh.y - 0.15); colliders.addCircle(x, z, 2.2, 'lighthouse');
    // keeper's cottage, an upturned rowboat, lobster pots, an anchor, signal flags, rocks
    const hx = x + 3.6 * Math.cos(yaw) + 2.0 * Math.sin(yaw), hz = z - 3.6 * Math.sin(yaw) + 2.0 * Math.cos(yaw), hy = getHeight(hx, hz);
    const H = [box(2.8, 2.1, 2.3, 0, 1.05, 0, 0xf6f1e6, { vary: 0.04 }), box(3.0, 0.3, 2.5, 0, 0.1, 0, STONE, { vary: 0.08 }), box(0.8, 1.6, 0.08, -0.5, 0.9, 1.17, 0x2f4a6a), box(0.7, 0.6, 0.08, 0.75, 1.3, 1.17, 0xffe9b0, { glow: 1 }), box(0.76, 0.05, 0.1, 0.75, 1.3, 1.18, 0x2f4a6a), box(0.05, 0.66, 0.1, 0.75, 1.3, 1.18, 0x2f4a6a),
      box(0.4, 1.2, 0.4, 0.8, 3.0, -0.5, 0xa8604a, { vary: 0.1 }), box(0.18, 0.22, 0.18, -1.15, 1.75, 1.3, LAMP, { glow: 1 })];
    { const r = prism(3.2, 1.2, 2.8, 0xd9463a, 0xf6f1e6); r.translate(0, 2.1, 0); H.push(r); }
    L.push(...place(H, hx, hy - 0.1, hz, yaw)); colliders.addBox(hx, hz, 1.5, 1.25, yaw, 'cottage');
    lamps.push(new THREE.Vector3(hx + 1.6 * Math.sin(yaw), hy + 1.75, hz + 1.6 * Math.cos(yaw)));
    const bxp = x - 3.4 * Math.cos(yaw) + 1.2 * Math.sin(yaw), bzp = z + 3.4 * Math.sin(yaw) + 1.2 * Math.cos(yaw);
    { const hull = new THREE.SphereGeometry(1, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2); hull.scale(0.62, 0.5, 1.5); const hc = C(0x3f7fa8), kc = C(0xf6f1e6);
      at([paint(hull, (cx, cy, cz, nx, ny, nz, o) => { o.copy(cy > 0.36 ? kc : hc).multiplyScalar(0.9 + 0.14 * rand()); }, 0, 0), box(0.06, 0.1, 2.9, 0, 0.5, 0, 0xf6f1e6)], bxp, bzp, yaw + 0.9); colliders.addCircle(bxp, bzp, 1.0, 'boat'); }
    for (const [dx, dz] of [[-2.2, 3.2], [-1.6, 3.6], [-2.0, 3.9]]) { const px = x + dx, pz = z + dz; at([box(0.6, 0.36, 0.44, 0, 0.18, 0, 0xb98a5a, { vary: 0.15 }), box(0.62, 0.04, 0.46, 0, 0.36, 0, WOOD2), box(0.04, 0.36, 0.46, 0, 0.18, 0, WOOD2)], px, pz, rand() * 3); }
    { const ax = x + 2.6, az = z - 2.4; at([box(0.08, 1.2, 0.08, 0, 0.6, 0, 0x3a3a44, { rz: 0.5 }), box(0.7, 0.08, 0.08, -0.28, 1.08, 0, 0x3a3a44, { rz: 0.5 }), box(0.9, 0.1, 0.1, 0.3, 0.14, 0, 0x3a3a44, { rz: 0.5 - Math.PI / 2 }), octa(0.12, 0.62, 0.3, 0, 0x3a3a44), octa(0.12, -0.02, -0.04, 0, 0x3a3a44)], ax, az, 0.6); }
    { const fx = x - 2.8, fz = z - 2.2, fy = getHeight(fx, fz); L.push(cyl(0.05, 0.07, 5.2, 5, fx, fy + 2.6, fz, 0xf6f1e6), octa(0.1, fx, fy + 5.3, fz, GOLD, { glow: 0.6 }));
      [0xd9463a, 0xffcf4a, 0x3f8fd9, 0xf6f1e6, 0x5fb46a].forEach((c, i) => L.push(box(0.56, 0.36, 0.02, fx + 0.3, fy + 4.9 - i * 0.42, fz, c, { glow: 0.2, vary: 0.03 }))); colliders.addCircle(fx, fz, 0.1, 'pole'); }
    // the path round the south side of the park, from Park Avenue to the lighthouse door
    const pts = []; for (let a = 170; a >= 62; a -= 9) { const r = a * Math.PI / 180; pts.push([PARK.x + Math.cos(r) * (PARK.r + 3.4), PARK.z + Math.sin(r) * (PARK.r + 3.4)]); }   // west → south → south-east
    pts.push([x + 2.2 * Math.sin(yaw), z + 2.2 * Math.cos(yaw)]);
    trail(pts);
  }
  // the beam: two opposite cones of light from the lantern room (additive, drawn only at night)
  const beam = [];
  for (const s of [1, -1]) { const g = new THREE.ConeGeometry(1.7, 46, 8, 1, true); g.rotateZ(s * Math.PI / 2); g.translate(-s * 23.6, 0, 0); beam.push(paint(g, tone(0xfff2b0, 0), 0, 0)); }

  // ================================================================ the allotment garden behind the flats
  {
    const gx = 69.6, veg = [[0x4f9e3c, 'carrot'], [0x69b244, 'cabbage'], [0xe8872c, 'pumpkin']];
    veg.forEach(([c, kind], bi) => {
      const z0 = -0.4 + bi * 3.4, y = getHeight(gx, z0 + 1);
      L.push(...place([box(2.3, 0.16, 2.6, 0, 0.08, 0, 0x6a4a30, { vary: 0.1 }), box(2.4, 0.2, 0.08, 0, 0.1, 1.32, WOOD), box(2.4, 0.2, 0.08, 0, 0.1, -1.32, WOOD), box(0.08, 0.2, 2.6, 1.18, 0.1, 0, WOOD), box(0.08, 0.2, 2.6, -1.18, 0.1, 0, WOOD)], gx, y, z0 + 1, 0));
      for (let r = 0; r < 3; r++) for (let i = 0; i < 4; i++) {
        const x = gx - 0.75 + r * 0.75 + R(-0.06, 0.06), z = z0 + 0.1 + i * 0.6 + R(-0.06, 0.06);
        if (kind === 'carrot') L.push(octa(0.1, x, y + 0.3, z, c, { sy: 1.8 }), octa(0.05, x, y + 0.17, z, 0xe8872c, { sy: 1.2 }));
        else if (kind === 'cabbage') L.push(octa(0.2, x, y + 0.26, z, c, { sy: 0.75, ry: rand() * 3 }), octa(0.12, x, y + 0.32, z, 0xa8d86a, { sy: 0.8 }));
        else if ((r + i) % 2 === 0) L.push(octa(0.25, x, y + 0.3, z, c, { sy: 0.72, ry: rand() * 3, glow: 0.12 }), box(0.04, 0.1, 0.04, x, y + 0.5, z, 0x4f9e3c));
        else L.push(box(0.3, 0.02, 0.2, x, y + 0.18, z, 0x4f9e3c, { ry: rand() * 3 }));
      }
      colliders.addBox(gx, z0 + 1, 1.2, 1.32, 0, 'bed');
    });
    const sx = gx + 0.2, sz = 10.6, sy = getHeight(sx, sz);   // the scarecrow
    L.push(...place([box(0.07, 2.0, 0.07, 0, 1.0, 0, WOOD2), box(1.5, 0.07, 0.07, 0, 1.45, 0, WOOD2), box(0.6, 0.7, 0.26, 0, 1.25, 0, 0xd9463a, { vary: 0.08 }), box(0.36, 0.5, 0.2, -0.56, 1.42, 0, 0xd9463a, { rz: 0.2 }), box(0.36, 0.5, 0.2, 0.56, 1.42, 0, 0xd9463a, { rz: -0.2 }),
      octa(0.24, 0, 1.86, 0, 0xe8c9a0), cyl(0.36, 0.38, 0.03, 9, 0, 2.02, 0, 0xe6c66e), cyl(0.1, 0.2, 0.26, 7, 0, 2.14, 0, 0xe6c66e), box(0.05, 0.05, 0.03, -0.08, 1.9, 0.2, 0x241812), box(0.05, 0.05, 0.03, 0.08, 1.9, 0.2, 0x241812), box(0.14, 0.03, 0.03, 0, 1.8, 0.2, 0x8a3c2c),
      octa(0.09, -0.78, 1.36, 0, 0xe6c66e, { sy: 1.6 }), octa(0.09, 0.78, 1.36, 0, 0xe6c66e, { sy: 1.6 })], sx, sy, sz, -Math.PI / 2));
    colliders.addCircle(sx, sz, 0.15, 'scarecrow');
    const wx = gx - 1.9, wz = 5.6;   // wheelbarrow + watering can
    at([box(0.8, 0.3, 0.5, 0, 0.45, 0, 0x5f8a4e, { vary: 0.06 }), cyl(0.2, 0.2, 0.06, 8, -0.5, 0.2, 0, 0x2a2a30, { rx: Math.PI / 2 }), box(0.7, 0.04, 0.04, 0.7, 0.5, 0.2, WOOD2, { rz: 0.15 }), box(0.7, 0.04, 0.04, 0.7, 0.5, -0.2, WOOD2, { rz: 0.15 }), box(0.04, 0.3, 0.04, 0.3, 0.15, 0.2, WOOD2), box(0.04, 0.3, 0.04, 0.3, 0.15, -0.2, WOOD2),
      octa(0.16, 0, 0.66, 0, 0xe8872c, { sy: 0.72 }), octa(0.13, 0.2, 0.64, 0.1, 0x69b244, { sy: 0.75 })], wx, wz, 0.5); colliders.addCircle(wx, wz, 0.45, 'barrow');
    at([cyl(0.13, 0.13, 0.24, 8, 0, 0.12, 0, 0x6fa8c8), box(0.3, 0.03, 0.03, 0.22, 0.2, 0, 0x6fa8c8, { rz: 0.5 }), octa(0.05, 0.36, 0.28, 0, 0x6fa8c8)], gx - 1.6, 1.4, 1.0);
    for (const [bz2, c] of [[-2.2, 0xffe066], [-1.3, 0xf6f1e6]]) { at([box(0.5, 0.26, 0.5, 0, 0.38, 0, c, { vary: 0.04 }), box(0.5, 0.26, 0.5, 0, 0.66, 0, c, { vary: 0.04 }), box(0.6, 0.06, 0.6, 0, 0.84, 0, WOOD2), box(0.06, 0.25, 0.06, -0.18, 0.12, 0.18, WOOD2), box(0.06, 0.25, 0.06, 0.18, 0.12, -0.18, WOOD2), box(0.14, 0.03, 0.02, 0, 0.3, 0.26, 0x241812)], gx + 0.6, bz2, 0.2); colliders.addCircle(gx + 0.6, bz2, 0.32, 'hive'); }
  }

  // ================================================================ small stories around town
  // chalk hopscotch on Condo Row
  { const cols = [0xffb4de, 0x8fd0ff, 0xffe066, 0xbfe8c8]; const cells = [[0, 0], [0, 1], [-0.25, 2], [0.25, 2], [0, 3], [-0.25, 4], [0.25, 4], [0, 5]];
    cells.forEach(([dx, k], i) => L.push(box(0.46, 0.012, 0.46, 59 + dx, Y + 0.046, 20.6 - k * 0.5, cols[i % 4], { vary: 0.04, glow: 0.15 })));
    L.push(octa(0.05, 59.5, Y + 0.08, 19.3, 0xf6f1e6, { sy: 0.5 })); }
  // a picnic on the lawn by the fountain
  { const px = 63.4, pz = 36.3, c1 = C(0xd9463a), c2 = C(0xfff8ea); const g = new THREE.BoxGeometry(2.0, 0.02, 1.6, 5, 1, 4); g.translate(0, 0.04, 0);
    at([paint(g, (cx, cy, cz, nx, ny, nz, o) => { o.copy(((Math.floor((cx + 5) / 0.4) + Math.floor((cz + 5) / 0.4)) & 1) ? c1 : c2); }, 0, 0),
      box(0.5, 0.3, 0.36, -0.55, 0.2, 0.3, 0xc9a26a, { vary: 0.08, ry: 0.3 }), box(0.54, 0.03, 0.4, -0.55, 0.36, 0.3, 0xb98a5a, { ry: 0.3 }), cyl(0.14, 0.14, 0.015, 8, 0.2, 0.06, 0.2, 0xfff8ea), cyl(0.14, 0.14, 0.015, 8, 0.55, 0.06, -0.3, 0xfff8ea),
      octa(0.07, 0.2, 0.12, 0.2, 0xd9a05a, { sy: 0.6 }), octa(0.07, -0.1, 0.1, -0.4, 0xd9463a), octa(0.07, 0.02, 0.1, -0.5, 0x7fc24a), cyl(0.1, 0.12, 0.16, 8, 0.6, 0.13, 0.35, 0x8fd0ff), octa(0.04, 0.6, 0.24, 0.35, 0x8fd0ff), box(0.14, 0.02, 0.03, 0.74, 0.14, 0.35, 0x8fd0ff),
      cyl(0.045, 0.04, 0.08, 6, 0.3, 0.09, -0.1, 0xffe066), cyl(0.045, 0.04, 0.08, 6, 0.75, 0.09, 0.0, 0xff8fc8)], px, pz, 0.4, Y); }
  bike(56.55, 33.3, 0.35, 0x3f8fd9); bike(61.15, 19.2, Math.PI / 2 - 0.2, 0xd9463a);
  // a hay cart on Gate Lane, and the pump with its trough
  { const x = 35.0, z = 22.2; at([box(1.9, 0.1, 1.0, 0, 0.66, 0, WOOD, { vary: 0.1 }), box(1.9, 0.44, 0.06, 0, 0.92, 0.47, WOOD2), box(1.9, 0.44, 0.06, 0, 0.92, -0.47, WOOD2), cyl(0.45, 0.45, 0.07, 10, -0.4, 0.45, 0.58, WOOD2, { rx: Math.PI / 2 }), cyl(0.45, 0.45, 0.07, 10, -0.4, 0.45, -0.58, WOOD2, { rx: Math.PI / 2 }),
      box(1.4, 0.06, 0.06, 1.6, 0.5, 0.3, WOOD2, { rz: -0.22 }), box(1.4, 0.06, 0.06, 1.6, 0.5, -0.3, WOOD2, { rz: -0.22 }), octa(0.6, 0, 1.15, 0, 0xe6c66e, { sy: 0.62 }), octa(0.48, -0.5, 1.08, 0.1, 0xd9b85a, { sy: 0.6 }), octa(0.45, 0.5, 1.06, -0.05, 0xe6c66e, { sy: 0.6 })], x, z, Math.PI / 2 + 0.15, Y); colliders.addCircle(x, z, 0.95, 'cart'); }
  { const x = 38.7, z = 24.6; at([cyl(0.09, 0.11, 1.1, 6, 0, 0.55, 0, 0x2f6a4a), box(0.5, 0.05, 0.05, 0.2, 1.08, 0, 0x2f6a4a, { rz: 0.5 }), box(0.3, 0.07, 0.07, -0.18, 0.8, 0, 0x2f6a4a), octa(0.08, 0, 1.16, 0, GOLD, { glow: 0.5 }),
      box(1.0, 0.3, 0.5, -0.6, 0.15, 0, STONE, { vary: 0.1 }), box(0.86, 0.03, 0.36, -0.6, 0.29, 0, 0x4fb8d8, { glow: 0.5 })], x, z, 0, Y); colliders.addBox(x - 0.45, z, 0.7, 0.3, 0, 'pump'); }
  // the town clock at the corner of Gate Lane and Market Street
  { const x = 35.2, z = 31.9; at([cyl(0.09, 0.14, 3.0, 6, 0, 1.5, 0, 0x2f6a4a), cyl(0.2, 0.26, 0.2, 6, 0, 0.1, 0, 0x2f6a4a), box(0.62, 0.62, 0.3, 0, 3.3, 0, 0x2f6a4a), cyl(0.26, 0.26, 0.32, 12, 0, 3.3, 0, 0xfff8ea, { rx: Math.PI / 2, glow: 1.3 }),
      box(0.03, 0.2, 0.34, 0, 3.38, 0, 0x241812), box(0.14, 0.03, 0.34, 0.06, 3.3, 0, 0x241812), octa(0.1, 0, 3.72, 0, GOLD, { glow: 0.7 }), box(0.7, 0.06, 0.38, 0, 3.63, 0, 0x244f38)], x, z, Math.PI / 2, Y); colliders.addCircle(x, z, 0.16, 'clock'); }
  // weather vanes on the three blocks of flats
  for (const b of CONDOS) { const [x, z] = toWorld(b, 3.2, 0), y = Y + CD.H + CD.UP + 1.7; L.push(cyl(0.02, 0.02, 0.7, 4, x, y + 0.35, z, 0x3a3a44), box(0.6, 0.03, 0.03, x, y + 0.62, z, 0x3a3a44, { ry: rand() * 3 }), octa(0.09, x, y + 0.78, z, GOLD, { glow: 0.6 })); }

  return {
    sails: { geo: merge(sails), x: mill.x + Math.sin(face) * 2.6, y: mill.y + 6.05, z: mill.z + Math.cos(face) * 2.6, yaw: face },
    beam: { geo: merge(beam), x: lh.x, y: lh.y + 9.9, z: lh.z },
  };
}
