// world/village/town.js — the town on the east lobe: Gate Lane, Market Street and its five shops, Fountain Square,
// Condo Row with three blocks of flats (nine little homes), a playground, and all the street furniture.
// Called by buildStructures (structures.js `extra` hook): everything is pushed into the village's merged meshes
// (L = exterior statics, I = lit interiors, S = sign quads), so the whole town costs no extra draw calls.
// OWNER: village agent. Layout lives in layout.js; what the shops sell lives in stock.js.
import * as THREE from 'three';
import { paint, C } from '../env/util.js';
import { V, SHOPS, CONDOS, UNITS, STREETS, SQUARE, SHOP_DOOR_X, UNIT_W, UNIT_DOOR, UNIT_DOOR_HALF, toWorld } from './layout.js';
import { TABLE, slots } from './stock.js';
import { buildLandmarks } from './landmarks.js';
import { box, cyl, octa, place, prism, signQuad, wall, lantern, xf, fb, fc, fo, splitFurnish, rand, R, pick, tone,
  WOOD, WOOD2, STONE, STONE2, PAVE, LAMP, GOLD, FLOWERS } from './structures.js';

const ST = { T: 0.16, H: 2.9, DOOR_HALF: 0.65, DOOR_H: 2.1 };          // shops
export const CD = { T: 0.18, H: 2.7, UP: 2.45 };                        // condos: ground-floor height, upper storey height
const BOOKS = [0x7d5a8c, 0xc8553d, 0x3f6fb5, 0x5f8a4e, 0xd8a03c, 0x3f8f8a, 0xb5413a];
const TOYS = [0xd9463a, 0x3f8fd9, 0xffcf4a, 0x5fb46a, 0xff8fc8, 0x9a6bd0];

export function buildTown({ L, I, F, S, smoke, lamps, colliders, getHeight, Y, W2, shell }) {
  const put = (list, b, into) => { place(list, b.cx, Y, b.cz, b.yaw); if (into === I) splitFurnish(list, I, F); else into.push(...list); };
  const sign = (b, cell, w, h, lx, ly, lz, lyaw = 0) => { const q = signQuad(cell, w, h, lx, ly, lz, lyaw); q.rotateY(b.yaw); q.translate(b.cx, Y, b.cz); S.push(q); };
  const circ = (b, lx, lz, r, tag = 'town') => { const p = W2(b, lx, 0, lz); colliders.addCircle(p.x, p.z, r, tag); };
  const cbox = (b, lx, lz, hx, hz, tag = 'town') => { const p = W2(b, lx, 0, lz); colliders.addBox(p.x, p.z, hx, hz, b.yaw, tag); };
  const lampAt = (b, lx, ly, lz) => lamps.push(W2(b, lx, ly, lz));

  // ------------------------------------------------------------------ little kits used all over town
  // a round low-poly street tree (trunk + three leaf blobs), blossom = pink
  const tree = (x, z, s = 1, blossom = false) => {
    const P = [cyl(0.11 * s, 0.17 * s, 1.5 * s, 6, 0, 0.75 * s, 0, 0x7a5636, { vary: 0.1 })];
    const cols = blossom ? [0xff94cc, 0xffb4de, 0xffe9f2] : [0x4f9e3c, 0x69b244, 0x3f9150];
    for (const [ox, oy, oz, r] of [[0, 2.1, 0, 0.95], [0.45, 1.75, 0.2, 0.62], [-0.4, 1.8, -0.25, 0.66], [0.05, 2.75, -0.05, 0.55]]) {
      const g = new THREE.IcosahedronGeometry(r * s, 0); g.rotateY(rand() * 3); g.translate(ox * s, oy * s, oz * s);
      const c = C(pick(cols)); P.push(paint(g, (cx, cy, cz, nx, ny, nz, o) => { o.copy(c).multiplyScalar(0.82 + 0.3 * rand() + 0.12 * ny); }, 0, 0));
    }
    // a ring of stones round the foot
    P.push(cyl(0.55 * s, 0.6 * s, 0.14, 8, 0, 0.07, 0, STONE, { vary: 0.1 }), cyl(0.44 * s, 0.44 * s, 0.03, 8, 0, 0.145, 0, 0x6a4a30));
    L.push(...place(P, x, Y, z, rand() * 6)); colliders.addCircle(x, z, 0.3 * s, 'tree');
  };
  const bench = (x, z, yaw, col = WOOD) => {
    const P = [box(1.6, 0.07, 0.44, 0, 0.46, 0, col, { vary: 0.1 }), box(1.6, 0.34, 0.06, 0, 0.8, -0.21, col, { vary: 0.1 }), box(1.6, 0.06, 0.06, 0, 1.0, -0.22, WOOD2)];
    for (const sx of [-0.68, 0.68]) P.push(box(0.07, 0.46, 0.4, sx, 0.23, 0, 0x3a3a44), box(0.07, 0.6, 0.06, sx, 0.74, -0.22, 0x3a3a44), box(0.07, 0.05, 0.36, sx, 0.62, 0, 0x3a3a44));
    L.push(...place(P, x, Y, z, yaw)); colliders.addBox(x, z, 0.8, 0.25, yaw, 'bench');
  };
  const tub = (x, z, s = 1, col = 0xc77b4a) => {   // a planter full of flowers
    const P = [cyl(0.36 * s, 0.28 * s, 0.42 * s, 8, 0, 0.21 * s, 0, col, { vary: 0.08 }), cyl(0.33 * s, 0.33 * s, 0.03, 8, 0, 0.42 * s, 0, 0x4a3222)];
    for (let i = 0; i < 6; i++) { const a = i * 1.05 + rand(), r = 0.2 * s * (i % 2 ? 1 : 0.5); P.push(octa(0.1 * s, Math.cos(a) * r, 0.52 * s + R(0, 0.1), Math.sin(a) * r, pick(FLOWERS), { glow: 0.3, sy: 1.2 }), octa(0.08 * s, Math.cos(a + 0.5) * r, 0.46 * s, Math.sin(a + 0.5) * r, 0x4f9e3c)); }
    L.push(...place(P, x, Y, z, 0)); colliders.addCircle(x, z, 0.36 * s, 'tub');
  };
  const barrel = (x, z, s = 1) => { L.push(...place([cyl(0.26 * s, 0.22 * s, 0.6 * s, 8, 0, 0.3 * s, 0, 0x8a5a3a, { vary: 0.1 }), cyl(0.275 * s, 0.275 * s, 0.05, 8, 0, 0.45 * s, 0, 0x3a3a44), cyl(0.255 * s, 0.255 * s, 0.05, 8, 0, 0.14 * s, 0, 0x3a3a44)], x, Y, z, 0)); colliders.addCircle(x, z, 0.28 * s, 'barrel'); };
  const crate = (x, z, s = 0.5, yaw = 0, y = 0) => { L.push(...place([box(s, s, s, 0, s / 2, 0, WOOD, { vary: 0.14 }), box(s + 0.02, 0.05, s + 0.02, 0, s - 0.06, 0, WOOD2), box(s + 0.02, 0.05, s + 0.02, 0, 0.06, 0, WOOD2)], x, Y + y, z, yaw)); if (!y) colliders.addCircle(x, z, s * 0.6, 'crate'); };
  const post = (x, z, yaw, cell) => {   // a street-name signpost
    L.push(...place([cyl(0.045, 0.06, 2.5, 6, 0, 1.25, 0, 0x3a3a44), octa(0.09, 0, 2.58, 0, GOLD, { glow: 0.6 }), box(1.14, 0.25, 0.04, 0.55, 2.2, 0, 0x2f6a4a)], x, Y, z, yaw));
    for (const s of [1, -1]) { const q = signQuad(cell, 1.06, 0.2, 0.55, 2.2, 0.024 * s, s > 0 ? 0 : Math.PI); q.rotateY(yaw); q.translate(x, Y, z); S.push(q); }
    colliders.addCircle(x, z, 0.09, 'post');
  };
  const streetLamp = (x, z, yaw) => { lantern(L, lamps, x, Y, z, yaw); colliders.addCircle(x, z, 0.1, 'lantern'); };
  // bunting: a sagging string of little flags between two points at height y
  const bunting = (ax, az, bx, bz, y, n = 11, cols = TOYS) => {
    const dx = bx - ax, dz = bz - az, yaw = -Math.atan2(dz, dx);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, sag = 0.5 * Math.sin(Math.PI * t), g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([-0.13, 0, 0, 0.13, 0, 0, 0, -0.3, 0, 0.13, 0, 0, -0.13, 0, 0, 0, -0.3, 0], 3));
      g.rotateY(yaw); g.translate(ax + dx * t, Y + y - sag, az + dz * t);
      L.push(paint(g, tone(cols[i % cols.length], 0.04), 0.35, 0));
    }
    for (let i = 0; i < 6; i++) {   // the string, in short straight pieces following the sag
      const t0 = i / 6, t1 = (i + 1) / 6, y0 = y - 0.5 * Math.sin(Math.PI * t0), y1 = y - 0.5 * Math.sin(Math.PI * t1), len = Math.hypot(dx, dz) / 6;
      const g = new THREE.BoxGeometry(Math.hypot(len, y1 - y0), 0.015, 0.015); g.rotateZ(Math.atan2(y1 - y0, len)); g.rotateY(yaw); g.translate(ax + dx * (t0 + t1) / 2, Y + (y0 + y1) / 2, az + dz * (t0 + t1) / 2);
      L.push(paint(g, tone(0x4a3222), 0, 0));
    }
  };

  // ------------------------------------------------------------------ streets: cobbles, kerb stones, lamps, signs
  const PV = C(PAVE), PV2 = C(0x8f8474), pv = (cx, cy, cz, nx, ny, nz, o) => { o.copy(PV).lerp(PV2, rand()).multiplyScalar(ny > 0.5 ? 1 : 0.75); };
  // flat hexagon cobbles (top face only: the sides would be 3 cm of geometry nobody sees)
  const paver = (x, z, r) => { const g = new THREE.CircleGeometry(r, 6); g.rotateX(-Math.PI / 2); g.rotateY(rand() * 3); g.translate(x, Y + 0.035, z); L.push(paint(g, pv, 0, 0)); };
  for (const s of STREETS) {
    const [ax, az] = s.a, [bx, bz] = s.b, dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz), n = Math.round(l / 1.05), rows = s.hw > 1.6 ? [-1, 0, 1] : [-1, 1];
    for (let k = 0; k < n; k++) for (const r of rows) {
      const t = (k + (r === 0 ? 0.5 : r > 0 ? 0.25 : 0)) / n, off = r * (s.hw - 0.55);
      const x = ax + dx * t - (dz / l) * off + R(-0.12, 0.12), z = az + dz * t + (dx / l) * off + R(-0.12, 0.12);
      if (rand() < 0.1 || Math.hypot(x - SQUARE.x, z - SQUARE.z) < SQUARE.r - 0.3 || Math.hypot(x - V.x, z - V.z) < V.ringR + 0.9) continue;
      paver(x, z, R(0.3, 0.42));
    }
  }
  // lamps down both sides
  for (const [x, z, yaw] of [[35.3, 25.5, 0], [42.6, 28.0, Math.PI / 2], [44.5, 32.0, -Math.PI / 2], [50.6, 32.0, -Math.PI / 2], [50.5, 28.0, Math.PI / 2], [56.8, 33.6, -Math.PI / 2],
    [57.2, 21.5, 0], [60.9, 6.5, Math.PI], [57.2, 4.5, 0], [60.9, -8.6, Math.PI], [57.2, -8.0, 0], [63.5, 27.8, Math.PI / 2], [63.5, 32.2, -Math.PI / 2]]) streetLamp(x, z, yaw);
  post(38.6, 27.9, 0, 'street1'); post(35.5, 17.6, Math.PI / 2, 'street0'); post(60.9, 24.2, Math.PI / 2, 'street2'); post(64.6, 32.3, 0, 'street3');

  // ---- the Market Street arch (where Gate Lane meets the street) with its sign, lanterns and bunting beyond
  {
    const x = 38.9, z = 30, yaw = Math.PI / 2;
    const P = [box(0.26, 3.4, 0.26, -2.0, 1.7, 0, 0xb5413a), box(0.26, 3.4, 0.26, 2.0, 1.7, 0, 0xb5413a), box(4.8, 0.22, 0.34, 0, 3.4, 0, 0xfff2dc), box(3.4, 0.74, 0.1, 0, 2.86, 0, WOOD, { vary: 0.08 })];
    for (const sx of [-1, 1]) P.push(octa(0.2, sx * 2.0, 3.72, 0, GOLD, { glow: 0.7 }), box(0.03, 0.3, 0.03, sx * 1.62, 3.1, 0, WOOD2), box(0.2, 0.26, 0.2, sx * 1.62, 2.84, 0, LAMP, { glow: 1 }), box(0.27, 0.05, 0.27, sx * 1.62, 2.99, 0, WOOD2));
    L.push(...place(P, x, Y, z, yaw));
    for (const s of [1, -1]) { const q = signQuad('market', 3.2, 0.6, 0, 2.86, 0.06 * s, s > 0 ? 0 : Math.PI); q.rotateY(yaw); q.translate(x, Y, z); S.push(q); }
    colliders.addCircle(x, z - 2.0, 0.2, 'arch'); colliders.addCircle(x, z + 2.0, 0.2, 'arch');
    lamps.push(new THREE.Vector3(x, Y + 2.84, z - 1.62), new THREE.Vector3(x, Y + 2.84, z + 1.62));
  }
  for (const x of [43.2, 49.4, 55.4]) {   // bunting zig-zags over the street between tall poles
    for (const z of [28.35, 31.65]) { L.push(cyl(0.04, 0.05, 3.9, 5, x, Y + 1.95, z, 0xf2e6cc), octa(0.08, x, Y + 3.96, z, GOLD, { glow: 0.5 })); colliders.addCircle(x, z, 0.07, 'pole'); }
    bunting(x, 28.35, x, 31.65, 3.85, 9);
  }
  bunting(43.2, 28.35, 49.4, 31.65, 3.85, 15); bunting(49.4, 31.65, 55.4, 28.35, 3.85, 15);

  // ------------------------------------------------------------------ Fountain Square
  {
    const { x, z } = SQUARE;
    for (const rr of [2.6, 3.5, 4.4]) { const n = Math.round((2 * Math.PI * rr) / 0.95), off = rand() * 6; for (let i = 0; i < n; i++) { if (rand() < 0.07) continue; const a = off + (i / n) * 6.283; paver(x + Math.cos(a) * rr, z + Math.sin(a) * rr, R(0.3, 0.4)); } }
    const P = [cyl(1.75, 1.85, 0.55, 12, 0, 0.275, 0, STONE, { vary: 0.12 }), cyl(1.9, 1.9, 0.1, 12, 0, 0.57, 0, STONE2, { vary: 0.08 }), cyl(1.5, 1.5, 0.04, 12, 0, 0.5, 0, 0x4fb8d8, { glow: 0.55, vary: 0.05 }),
      cyl(0.3, 0.42, 1.25, 8, 0, 0.9, 0, STONE2, { vary: 0.1 }), cyl(0.95, 0.5, 0.2, 10, 0, 1.55, 0, STONE, { vary: 0.1 }), cyl(0.82, 0.82, 0.03, 10, 0, 1.64, 0, 0x6fd0e8, { glow: 0.6 }),
      cyl(0.16, 0.24, 0.8, 6, 0, 2.05, 0, STONE2), cyl(0.5, 0.26, 0.14, 8, 0, 2.48, 0, STONE), cyl(0.42, 0.42, 0.03, 8, 0, 2.54, 0, 0x8fe0f0, { glow: 0.7 })];
    { const g = new THREE.OctahedronGeometry(0.3, 0); g.scale(1, 1.7, 1); g.translate(0, 3.05, 0); P.push(paint(g, tone(0x7df0ff, 0.08), 2.4, 0)); }   // the glowing crystal on top
    for (let i = 0; i < 8; i++) { const a = i * 0.785; P.push(box(0.05, 0.5, 0.05, Math.cos(a) * 0.62, 1.42, Math.sin(a) * 0.62, 0xbfeaf6, { glow: 0.9, rz: Math.cos(a) * 0.5, rx: -Math.sin(a) * 0.5 })); }   // water arcs
    for (let i = 0; i < 6; i++) { const a = i * 1.047 + 0.3; P.push(octa(0.07, Math.cos(a) * 1.1, 0.55, Math.sin(a) * 1.1, GOLD, { glow: 0.9, sy: 0.3 })); }   // lucky coins in the water
    L.push(...place(P, x, Y, z, 0.2)); colliders.addCircle(x, z, 1.95, 'fountain');
    for (const a of [45, 135, 225, 315]) { const r = a * Math.PI / 180; bench(x + Math.cos(r) * 3.6, z + Math.sin(r) * 3.6, Math.atan2(-Math.cos(r), -Math.sin(r)), 0x8a5a34); }
    for (const a of [20, 70, 110, 160, 200, 250, 290, 340]) { const r = a * Math.PI / 180; if (a === 250 || a === 290 || a === 200) continue; /* keeps the shop doors and Condo Row clear */ tub(x + Math.cos(r) * 4.75, z + Math.sin(r) * 4.75, 0.9, 0x9a948a); }
    lamps.push(new THREE.Vector3(x, Y + 3.0, z));
  }

  // ------------------------------------------------------------------ shops
  const shopGoods = {   // what fills the back shelves: (x, y, z) → geometry list
    'shop-toys': (x, y, z, i) => i % 4 === 0 ? [fb(0.22, 0.22, 0.22, x, y + 0.11, z, pick(TOYS), { ry: R(0, 1) })] : i % 4 === 1 ? [fo(0.13, x, y + 0.13, z, pick(TOYS))] : i % 4 === 2
      ? [fc(0.07, 0.1, 0.3, 6, x, y + 0.15, z, 0xf4f0e6), fo(0.09, x, y + 0.36, z, 0xd9463a, { sy: 1.6 })]                                     // a rocket
      : [fo(0.11, x, y + 0.11, z, 0xb98a5a), fo(0.085, x, y + 0.27, z, 0xb98a5a), fo(0.035, x - 0.06, y + 0.35, z, 0xb98a5a), fo(0.035, x + 0.06, y + 0.35, z, 0xb98a5a)],   // a bear
    'shop-bakery': (x, y, z, i) => i % 3 === 0 ? [fo(0.17, x, y + 0.09, z, 0xd9a05a, { sy: 0.55 })] : i % 3 === 1 ? [fc(0.15, 0.13, 0.08, 8, x, y + 0.04, z, 0xe8c07a), fc(0.13, 0.13, 0.02, 8, x, y + 0.09, z, pick([0xb5413a, 0x6a3a8a, 0xffe066]))]
      : [fb(0.42, 0.08, 0.09, x, y + 0.05, z, 0xd9a05a, { ry: 0.3 }), fb(0.42, 0.08, 0.09, x, y + 0.1, z, 0xc98a4a, { ry: -0.2 })],
    'shop-sweets': (x, y, z) => { const c = pick([0xff8fc8, 0x8fd0ff, 0xffe066, 0x9a6bd0, 0x7fc24a, 0xff7a5c]); return [fc(0.11, 0.1, 0.24, 8, x, y + 0.12, z, 0xdff4ff, { glow: 1.1 }), fc(0.1, 0.1, 0.16, 8, x, y + 0.1, z, c, { glow: 1.2 }), fc(0.12, 0.12, 0.03, 8, x, y + 0.255, z, 0xd9463a)]; },
    'shop-flowers': (x, y, z) => { const c = pick(FLOWERS); return [fc(0.11, 0.08, 0.16, 6, x, y + 0.08, z, 0xc77b4a), fo(0.1, x, y + 0.3, z, c, { sy: 1.2 }), fo(0.08, x + 0.07, y + 0.24, z + 0.04, c), fo(0.07, x - 0.06, y + 0.22, z - 0.03, 0x4f9e3c)]; },
    'shop-books': (x, y, z) => { const P = []; for (let k = 0; k < 3; k++) P.push(fb(0.07, R(0.22, 0.3), 0.2, x - 0.09 + k * 0.09, y + 0.14, z, pick(BOOKS))); return P; },
  };
  SHOPS.forEach((b, si) => {
    const X = [], N = [], { w, d } = b, hw = w / 2, hd = d / 2, { T, H } = ST, ix = hw - T, iz = hd - T, [A1, A2] = b.awning;
    const EXT = C(b.wall), INT = C(0xfaf0d8), TILE1 = C(0xf4ead6), TILE2 = C(b.awning[0]).lerp(C(0xffffff), 0.55);
    const extFn = (cx, cy, cz, nx, ny, nz, o) => { if (nz > 0.5) { o.copy(EXT).multiplyScalar(0.96 + 0.07 * rand()); return 0; } o.copy(INT).multiplyScalar(0.94 + 0.1 * rand()); return 1; };
    const dx = SHOP_DOOR_X, DH = ST.DOOR_HALF;
    // ---- shell: big display window + doorway in front, small high windows on the sides
    N.push(...place(wall(w, [{ u0: dx - DH, u1: dx + DH, y0: 0, y1: ST.DOOR_H }, { u0: -2.2, u1: -0.1, y0: 0.6, y1: 2.1 }], extFn, b.trim, H, T), 0, 0, hd - T / 2, 0));
    N.push(...place(wall(w, [], extFn, b.trim, H, T), 0, 0, -(hd - T / 2), Math.PI));
    for (const sx of [1, -1]) N.push(...place(wall(d - 2 * T, [{ u0: -0.6, u1: 0.6, y0: 1.5, y1: 2.2 }], extFn, b.trim, H, T), sx * (hw - T / 2), 0, 0, sx * Math.PI / 2));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) X.push(box(0.2, H, 0.2, sx * hw, H / 2, sz * hd, b.trim));
    { const TR = C(b.trim); N.push(paint(xf(new THREE.BoxGeometry(w + 0.14, 0.14, d + 0.14), 0, H - 0.07, 0, {}), (cx, cy, cz, nx, ny, nz, o) => { if (ny < -0.5) { o.copy(INT).multiplyScalar(0.92); return 0.9; } o.copy(TR); return 0; }, 0, 0));
      N.push(paint(xf(new THREE.BoxGeometry(w - 2 * T, 0.06, d - 2 * T, 8, 1, 8), 0, 0.01, 0, {}), (cx, cy, cz, nx, ny, nz, o) => { o.copy(((Math.floor((cx + 9) / 0.61) + Math.floor((cz + 9) / 0.585)) & 1) ? TILE1 : TILE2).multiplyScalar(0.96 + 0.06 * rand()); return 0.8; }, 0, 0)); }
    // ---- roof, a false-front fascia carrying the shop sign, and a striped awning with a scalloped edge
    { const r = prism(w + 0.6, 1.35, d + 0.7, b.roofCol, b.wall); r.translate(0, H, 0); X.push(r); }
    X.push(box(w + 0.3, 0.95, 0.16, 0, H + 0.42, hd + 0.03, b.wall, { vary: 0.03 }), box(w + 0.46, 0.12, 0.26, 0, H + 0.93, hd + 0.03, b.trim), box(w * 0.6, 0.3, 0.16, 0, H + 1.12, hd + 0.03, b.wall), box(w * 0.6 + 0.16, 0.1, 0.24, 0, H + 1.3, hd + 0.03, b.trim));
    sign(b, 'shop' + si, 4.5, 0.84, 0, H + 0.44, hd + 0.12);
    for (let i = 0; i < 8; i++) { const x = -hw + 0.1 + (i + 0.5) * (w - 0.2) / 8, c = i % 2 ? A2 : A1; X.push(box((w - 0.2) / 8, 0.05, 1.3, x, 2.42, hd + 0.6, c, { rx: 0.32, vary: 0.03 }), box((w - 0.2) / 8 - 0.04, 0.2, 0.04, x, 2.13, hd + 1.2, c, { vary: 0.03 })); }
    for (const sx of [-1, 1]) X.push(box(0.05, 0.05, 1.25, sx * (hw - 0.12), 2.35, hd + 0.6, 0x3a3a44, { rx: 0.32 }));
    X.push(box(1.7, 0.07, 0.9, dx, 0.035, hd + 0.45, STONE2, { vary: 0.08 }), box(1.1, 0.025, 0.55, dx, 0.085, hd + 0.42, C(A1).lerp(C(0x3a2a22), 0.3).getHex(), { vary: 0.08 }));
    for (const sx of [-1, 1]) X.push(box(0.12, ST.DOOR_H + 0.1, T + 0.1, dx + sx * (DH + 0.04), ST.DOOR_H / 2, hd - T / 2, b.trim, { glow: 0.3 }));
    X.push(box(2 * DH + 0.32, 0.14, T + 0.12, dx, ST.DOOR_H + 0.07, hd - T / 2, b.trim, { glow: 0.3 }), box(2.3, 0.1, 0.3, -1.15, 0.56, hd + 0.08, b.trim), box(2.2, 0.5, 0.1, -1.15, 0.3, hd + 0.02, C(b.wall).multiplyScalar(0.86).getHex()));
    sign(b, 'open', 0.62, 0.155, hw - 0.42, 1.5, hd + 0.02);
    X.push(box(0.05, 0.05, 0.3, dx - DH - 0.28, 2.3, hd + 0.15, WOOD2), box(0.18, 0.24, 0.18, dx - DH - 0.28, 2.1, hd + 0.28, LAMP, { glow: 1 }), box(0.24, 0.05, 0.24, dx - DH - 0.28, 2.24, hd + 0.28, WOOD2));
    lampAt(b, dx, 1.9, hd + 1.4);
    // ---- inside: the stock table by the window with price tags, counter + till, stocked shelves, lamps, how-to board
    const tt = TABLE;
    N.push(fb(tt.w, 0.06, tt.d, tt.x, tt.top - 0.03, tt.z, WOOD), fb(tt.w + 0.06, 0.02, 0.3, tt.x, tt.top + 0.006, tt.z, A1));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) N.push(fb(0.07, tt.top - 0.06, 0.07, tt.x + sx * (tt.w / 2 - 0.08), (tt.top - 0.06) / 2, tt.z + sz * (tt.d / 2 - 0.08), WOOD2));
    cbox(b, tt.x, tt.z, tt.w / 2, tt.d / 2, 'table');
    for (const sl of slots(b.id)) {
      N.push(fb(0.2, 0.014, 0.2, sl.lx, tt.top + 0.02, sl.lz, 0xfff8ea));                                      // a doily under each thing
      if (sl.k === 0) { N.push(fb(0.21, 0.15, 0.02, sl.lx, tt.top + 0.085, tt.z - tt.d / 2 + 0.045, WOOD2)); sign(b, 'price' + sl.item.price, 0.19, 0.127, sl.lx, tt.top + 0.085, tt.z - tt.d / 2 + 0.033, Math.PI); }
    }
    const cz = -0.95, cx0 = 0.95;
    N.push(fb(2.3, 0.9, 0.6, cx0, 0.45, cz, C(b.wall).multiplyScalar(0.8).getHex()), fb(2.42, 0.07, 0.72, cx0, 0.935, cz, WOOD), fb(2.3, 0.12, 0.03, cx0, 0.72, cz + 0.31, A1));
    N.push(fb(0.42, 0.28, 0.36, cx0 + 0.7, 1.11, cz, 0x3a3a44), fb(0.34, 0.14, 0.04, cx0 + 0.7, 1.31, cz - 0.1, 0x9fe8c0, { glow: 2.2, rx: 0.3 }), fb(0.36, 0.06, 0.2, cx0 + 0.7, 0.99, cz + 0.24, 0x55555f),   // the till
      fc(0.07, 0.09, 0.07, 8, cx0 - 0.1, 1.005, cz + 0.1, GOLD, { glow: 1.1 }), fo(0.03, cx0 - 0.1, 1.06, cz + 0.1, GOLD, { glow: 1.1 }));                                              // brass bell
    cbox(b, cx0, cz, 1.2, 0.36, 'counter');
    const goods = shopGoods[b.id];
    for (const sy of [0.55, 1.15, 1.75]) {
      N.push(fb(w - 2 * T - 0.1, 0.05, 0.34, 0, sy, -iz + 0.18, WOOD));
      for (let i = 0; i < 9; i++) N.push(...goods(-ix + 0.34 + i * 0.53 + R(-0.05, 0.05), sy + 0.025, -iz + 0.18, i + (sy * 10 | 0)));
    }
    for (const sx of [-1, 0, 1]) N.push(fb(0.07, 1.8, 0.34, sx * (ix - 0.06), 0.9, -iz + 0.18, WOOD2));
    for (const lx of [-1.1, 1.1]) N.push(fb(0.03, 0.42, 0.03, lx, H - 0.3, 0.2, WOOD2), box(0.26, 0.2, 0.26, lx, H - 0.6, 0.2, 0xffd890, { glow: 3.2, ry: 0.78 }), fb(0.4, 0.05, 0.4, lx, H - 0.48, 0.2, A1, { ry: 0.78 }));
    sign(b, 'menuB', 0.95, 0.95, ix - 0.02, 1.55, 0.6, -Math.PI / 2);
    N.push(fb(0.04, 1.05, 1.05, ix - 0.01, 1.55, 0.6, WOOD2));
    N.push(fc(0.2, 0.2, 0.04, 10, ix - 0.03, 2.2, -0.9, 0xfff8ea, { rz: Math.PI / 2 }), fc(0.23, 0.23, 0.03, 10, ix - 0.02, 2.2, -0.9, b.trim, { rz: Math.PI / 2 }), fb(0.02, 0.15, 0.02, ix - 0.055, 2.26, -0.9, 0x241812), fb(0.02, 0.02, 0.11, ix - 0.055, 2.2, -0.95, 0x241812));   // wall clock
    N.push(fc(0.2, 0.15, 0.34, 8, ix - 0.3, 0.17, iz - 0.35, 0xc77b4a), ...[0, 1, 2, 3].map((i) => fo(0.17, ix - 0.3 + R(-0.1, 0.1), 0.5 + i * 0.17, iz - 0.35 + R(-0.1, 0.1), [0x4f9e3c, 0x69b244, 0x3f9150][i % 3], { sy: 1.4 })));                              // a big plant by the door
    N.push(fc(0.17, 0.17, 0.05, 8, cx0 + 0.2, 0.55, cz - 0.62, WOOD), fc(0.04, 0.06, 0.52, 5, cx0 + 0.2, 0.26, cz - 0.62, WOOD2));                                              // the keeper's stool
    N.push(fb(1.5, 0.02, 0.9, dx, 0.05, iz - 0.6, A1), fb(1.2, 0.02, 0.6, dx, 0.057, iz - 0.6, 0xfff2dc));                                                                         // welcome mat
    N.push(fc(0.2, 0.16, 0.22, 8, cx0 - 0.85, 1.08, cz, 0xc9a26a), ...[0, 1, 2, 3, 4].map((i) => fo(0.07, cx0 - 0.85 + R(-0.1, 0.1), 1.22, cz + R(-0.1, 0.1), i % 2 ? A1 : pick(TOYS), { glow: 1 })));   // a basket of something on the counter
    // ---- each shop's own character, inside (left wall) and out on the pavement
    const lx0 = -ix + 0.45;
    if (b.id === 'shop-toys') {
      N.push(fb(0.9, 0.12, 0.3, lx0 + 0.25, 0.1, -0.5, 0xd9463a, { rz: 0.0 }), fb(0.6, 0.4, 0.26, lx0 + 0.25, 0.5, -0.5, 0xb98a5a), fb(0.2, 0.36, 0.2, lx0 + 0.62, 0.84, -0.5, 0xb98a5a, { rz: -0.3 }), fb(0.06, 0.3, 0.06, lx0 + 0.02, 0.8, -0.5, 0x4a3222, { rz: 0.5 }));   // rocking horse
      for (let i = 0; i < 9; i++) N.push(fb(0.24, 0.24, 0.24, lx0 - 0.1 + (i % 3) * 0.26, 0.12 + ((i / 3) | 0) * 0.24, 0.45 + R(-0.03, 0.03), TOYS[i % 6], { ry: R(-0.2, 0.2) }));   // block tower
      N.push(fb(0.03, 0.03, 1.6, lx0 - 0.3, 2.3, -0.2, 0xd9463a), fo(0.24, lx0 - 0.15, 2.05, -0.8, 0x8fd0ff, { sy: 0.4 }), fb(0.5, 0.06, 0.16, lx0 - 0.15, 2.1, 0.3, 0xffcf4a, { ry: 0.5 }));   // hanging planes
      X.push(...place([cyl(0.12, 0.12, 1.9, 6, 0, 0.95, 0, 0xffcf4a), octa(0.16, 0, 2.02, 0, 0xd9463a, { sy: 1.6, glow: 0.3 }), cyl(0.125, 0.125, 0.25, 6, 0, 0.35, 0, 0x3f8fd9)], -hw + 0.35, 0, hd + 0.5, 0));   // giant pencil
      X.push(...place([fo(0.3, 0, 0.3, 0, 0xd9463a, { glow: 0 }), box(0.62, 0.05, 0.05, 0, 0.3, 0, 0xffffff)], -0.25, 0, hd + 1.0, 0.4));                                                              // big ball
    } else if (b.id === 'shop-bakery') {
      N.push(fb(1.1, 1.5, 1.0, lx0 + 0.1, 0.75, -1.5, 0xa8604a), box(0.6, 0.4, 0.06, lx0 + 0.66, 0.75, -1.5, 0x241812, { ry: Math.PI / 2 }), fb(1.2, 0.1, 1.1, lx0 + 0.1, 1.55, -1.5, STONE2), fb(0.4, 1.3, 0.4, lx0 - 0.1, 2.2, -1.7, 0xa8604a));
      for (let i = 0; i < 3; i++) N.push(fo(0.12 - i * 0.02, lx0 + 0.64, 0.66 + (i % 2) * 0.07, -1.62 + i * 0.12, [0xff8a2c, 0xffc94a, 0xff5e3a][i], { glow: 3.2, sy: 1.6 }));
      N.push(fb(0.5, 0.75, 0.9, lx0, 0.375, 0.2, WOOD), fb(0.56, 0.05, 0.96, lx0, 0.78, 0.2, 0xfff8ea));
      for (let i = 0; i < 5; i++) N.push(fo(0.14, lx0 + R(-0.1, 0.1), 0.88, -0.15 + i * 0.17, 0xd9a05a, { sy: 0.55 }));
      X.push(...place([cyl(0.04, 0.05, 2.0, 5, 0, 1.0, 0, WOOD2), fo(0.3, 0, 2.3, 0, 0xd9a05a, { sy: 0.75, glow: 0.4 }), fo(0.15, -0.16, 2.36, 0.12, 0xe8c07a, { glow: 0.4 }), fo(0.15, 0.16, 2.36, 0.12, 0xe8c07a, { glow: 0.4 })], -hw + 0.35, 0, hd + 0.5, 0));   // pretzel-ish sign
    } else if (b.id === 'shop-sweets') {
      N.push(fb(0.7, 0.9, 1.5, lx0, 0.45, -0.6, 0xdff4ff), fb(0.74, 0.05, 1.54, lx0, 0.92, -0.6, 0xff8fc8), fb(0.6, 0.03, 1.4, lx0, 0.96, -0.6, 0xbfeaf6, { glow: 1.6 }));   // ice-cream freezer
      for (let i = 0; i < 4; i++) N.push(fo(0.12, lx0 + 0.02, 1.04, -1.1 + i * 0.34, [0xfff2dc, 0xff8fc8, 0x7a4a2c, 0x7fc24a][i], { glow: 1.2 }));
      N.push(fc(0.03, 0.03, 1.5, 5, lx0 - 0.15, 0.75, 0.6, 0xffffff), fc(0.36, 0.36, 0.08, 12, lx0 - 0.15, 1.75, 0.6, 0xff8fc8, { rx: Math.PI / 2, glow: 1 }), fc(0.22, 0.22, 0.1, 10, lx0 - 0.15, 1.75, 0.6, 0xffffff, { rx: Math.PI / 2, glow: 1 }), fc(0.1, 0.1, 0.12, 8, lx0 - 0.15, 1.75, 0.6, 0xd9463a, { rx: Math.PI / 2, glow: 1 }));
      X.push(...place([cyl(0.03, 0.04, 1.6, 5, 0, 0.8, 0, 0xffffff), cyl(0.42, 0.42, 0.1, 12, 0, 1.95, 0, 0xff8fc8, { rx: Math.PI / 2, glow: 0.4 }), cyl(0.27, 0.27, 0.12, 10, 0, 1.95, 0, 0xffffff, { rx: Math.PI / 2, glow: 0.4 }), cyl(0.12, 0.12, 0.14, 8, 0, 1.95, 0, 0x8fd0ff, { rx: Math.PI / 2, glow: 0.4 })], -hw + 0.35, 0, hd + 0.5, 0));
      X.push(...place([cyl(0.2, 0.05, 0.6, 8, 0, 0.5, 0, 0xe8c07a), fo(0.24, 0, 0.92, 0, 0xfff2dc, { glow: 0.3 }), fo(0.2, 0, 1.18, 0, 0xff8fc8, { glow: 0.3 }), fo(0.07, 0, 1.4, 0, 0xd9463a, { glow: 0.5 }), cyl(0.05, 0.08, 0.3, 6, 0, 0.15, 0, 0x3a3a44)], -0.3, 0, hd + 1.05, 0));   // a giant cone
    } else if (b.id === 'shop-flowers') {
      for (let r = 0; r < 3; r++) { N.push(fb(0.5, 0.05, 1.7, lx0 - 0.1 + r * 0.02, 0.3 + r * 0.42, -0.6, WOOD), fb(0.5, 0.3 + r * 0.42, 0.06, lx0 - 0.1, (0.3 + r * 0.42) / 2, -1.42, WOOD2), fb(0.5, 0.3 + r * 0.42, 0.06, lx0 - 0.1, (0.3 + r * 0.42) / 2, 0.22, WOOD2));
        for (let i = 0; i < 5; i++) { const z = -1.3 + i * 0.35, c = pick(FLOWERS); N.push(fc(0.1, 0.08, 0.2, 6, lx0 - 0.1, 0.43 + r * 0.42, z, [0x6fa8c8, 0xc77b4a, 0x8f9aa0][r]), fo(0.11, lx0 - 0.1, 0.68 + r * 0.42, z, c, { sy: 1.3 }), fo(0.08, lx0 - 0.02, 0.62 + r * 0.42, z + 0.05, c), fo(0.07, lx0 - 0.17, 0.6 + r * 0.42, z - 0.04, 0x4f9e3c)); } }
      for (let i = 0; i < 6; i++) N.push(fb(0.02, 0.5, 0.02, -1.6 + i * 0.5, H - 0.4, -1.2, 0x4f9e3c), fo(0.14, -1.6 + i * 0.5, H - 0.72, -1.2, i % 2 ? 0x4f9e3c : 0x69b244, { sy: 1.3 }));   // hanging baskets
      for (let i = 0; i < 4; i++) { const p = W2(b, -2.1 + i * 0.5, 0, hd + 0.9); tub(p.x, p.z, 0.62, [0x6fa8c8, 0xc77b4a, 0x8f9aa0, 0xe8c07a][i]); }
      X.push(...place([box(0.9, 0.05, 0.5, 0, 0.75, 0, WOOD), box(0.06, 0.75, 0.06, -0.38, 0.375, 0, WOOD2), box(0.06, 0.75, 0.06, 0.38, 0.375, 0, WOOD2), cyl(0.2, 0.2, 0.06, 8, -0.5, 0.2, 0.2, WOOD2, { rz: Math.PI / 2 }),
        octa(0.12, -0.25, 0.92, 0, 0xff8fc8, { glow: 0.3 }), octa(0.12, 0, 0.94, 0, 0xffe066, { glow: 0.3 }), octa(0.12, 0.25, 0.92, 0, 0xc09bff, { glow: 0.3 })], 0.35, 0, hd + 1.05, 0.2));   // flower barrow
    } else {
      N.push(fb(0.36, 2.3, 2.0, lx0 - 0.27, 1.15, -0.8, WOOD2));
      for (let r = 0; r < 5; r++) for (let i = 0; i < 11; i++) N.push(fb(0.2, R(0.24, 0.33), 0.12, lx0 - 0.16, 0.26 + r * 0.44, -1.68 + i * 0.17, pick(BOOKS)));
      N.push(fb(0.8, 0.4, 0.8, lx0 + 0.25, 0.25, 0.75, 0x7d5a8c), fb(0.8, 0.6, 0.2, lx0 + 0.25, 0.7, 1.05, 0x7d5a8c), fb(0.16, 0.26, 0.8, lx0 - 0.07, 0.56, 0.75, 0x6a4a7a), fb(0.16, 0.26, 0.8, lx0 + 0.57, 0.56, 0.75, 0x6a4a7a),   // armchair
        fc(0.03, 0.05, 1.5, 5, lx0 + 0.85, 0.75, 1.0, 0x3a3a44), fc(0.2, 0.12, 0.24, 8, lx0 + 0.85, 1.56, 1.0, 0xffe9b0, { glow: 2.4 }));                                                              // reading lamp
      X.push(...place([box(1.1, 0.05, 0.5, 0, 0.72, 0, WOOD), box(1.1, 0.4, 0.04, 0, 0.5, -0.24, WOOD2), cyl(0.18, 0.18, 0.05, 8, -0.45, 0.18, 0.28, WOOD2, { rz: Math.PI / 2 }), cyl(0.18, 0.18, 0.05, 8, 0.45, 0.18, 0.28, WOOD2, { rz: Math.PI / 2 }),
        ...[0, 1, 2, 3, 4, 5, 6].map((i) => box(0.1, R(0.22, 0.3), 0.3, -0.4 + i * 0.13, 0.88, 0, pick(BOOKS), { glow: 0.1 }))], 0.3, 0, hd + 1.05, -0.15));                                         // book cart
      X.push(...place([fo(0.2, 0, 0.24, 0, 0x9a7a52, { sy: 1.25 }), fo(0.14, 0, 0.56, 0, 0xb98a5a), fo(0.045, -0.06, 0.6, 0.1, 0xffe066, { glow: 1 }), fo(0.045, 0.06, 0.6, 0.1, 0xffe066, { glow: 1 }), fo(0.04, 0, 0.54, 0.13, 0xe08a3c)], 0, H + 1.38, hd + 0.03, 0));   // the owl on the fascia
    }
    if (b.id === 'shop-bakery' || b.id === 'shop-sweets') {   // A-frame menu board on the pavement
      const mx = -1.4, mz = hd + 1.2;
      X.push(...place([box(0.8, 0.95, 0.05, 0, 0.5, 0.12, WOOD2, { rx: -0.2 }), box(0.8, 0.95, 0.05, 0, 0.5, -0.12, WOOD2, { rx: 0.2 })], mx, 0, mz, 0));
      { const q = signQuad('menuA', 0.7, 0.7, 0, 0, 0); q.rotateX(-0.2); q.translate(mx, 0.55, mz + 0.16); q.rotateY(b.yaw); q.translate(b.cx, Y, b.cz); S.push(q); }
      circ(b, mx, mz, 0.3, 'board');
    }
    put(N, b, I); put(X, b, L);
    shell(b, T, DH, dx, b.id);
  });
  // pavement extras along Market Street
  barrel(44.4, 27.6); barrel(44.95, 27.9, 0.8); crate(56.35, 26.1, 0.5, 0.3); crate(56.4, 26.15, 0.36, 0.9, 0.5); crate(38.6, 33.0, 0.5, 0.2); barrel(38.3, 33.7, 0.85);
  tree(41.0, 25.6, 1.15, true); bench(41.0, 27.6, Math.PI); tub(39.6, 27.4, 0.8); tub(42.6, 27.4, 0.8);   // the pocket garden by the arch
  tree(57.0, 37.4, 1.05); tree(37.6, 37.0, 1.0, true);

  // ------------------------------------------------------------------ condos (three blocks, three flats each)
  const PAL = [0xd9463a, 0x3f8fd9, 0x5fb46a, 0xe8a04a, 0x9a6bd0, 0x3f8f8a, 0xff8fc8, 0xd8a03c, 0x6a8ad0];
  CONDOS.forEach((b, ci) => {
    const X = [], N = [], { w, d } = b, hw = w / 2, hd = d / 2, { T, H, UP } = CD, iz = hd - T;
    const EXT = C(b.wall), INT = C(0xf7ecd4), WD = C(WOOD), WD2 = C(0x7a5636);
    const extFn = (cx, cy, cz, nx, ny, nz, o) => { if (nz > 0.5) { o.copy(EXT).multiplyScalar(0.96 + 0.07 * rand()); return 0; } o.copy(INT).multiplyScalar(0.94 + 0.1 * rand()); return 1; };
    const inFn = (cx, cy, cz, nx, ny, nz, o) => { o.copy(INT).multiplyScalar(0.93 + 0.1 * rand()); return 1; };
    const woodIn = (cx, cy, cz, nx, ny, nz, o) => { o.copy(WD).lerp(WD2, rand() * 0.7); return 0.8; };
    const front = [], back = [];
    for (let k = 0; k < 3; k++) { const ux = (k - 1) * UNIT_W; front.push({ u0: ux + UNIT_DOOR - UNIT_DOOR_HALF, u1: ux + UNIT_DOOR + UNIT_DOOR_HALF, y0: 0, y1: 1.98 }, { u0: ux + 0.25, u1: ux + 1.45, y0: 0.9, y1: 1.85 }); back.push({ u0: -ux - 0.6, u1: -ux + 0.6, y0: 1.0, y1: 1.8 }); }
    N.push(...place(wall(w, front, extFn, b.trim, H, T), 0, 0, hd - T / 2, 0), ...place(wall(w, back, extFn, b.trim, H, T), 0, 0, -(hd - T / 2), Math.PI));
    for (const sx of [1, -1]) N.push(...place(wall(d - 2 * T, [{ u0: -0.5, u1: 0.5, y0: 1.0, y1: 1.8 }], extFn, b.trim, H, T), sx * (hw - T / 2), 0, 0, sx * Math.PI / 2));
    for (const px of [-2, 2]) N.push(box(T, H, d - 2 * T, px, H / 2, 0, inFn));                                    // party walls
    N.push(paint(xf(new THREE.BoxGeometry(w - 2 * T, 0.06, d - 2 * T, 12, 1, 8), 0, 0.01, 0, {}), woodIn, 0, 0));
    { const TR = C(b.trim); N.push(paint(xf(new THREE.BoxGeometry(w + 0.1, 0.16, d + 0.1), 0, H - 0.08, 0, {}), (cx, cy, cz, nx, ny, nz, o) => { if (ny < -0.5) { o.copy(INT).multiplyScalar(0.92); return 0.9; } o.copy(TR); return 0; }, 0, 0)); }
    // ---- upper storey (looks lived-in from outside: lit panes, balconies), roof, chimneys
    X.push(box(w, UP, d, 0, H + UP / 2, 0, b.wall, { vary: 0.03 }), box(w + 0.16, 0.14, d + 0.16, 0, H + UP - 0.02, 0, b.trim));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) X.push(box(0.22, H + UP, 0.22, sx * hw, (H + UP) / 2, sz * hd, b.trim));
    { const r = prism(w + 0.9, 1.7, d + 1.0, b.roofCol, b.wall); r.translate(0, H + UP, 0); X.push(r); }
    for (const cx of [-3.4, 3.2]) X.push(box(0.55, 1.7, 0.55, cx, H + UP + 1.1, -0.9, 0xa8604a, { vary: 0.1 }), box(0.7, 0.1, 0.7, cx, H + UP + 2.0, -0.9, STONE2));
    smoke.push(W2(b, -3.4, H + UP + 2.1, -0.9));
    const pane = (x, y, z, ry, ww = 0.8, hh = 0.9) => X.push(box(ww, hh, 0.08, x, y, z, 0xffe9b0, { ry, glow: 1, vary: 0.03 }), box(ww + 0.06, 0.05, 0.1, x, y, z, b.trim, { ry }), box(0.05, hh + 0.06, 0.1, x, y, z, b.trim, { ry }));
    for (let k = 0; k < 3; k++) {
      const ux = (k - 1) * UNIT_W, ui = ci * 3 + k, fav = PAL[ui % PAL.length], uy = H + 1.25;
      pane(ux + 1.0, uy, hd + 0.02, 0); pane(ux, uy, -hd - 0.02, 0);
      X.push(box(0.8, 1.7, 0.08, ux - 0.75, H + 0.95, hd + 0.02, 0xffe9b0, { glow: 0.8 }), box(0.86, 0.06, 0.1, ux - 0.75, H + 1.82, hd + 0.02, b.trim), box(0.05, 1.7, 0.1, ux - 0.75, H + 0.95, hd + 0.02, b.trim));   // balcony door
      // balcony: slab, posts down to the ground (a little porch), railing, pots, and someone's washing
      X.push(box(3.3, 0.1, 1.15, ux, H + 0.03, hd + 0.57, b.trim), box(3.3, 0.06, 0.06, ux, H + 0.95, hd + 1.1, 0xf2e6cc));
      for (const sx of [-1.6, 1.6]) { X.push(box(0.1, H, 0.1, ux + sx, H / 2, hd + 1.08, 0xf2e6cc), box(0.06, 0.06, 1.1, ux + sx, H + 0.95, hd + 0.57, 0xf2e6cc)); circ(b, ux + sx, hd + 1.08, 0.08, 'porch'); }
      for (let i = 0; i <= 10; i++) X.push(box(0.04, 0.88, 0.04, ux - 1.6 + i * 0.32, H + 0.5, hd + 1.1, 0xf2e6cc));
      for (const [px, c] of [[-1.25, fav], [1.25, pick(FLOWERS)]]) X.push(cyl(0.13, 0.1, 0.22, 6, ux + px, H + 0.19, hd + 0.85, 0xc77b4a), octa(0.13, ux + px, H + 0.44, hd + 0.85, c, { glow: 0.3, sy: 1.2 }));
      if (k !== 1) for (let i = 0; i < 3; i++) X.push(box(0.3, 0.36, 0.02, ux - 0.4 + i * 0.4, H + 0.74, hd + 1.13, pick(PAL), { vary: 0.05 }));   // washing over the rail
      // front door: frame, step, mat, name plate, porch lantern, and the leaf swung inside
      const dxu = ux + UNIT_DOOR;
      for (const sx of [-1, 1]) X.push(box(0.1, 2.06, T + 0.08, dxu + sx * (UNIT_DOOR_HALF + 0.03), 1.03, hd - T / 2, b.trim, { glow: 0.3 }));
      X.push(box(2 * UNIT_DOOR_HALF + 0.26, 0.12, T + 0.1, dxu, 2.04, hd - T / 2, b.trim, { glow: 0.3 }), box(1.3, 0.06, 0.7, dxu, 0.03, hd + 0.4, STONE2, { vary: 0.08 }), box(0.9, 0.025, 0.45, dxu, 0.075, hd + 0.4, fav, { vary: 0.08 }));
      X.push(box(0.56, 0.24, 0.04, dxu, 2.3, hd + 0.03, WOOD)); sign(b, 'unit' + ui, 0.5, 0.21, dxu, 2.3, hd + 0.055);
      X.push(box(0.16, 0.2, 0.16, dxu + 0.8, 1.95, hd + 0.12, LAMP, { glow: 1 }), box(0.22, 0.04, 0.22, dxu + 0.8, 2.07, hd + 0.12, WOOD2));
      N.push(fb(0.06, 1.92, 0.94, dxu - UNIT_DOOR_HALF - 0.01, 0.97, iz - 0.48, fav), fb(0.07, 0.07, 0.07, dxu - UNIT_DOOR_HALF + 0.06, 1.0, iz - 0.84, GOLD, { glow: 1.2 }));
      // window box under the ground-floor window
      X.push(box(1.3, 0.18, 0.22, ux + 0.85, 0.78, hd + 0.12, WOOD, { vary: 0.1 }), box(1.2, 0.1, 0.16, ux + 0.85, 0.9, hd + 0.12, 0x4f9e3c, { vary: 0.15 }));
      for (let i = 0; i < 5; i++) X.push(octa(0.075, ux + 0.4 + i * 0.22, 1.0 + R(-0.02, 0.03), hd + 0.12, pick(FLOWERS), { glow: 0.25 }));
      // ---- the flat inside: bed, wardrobe, table by the window, rug, lamp, kitchenette, and one personal thing
      const x0 = ux - 2 + (k === 0 ? T : T / 2), x1 = ux + 2 - (k === 2 ? T : T / 2);
      const bx = x1 - 0.56, bz = -iz + 1.06;
      N.push(fb(1.0, 0.3, 2.0, bx, 0.2, bz, WOOD2), fb(0.9, 0.14, 1.9, bx, 0.42, bz, 0xfff6e6), fb(0.94, 0.07, 1.15, bx, 0.51, bz + 0.34, fav), fb(0.6, 0.12, 0.36, bx, 0.53, bz - 0.7, 0xffffff), fb(1.0, 0.85, 0.08, bx, 0.62, bz - 1.0, WOOD2));
      cbox(b, bx, bz, 0.52, 1.02, 'furniture');
      N.push(fb(0.9, 1.9, 0.5, x0 + 0.5, 0.95, -iz + 0.3, WOOD), fb(0.03, 1.7, 0.02, x0 + 0.5, 0.95, -iz + 0.56, WOOD2), fo(0.035, x0 + 0.42, 1.0, -iz + 0.58, GOLD), fo(0.035, x0 + 0.58, 1.0, -iz + 0.58, GOLD));   // wardrobe
      cbox(b, x0 + 0.5, -iz + 0.3, 0.47, 0.27, 'furniture');
      N.push(fb(1.5, 0.02, 1.1, ux + 0.1, 0.05, 0.3, fav), fb(1.2, 0.02, 0.8, ux + 0.1, 0.057, 0.3, 0xf2dfb0));
      const tx = ux + 0.95, tz = iz - 0.55;
      N.push(fb(1.0, 0.05, 0.6, tx, 0.72, tz, WOOD), fb(0.06, 0.7, 0.06, tx - 0.42, 0.35, tz, WOOD2), fb(0.06, 0.7, 0.06, tx + 0.42, 0.35, tz, WOOD2), fc(0.16, 0.16, 0.05, 8, tx - 0.05, 0.44, tz - 0.6, WOOD), fc(0.04, 0.05, 0.42, 5, tx - 0.05, 0.21, tz - 0.6, WOOD2),
        fc(0.05, 0.045, 0.1, 6, tx + 0.25, 0.8, tz, fav), fc(0.11, 0.11, 0.02, 8, tx - 0.2, 0.755, tz, 0xfff8ea), fc(0.06, 0.05, 0.14, 6, tx - 0.42 + 0.84, 0.82, tz + 0.15, 0x6fa8c8), fo(0.07, tx + 0.42, 0.96, tz + 0.15, pick(FLOWERS)));
      cbox(b, tx, tz, 0.5, 0.32, 'furniture');
      N.push(fb(0.5, 0.85, 1.3, x0 + 0.26, 0.425, 0.75, 0xe8e2d4), fb(0.54, 0.05, 1.34, x0 + 0.26, 0.875, 0.75, 0x8f9aa0), fb(0.3, 0.03, 0.3, x0 + 0.26, 0.905, 0.45, 0x3a3a44), fc(0.1, 0.08, 0.12, 8, x0 + 0.26, 0.98, 0.45, 0xd9463a), fb(0.2, 0.4, 0.9, x0 + 0.11, 1.75, 0.75, WOOD));   // kitchenette
      cbox(b, x0 + 0.26, 0.75, 0.27, 0.67, 'furniture');
      N.push(fb(0.03, 0.4, 0.03, ux, H - 0.3, 0, WOOD2), box(0.22, 0.22, 0.22, ux, H - 0.58, 0, 0xffd890, { glow: 3.2, ry: 0.78 }), fb(0.3, 0.05, 0.3, ux, H - 0.45, 0, fav, { ry: 0.78 }));
      const CUR = C(fav).lerp(C(0xffffff), 0.4).getHex();
      N.push(fb(0.22, 1.02, 0.03, ux + 0.2, 1.36, iz - 0.03, CUR), fb(0.22, 1.02, 0.03, ux + 1.5, 1.36, iz - 0.03, CUR), fb(1.6, 0.03, 0.03, ux + 0.85, 1.9, iz - 0.04, WOOD2),
        fb(0.24, 0.86, 0.03, ux - 0.72, 1.4, -iz + 0.03, CUR), fb(0.24, 0.86, 0.03, ux + 0.72, 1.4, -iz + 0.03, CUR), fb(1.7, 0.03, 0.03, ux, 1.86, -iz + 0.04, WOOD2));          // curtains front + back
      N.push(fb(0.5, 0.4, 0.03, bx - 0.02, 2.2, -iz + 0.02, WOOD2), fb(0.42, 0.32, 0.035, bx - 0.02, 2.2, -iz + 0.025, pick([0x8fd0ff, 0xffe9b0, 0xffd6ea, 0xbfe8c8])), fo(0.06, bx - 0.02, 2.2, -iz + 0.045, fav, { glow: 1.2 }));
      N.push(fb(0.09, 0.05, 0.2, bx - 0.64, 0.07, bz + 0.35, fav), fb(0.09, 0.05, 0.2, bx - 0.76, 0.07, bz + 0.38, fav));
      N.push(fb(0.3, 0.02, 0.4, tx - 0.3, 0.75, tz, 0xfff8ea), fb(0.04, 0.012, 0.12, tx - 0.24, 0.765, tz, [0xd9463a, 0x3f8fd9, 0x5fb46a][ui % 3]));                               // a drawing + crayon on the table
      const px = ux - 0.2, pz = -iz + 0.4, kind = ui % 5;
      if (kind === 0) N.push(fb(0.04, 1.3, 0.04, px - 0.25, 0.65, pz, WOOD2, { rz: 0.12 }), fb(0.04, 1.3, 0.04, px + 0.25, 0.65, pz, WOOD2, { rz: -0.12 }), fb(0.7, 0.55, 0.03, px, 1.05, pz + 0.05, 0xfff8ea, { rx: -0.12 }), fo(0.12, px - 0.1, 1.1, pz + 0.08, 0xffcf4a), fb(0.4, 0.14, 0.02, px, 0.9, pz + 0.07, 0x5fb46a, { rx: -0.12 }));   // easel
      else if (kind === 1) N.push(fb(0.9, 0.5, 0.36, px, 0.25, pz, WOOD2), fb(0.8, 0.5, 0.32, px, 0.76, pz, 0x6fd0e8, { glow: 1.6 }), fo(0.06, px - 0.2, 0.78, pz, 0xff8a2c, { glow: 2 }), fo(0.05, px + 0.15, 0.7, pz, 0xffe066, { glow: 2 }), fb(0.86, 0.04, 0.36, px, 1.03, pz, 0x3a3a44));   // aquarium
      else if (kind === 2) N.push(fb(0.36, 0.44, 0.1, px, 0.3, pz, 0xc98a4a, { rz: 0.1 }), fb(0.08, 0.7, 0.05, px + 0.07, 0.86, pz, WOOD2, { rz: 0.1 }), fc(0.07, 0.07, 0.02, 8, px, 0.34, pz + 0.06, 0x241812, { rx: Math.PI / 2 }), fb(0.4, 0.4, 0.4, px + 0.6, 0.2, pz, 0x3a3a44));   // guitar + amp
      else if (kind === 3) { N.push(fb(0.9, 0.04, 0.3, px, 1.4, pz - 0.1, WOOD), fb(0.9, 0.04, 0.3, px, 0.95, pz - 0.1, WOOD)); for (let i = 0; i < 8; i++) N.push(fb(0.09, R(0.22, 0.3), 0.2, px - 0.36 + i * 0.1, i < 4 ? 1.1 : 1.55, pz - 0.1, pick(BOOKS))); N.push(fo(0.14, px + 0.2, 1.12, pz - 0.1, 0x3f8fd9), fc(0.03, 0.06, 0.1, 5, px + 0.2, 0.99, pz - 0.1, WOOD2)); }   // books + globe
      else N.push(fc(0.2, 0.16, 0.36, 8, px, 0.18, pz, 0xc77b4a), ...[0, 1, 2, 3, 4].map((i) => fo(0.2, px + R(-0.15, 0.15), 0.55 + i * 0.2, pz + R(-0.15, 0.15), [0x4f9e3c, 0x69b244, 0x3f9150][i % 3], { sy: 1.4 })), fc(0.1, 0.08, 0.14, 6, px + 0.5, 0.07, pz, 0x6fa8c8), fo(0.1, px + 0.5, 0.24, pz, pick(FLOWERS)));   // indoor jungle
      lampAt(b, dxu, 1.9, hd + 1.9);
    }
    X.push(box(w + 0.3, 0.3, 0.14, 0, 0.1, -(hd + 0.06), STONE, { vary: 0.08 }));
    for (const sx of [-1, 1]) X.push(box(0.14, 0.3, d + 0.3, sx * (hw + 0.06), 0.1, 0, STONE, { vary: 0.08 }));
    // name board on the lawn, a row of mailboxes, a bike, a bench
    const sgx = -hw + 0.4, sgz = hd + 2.25;
    X.push(box(0.1, 1.5, 0.1, sgx - 1.2, 0.75, sgz, WOOD2), box(0.1, 1.5, 0.1, sgx + 1.2, 0.75, sgz, WOOD2), box(2.7, 0.62, 0.07, sgx, 1.25, sgz, WOOD, { vary: 0.08 }));
    { const r = prism(2.9, 0.2, 0.36, b.roofCol, WOOD); r.translate(sgx, 1.58, sgz); X.push(r); }
    sign(b, 'condo' + ci, 2.5, 0.5, sgx, 1.25, sgz + 0.045); circ(b, sgx - 1.2, sgz, 0.1, 'sign'); circ(b, sgx + 1.2, sgz, 0.1, 'sign');
    for (let k = 0; k < 3; k++) { const mx = hw - 1.6 + k * 0.42; X.push(box(0.3, 0.24, 0.42, mx, 1.12, sgz, PAL[(ci * 3 + k) % PAL.length], { vary: 0.04 }), box(0.03, 0.18, 0.1, mx + 0.16, 1.26, sgz + 0.05, 0xd9463a, { glow: 0.3 })); }
    X.push(box(1.3, 0.08, 0.1, hw - 1.18, 0.98, sgz, WOOD2), box(0.08, 1.0, 0.08, hw - 1.7, 0.5, sgz, WOOD2), box(0.08, 1.0, 0.08, hw - 0.66, 0.5, sgz, WOOD2));
    circ(b, hw - 1.18, sgz, 0.3, 'mailbox');
    put(N, b, I); put(X, b, L);
    // colliders: outer walls with three doorways, two party walls
    cbox(b, 0, -(hd - T / 2), hw, T / 2, b.id); cbox(b, hw - T / 2, 0, T / 2, hd, b.id); cbox(b, -(hw - T / 2), 0, T / 2, hd, b.id);
    cbox(b, -2, 0, T / 2, hd, b.id); cbox(b, 2, 0, T / 2, hd, b.id);
    let u = -hw;
    for (let k = 0; k < 3; k++) { const d0 = (k - 1) * UNIT_W + UNIT_DOOR - UNIT_DOOR_HALF, d1 = d0 + 2 * UNIT_DOOR_HALF; cbox(b, (u + d0) / 2, hd - T / 2, (d0 - u) / 2, T / 2, b.id); u = d1; }
    cbox(b, (u + hw) / 2, hd - T / 2, (hw - u) / 2, T / 2, b.id);
  });
  // door paths: stepping stones from each flat to the street
  for (const u of UNITS) { const b = u.condo, a = toWorld(b, u.ux + UNIT_DOOR, b.d / 2 + 1.5), e = toWorld(b, u.ux + UNIT_DOOR, b.d / 2 + 2.6); paver(a[0], a[1], 0.34); paver(e[0], e[1], 0.3); }
  // a washing line between Sunrise Court and Lagoon View, trees and benches along Condo Row
  { const x = 65.2, z0 = 7.6, z1 = 5.4;
    L.push(cyl(0.04, 0.05, 2.1, 5, x, Y + 1.05, z0, WOOD2), cyl(0.04, 0.05, 2.1, 5, x, Y + 1.05, z1, WOOD2), box(0.015, 0.015, z0 - z1, x, Y + 2.0, (z0 + z1) / 2, 0xf2e6cc));
    for (let i = 0; i < 5; i++) L.push(box(0.02, i % 2 ? 0.5 : 0.36, 0.3, x, Y + (i % 2 ? 1.74 : 1.81), z1 + 0.3 + i * 0.4, PAL[(i * 2) % PAL.length], { vary: 0.05 }));
    colliders.addCircle(x, z0, 0.07, 'pole'); colliders.addCircle(x, z1, 0.07, 'pole'); }
  tree(56.6, 9.5, 1.1); tree(56.6, -3.0, 1.0, true); tree(61.2, 21.6, 1.0, true); tree(66.5, 22.6, 1.1); tree(51.6, -8.6, 1.05); tree(66.2, -9.6, 1.0, true);
  bench(57.0, 0.6, Math.PI / 2); bench(57.0, 12.6, Math.PI / 2); tub(57.1, -5.6, 0.85); tub(57.1, 7.0, 0.85);

  // ------------------------------------------------------------------ the playground (west of Condo Row)
  {
    const px = 54.4, pz = 17.2;
    // sandpit
    L.push(...place([box(2.6, 0.2, 0.14, 0, 0.1, 1.3, WOOD, { vary: 0.1 }), box(2.6, 0.2, 0.14, 0, 0.1, -1.3, WOOD, { vary: 0.1 }), box(0.14, 0.2, 2.6, 1.3, 0.1, 0, WOOD, { vary: 0.1 }), box(0.14, 0.2, 2.6, -1.3, 0.1, 0, WOOD, { vary: 0.1 }),
      box(2.5, 0.1, 2.5, 0, 0.06, 0, 0xf0deaa, { vary: 0.05 }), cyl(0.14, 0.1, 0.18, 6, 0.4, 0.2, 0.3, 0xd9463a), octa(0.22, -0.4, 0.18, -0.3, 0xf0deaa, { sy: 0.9 }), octa(0.16, -0.1, 0.16, -0.5, 0xf0deaa, { sy: 0.9 }),
      box(0.04, 0.3, 0.04, 0.7, 0.2, -0.5, 0x3f8fd9, { rz: 0.4 }), box(0.14, 0.03, 0.1, 0.78, 0.07, -0.5, 0x3f8fd9)], px, Y, pz + 2.6, 0.2));
    // swings (A-frames, top bar, two seats on chains)
    const P = [cyl(0.05, 0.05, 3.0, 5, 0, 2.3, 0, 0xd9463a, { rz: Math.PI / 2 })];
    for (const sx of [-1.5, 1.5]) for (const sz of [-1, 1]) P.push(cyl(0.045, 0.045, 2.45, 5, sx, 1.15, sz * 0.45, 0x3f8fd9, { rx: -sz * 0.38 }));
    for (const sx of [-0.55, 0.55]) { P.push(box(0.5, 0.05, 0.2, sx, 0.55, 0.08, sx < 0 ? 0xffcf4a : 0x5fb46a, { rx: 0.08 })); for (const c of [-0.22, 0.22]) P.push(box(0.02, 1.75, 0.02, sx + c, 1.42, 0.04, 0x8f9aa0, { rx: 0.04 })); }
    L.push(...place(P, px, Y, pz - 1.2, Math.PI / 2));
    colliders.addCircle(px - 0.45, pz - 2.7, 0.12, 'swing'); colliders.addCircle(px + 0.45, pz - 2.7, 0.12, 'swing'); colliders.addCircle(px - 0.45, pz + 0.3, 0.12, 'swing'); colliders.addCircle(px + 0.45, pz + 0.3, 0.12, 'swing');
    // seesaw + a spring rider
    L.push(...place([cyl(0.22, 0.26, 0.5, 6, 0, 0.25, 0, 0x3a3a44), box(2.6, 0.07, 0.26, 0, 0.56, 0, 0xff8fc8, { rz: 0.14 }), box(0.04, 0.26, 0.3, -1.0, 0.56, 0, 0x3a3a44, { rz: 0.14 }), box(0.04, 0.26, 0.3, 1.0, 0.84, 0, 0x3a3a44, { rz: 0.14 })], px + 1.9, Y, pz - 1.0, Math.PI / 2 + 0.1));
    colliders.addCircle(px + 1.9, pz - 1.0, 0.28, 'seesaw');
    L.push(...place([cyl(0.08, 0.1, 0.4, 6, 0, 0.2, 0, 0x8f9aa0), fo(0.26, 0, 0.6, 0, 0x5fb46a, { glow: 0, sy: 0.8 }), fo(0.15, 0, 0.82, 0.22, 0x5fb46a, { glow: 0 }), box(0.3, 0.03, 0.03, 0, 0.9, 0.12, 0x3a3a44)], px + 1.8, Y, pz + 1.3, 2.4));
    colliders.addCircle(px + 1.8, pz + 1.3, 0.25, 'rider');
    bench(px - 1.9, pz + 0.4, Math.PI / 2, 0x8a5a34); tree(px - 1.6, pz - 3.2, 1.0);
  }

  // ------------------------------------------------------------------ Park Avenue: flags and tubs leading to the park gate
  for (const x of [61.6, 64.4]) for (const z of [27.75, 32.25]) {
    L.push(cyl(0.04, 0.05, 3.4, 5, x, Y + 1.7, z, 0xf2e6cc), octa(0.08, x, Y + 3.45, z, GOLD, { glow: 0.5 }), box(0.6, 0.34, 0.02, x + 0.32, Y + 3.15, z, pick(TOYS), { vary: 0.04, glow: 0.2 }));
    colliders.addCircle(x, z, 0.07, 'pole');
  }
  tub(66.2, 27.6, 0.9, 0x9a948a); tub(66.2, 32.4, 0.9, 0x9a948a);

  // windmill, lighthouse, allotment and the other outdoor stories; returns the two moving parts for village.js
  return buildLandmarks({ L, lamps, colliders, getHeight, Y });
}
