// world/village/layout.js — pure layout data + masks for the village (no imports, so terrain/flora can use it).
// OWNER: village agent. World coords, metres. Angles: a → (cos a, sin a) in the XZ plane around the village centre.

export const V = {
  x: 37, z: 8,          // village centre (the well)
  y: 3.8,               // flattened ground height
  rIn: 16.5, rOut: 26,  // fully flat inside rIn, blended back to natural terrain at rOut
  squareR: 5.0,         // paved square around the well
  ringR: 8.4,           // ring road (centre line)
  ringHalfW: 1.05,
};

const DEG = Math.PI / 180;
const smooth = (a, b, x) => { let t = (x - a) / (b - a); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };

// Road from the plaza (gap between the two south-east standing stones) to the west side of the ring road.
export const ROAD = [[6.6, 6.6], [10.8, 7.5], [16, 7.3], [22, 7.9], [V.x - V.ringR, V.z]];
export const ROAD_HALF_W = 1.1;
// Unpaved villager trails (kept clear of trees/rocks): road → lagoon shore east of the pier, road → the gong.
export const TRAIL_LAGOON = [[10.8, 7.5], [9.7, 2.0], [9.3, -5.5], [7.2, -12.3]];
export const TRAIL_PLAZA = [[6.6, 6.6], [-4.4, 1.3]];

// Ten 36° slots around the ring; slot 0 (west) is the entrance, slot 5 (east) is the player's house.
// w = size along the house's local X, d = along local Z (local +Z points at the door / village centre).
const DEFS = [
  null,
  { owner: 'Mira',    w: 4.8, d: 4.0, h: 2.5, roof: 'gableX', wall: 0xf3e2c0, roofCol: 0xc8553d, trim: 0x7a4a2c },
  { owner: 'Tobble',  w: 4.2, d: 4.2, h: 2.4, roof: 'hip',    wall: 0xcfe3ea, roofCol: 0x4f6f96, trim: 0x5a4632 },
  { owner: 'Wren',    w: 5.0, d: 3.8, h: 2.3, roof: 'gableZ', wall: 0xdcebc4, roofCol: 0x5f8a4e, trim: 0x6b4a2e },
  { owner: 'Old Fen', w: 4.4, d: 4.4, h: 2.8, roof: 'tall',   wall: 0xe9d8c8, roofCol: 0x7d5a8c, trim: 0x4f3a2a },
  { owner: 'player',  w: 6.8, d: 5.6, h: 2.7, roof: 'open',   wall: 0xfff4dc, roofCol: 0x3f6fb5, trim: 0x8a5a34 },
  { owner: 'Pip',     w: 4.0, d: 3.8, h: 2.2, roof: 'gableZ', wall: 0xffe0b8, roofCol: 0xe08a3c, trim: 0x7a4a2c },
  { owner: 'Juno',    w: 4.6, d: 4.2, h: 2.6, roof: 'gableX', wall: 0xe4d6f0, roofCol: 0x3f8f8a, trim: 0x54463a },
  { owner: 'Bram',    w: 5.0, d: 4.0, h: 2.4, roof: 'hip',    wall: 0xf6d9cf, roofCol: 0x9a5a3a, trim: 0x5a3c28 },
  { owner: 'Sunni',   w: 4.4, d: 4.0, h: 2.5, roof: 'tall',   wall: 0xfdf0b8, roofCol: 0xd8a03c, trim: 0x6b4a2e },
];

export const HOUSES = [];
for (let k = 1; k <= 9; k++) {
  const def = DEFS[k], a = Math.PI + k * 36 * DEG, R = def.owner === 'player' ? 13.5 : 12.8;
  const ca = Math.cos(a), sa = Math.sin(a);
  const cx = V.x + ca * R, cz = V.z + sa * R;
  const yaw = Math.atan2(-ca, -sa);                    // local +Z → toward the village centre
  const doorR = R - def.d / 2 - 0.6;
  HOUSES.push({
    ...def, id: def.owner === 'player' ? 'player-house' : 'house-' + k, slot: k, angle: a, cx, cz, yaw,
    doorX: V.x + ca * doorR, doorZ: V.z + sa * doorR,
    ringX: V.x + ca * V.ringR, ringZ: V.z + sa * V.ringR,
    c: Math.cos(yaw), s: Math.sin(yaw),
  });
}
export const PLAYER_HOUSE = HOUSES.find((h) => h.owner === 'player');

// world → house-local (out: [lx, lz])
export function toLocal(h, x, z, out) {
  const dx = x - h.cx, dz = z - h.cz;
  out[0] = dx * h.c - dz * h.s; out[1] = dx * h.s + dz * h.c;
  return out;
}

// ================================================================ the town (east lobe of the island)
// Gate Lane (south gate of the old ring) → Market Street (shops) → Fountain Square → Condo Row (north) and
// Park Avenue (east) → Lumen Park. Everything sits on one flat shelf at V.y, like the village green.
export const SQUARE = { x: 59, z: 30, r: 5.2 };
export const PARK = { x: 83, z: 30, r: 16, y: V.y, gate: { x: 67.2, z: 30 } };
export const MILL = { x: 80, z: -6 };          // windmill (north-east meadow)
export const LIGHT = { x: 94, z: 48 };         // lighthouse (eastern tip)
export const STREETS = [
  { id: 'gate',   a: [37, 16.4], b: [37, 30],   hw: 1.25 },
  { id: 'market', a: [37, 30],   b: [59, 30],   hw: 1.7 },
  { id: 'condo',  a: [59, 30],   b: [59, -9.5], hw: 1.5 },
  { id: 'avenue', a: [59, 30],   b: [68, 30],   hw: 1.9 },
];
// Flat pads (capsules a-b with radius r, plus the park disc): the terrain is levelled inside and blended over 7 m.
const PADS = [
  { a: [37, 19], b: [37, 30], r: 5 },
  { a: [40, 30], b: [59, 30], r: 10.5 },
  { a: [61.5, 30], b: [61.5, -13.5], r: 10 },
  { a: [59, 30], b: [70, 30], r: 8 },
  { a: [PARK.x, PARK.z], b: [PARK.x, PARK.z], r: PARK.r + 1.5 },
];
// Buildings. w along local X, d along local Z; local +Z points at the door / street (same convention as HOUSES).
// yaw: 0 faces +Z (south), PI faces -Z (north), -PI/2 faces -X (west), PI/2 faces +X (east).
const B_DEFS = [
  { id: 'shop-toys',    kind: 'shop', name: 'Toy Box',        keeper: 'Nilo',  cx: 47.5, cz: 24.9, yaw: 0,       w: 5.2, d: 5.0, h: 2.9, wall: 0xffd9a8, roofCol: 0xd9463a, trim: 0x7a3c2c, awning: [0xd9463a, 0xfff2dc] },
  { id: 'shop-bakery',  kind: 'shop', name: 'Mira\'s Bakery', keeper: 'Mira',  cx: 53.3, cz: 24.9, yaw: 0,       w: 5.2, d: 5.0, h: 2.9, wall: 0xf6e2c0, roofCol: 0xb5683c, trim: 0x6b4226, awning: [0xe8a04a, 0xfff2dc] },
  { id: 'shop-sweets',  kind: 'shop', name: 'Sugar Cloud',    keeper: 'Tess',  cx: 41.5, cz: 35.1, yaw: Math.PI, w: 5.2, d: 5.0, h: 2.9, wall: 0xffd6ea, roofCol: 0xe86aa6, trim: 0x8a3c66, awning: [0xff8fc8, 0xffffff] },
  { id: 'shop-flowers', kind: 'shop', name: 'Petal & Pot',    keeper: 'Faye',  cx: 47.5, cz: 35.1, yaw: Math.PI, w: 5.2, d: 5.0, h: 2.9, wall: 0xdff0d0, roofCol: 0x4f9a5a, trim: 0x2f5c3a, awning: [0x5fb46a, 0xfff2dc] },
  { id: 'shop-books',   kind: 'shop', name: 'Owl Books',      keeper: 'Odo',   cx: 53.5, cz: 35.1, yaw: Math.PI, w: 5.2, d: 5.0, h: 2.9, wall: 0xd8dcf0, roofCol: 0x4a5a9a, trim: 0x2c3460, awning: [0x4a5a9a, 0xe8ecff] },
  { id: 'condo-a', kind: 'condo', name: 'Sunrise Court',  cx: 64.4, cz: 14,    yaw: -Math.PI / 2, w: 12, d: 6, h: 2.7, wall: 0xf4e3c8, roofCol: 0xc8553d, trim: 0x7a4a2c, units: ['Nilo', 'Tess', 'Ada'] },
  { id: 'condo-b', kind: 'condo', name: 'Lagoon View',    cx: 64.4, cz: -1,    yaw: -Math.PI / 2, w: 12, d: 6, h: 2.7, wall: 0xd6e8ee, roofCol: 0x4f6f96, trim: 0x3c4a5c, units: ['Odo', 'Faye', 'Kip'] },
  { id: 'condo-c', kind: 'condo', name: 'Starlight Flats', cx: 59,  cz: -14.6, yaw: 0,            w: 12, d: 6, h: 2.7, wall: 0xe8dcf2, roofCol: 0x6a4f96, trim: 0x463460, units: ['Lark', 'Moss', 'Bea'] },
];
// building-local → world (out: [x, z])
export function toWorld(b, lx, lz, out = [0, 0]) { out[0] = b.cx + lx * b.c + lz * b.s; out[1] = b.cz - lx * b.s + lz * b.c; return out; }
export const SHOP_DOOR_X = 1.2;                       // shop doorway centre (local x); the display window is to its left
export const BUILDINGS = B_DEFS.map((d) => {
  const b = { ...d, c: Math.cos(d.yaw), s: Math.sin(d.yaw) };
  const P = (lx, lz) => toWorld(b, lx, lz);
  if (b.kind === 'shop') { [b.doorX, b.doorZ] = P(SHOP_DOOR_X, b.d / 2 + 0.75); b.mid = P(SHOP_DOOR_X, 0.4); b.spot = P(-0.55, -0.3); }
  else [b.doorX, b.doorZ] = P(0, b.d / 2 + 0.75);
  return b;
});
export const SHOPS = BUILDINGS.filter((b) => b.kind === 'shop');
export const CONDOS = BUILDINGS.filter((b) => b.kind === 'condo');
// Condo flats: three per building, each 4 m wide with its own front door. ux = the flat's centre (local x).
export const UNIT_W = 4, UNIT_DOOR = -0.9, UNIT_DOOR_HALF = 0.52;
export const UNITS = CONDOS.flatMap((b, ci) => b.units.map((name, k) => {
  const ux = (k - 1) * UNIT_W;
  return { name, condo: b, index: ci * 3 + k, k, ux, door: toWorld(b, ux + UNIT_DOOR, b.d / 2 + 0.75), inside: toWorld(b, ux + 0.25, 0.5) };
}));
for (const h of HOUSES) h.inside = toWorld(h, -0.25, 0.15);   // where a villager stands when at home

// ---- masks ------------------------------------------------------------------------------------
function segDist(x, z, ax, az, bx, bz) {
  const ux = bx - ax, uz = bz - az, l2 = ux * ux + uz * uz;
  let t = l2 > 0 ? ((x - ax) * ux + (z - az) * uz) / l2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
  const px = ax + ux * t - x, pz = az + uz * t - z;
  return Math.sqrt(px * px + pz * pz);
}
const inTownBox = (x, z, m = 0) => x > 28 - m && x < 104 + m && z > -28 - m && z < 50 + m;
// distance to the town's flat shelf (≤ 0 inside)
export function townDist(x, z) {
  if (!inTownBox(x, z, 8)) return 99;
  let d = 99;
  for (let i = 0; i < PADS.length; i++) { const p = PADS[i], k = segDist(x, z, p.a[0], p.a[1], p.b[0], p.b[1]) - p.r; if (k < d) d = k; }
  return d;
}
// 0..1: how much the terrain is flattened to V.y at (x, z)
export function flatFactor(x, z) {
  const dx = x - V.x, dz = z - V.z, d2 = dx * dx + dz * dz;
  let f = d2 >= V.rOut * V.rOut ? 0 : 1 - smooth(V.rIn, V.rOut, Math.sqrt(d2));
  if (f < 1 && inTownBox(x, z, 8)) { const t = 1 - smooth(0, 7, townDist(x, z)); if (t > f) f = t; }
  return f;
}
export const inPark = (x, z, m = 0) => { const dx = x - PARK.x, dz = z - PARK.z, r = PARK.r + m; return dx * dx + dz * dz < r * r; };

// Signed-ish distance to the nearest walkable path surface (≤ 0 on the path).
export function pathDist(x, z) {
  if (x < 4 || x > 104) return 99;
  let d = 99;
  if (x < V.x + V.rOut) {
    const d0 = Math.sqrt((x - V.x) ** 2 + (z - V.z) ** 2);
    d = d0 - V.squareR;
    d = Math.min(d, Math.abs(d0 - V.ringR) - V.ringHalfW);
    if (d0 > V.ringR - 2) {
      for (let i = 0; i < ROAD.length - 1; i++) d = Math.min(d, segDist(x, z, ROAD[i][0], ROAD[i][1], ROAD[i + 1][0], ROAD[i + 1][1]) - ROAD_HALF_W);
      if (d0 < V.rIn) for (let i = 0; i < HOUSES.length; i++) { const h = HOUSES[i]; d = Math.min(d, segDist(x, z, h.ringX, h.ringZ, h.doorX, h.doorZ) - 0.7); }
    }
  }
  if (inTownBox(x, z, 2)) {
    for (let i = 0; i < STREETS.length; i++) { const s = STREETS[i]; d = Math.min(d, segDist(x, z, s.a[0], s.a[1], s.b[0], s.b[1]) - s.hw); }
    d = Math.min(d, Math.sqrt((x - SQUARE.x) ** 2 + (z - SQUARE.z) ** 2) - SQUARE.r);
    d = Math.min(d, Math.sqrt((x - PARK.x) ** 2 + (z - PARK.z) ** 2) - (PARK.r - 0.4));
  }
  return d;
}
export const pathFactor = (x, z) => 1 - smooth(-0.1, 0.7, pathDist(x, z));

const _l = [0, 0];
// inside a house / shop / condo footprint grown by m?
export function inHouse(x, z, m = 0) {
  const dx = x - V.x, dz = z - V.z;
  if (dx * dx + dz * dz <= V.rIn * V.rIn + 40) {
    for (let i = 0; i < HOUSES.length; i++) {
      const h = HOUSES[i]; toLocal(h, x, z, _l);
      if (Math.abs(_l[0]) < h.w / 2 + m && Math.abs(_l[1]) < h.d / 2 + m) return true;
    }
  }
  if (inTownBox(x, z)) {
    for (let i = 0; i < BUILDINGS.length; i++) {
      const h = BUILDINGS[i]; toLocal(h, x, z, _l);
      if (Math.abs(_l[0]) < h.w / 2 + m && Math.abs(_l[1]) < h.d / 2 + m) return true;
    }
  }
  return false;
}
// Big scenery (trees, rocks, crystals, bushes) keeps out of the whole flat area and off the road.
export function keepOut(x, z, m = 0) {
  const dx = x - V.x, dz = z - V.z, r = V.rIn + 0.5 + m;
  if (dx * dx + dz * dz < r * r) return true;
  if (townDist(x, z) < 1.5 + m) return true;
  if ((x - MILL.x) ** 2 + (z - MILL.z) ** 2 < (8.5 + m) ** 2 || (x - LIGHT.x) ** 2 + (z - LIGHT.z) ** 2 < (8 + m) ** 2) return true;   // landmarks keep their clearings
  if (x > 66.5 - m && x < 73.5 + m && z > -4 - m && z < 12.5 + m) return true;                                                          // the allotment
  if (z < -5.5 + m && z > -12.5 - m && x > 60 && x < 78) return true;                                                                   // the windmill trail
  if (pathDist(x, z) < 1.2 + m) return true;
  if (x > 4 && x < 14 && z > -15 && z < 10) {
    for (let i = 0; i < TRAIL_LAGOON.length - 1; i++) if (segDist(x, z, TRAIL_LAGOON[i][0], TRAIL_LAGOON[i][1], TRAIL_LAGOON[i + 1][0], TRAIL_LAGOON[i + 1][1]) < 0.9 + m) return true;
  }
  return false;
}
// Small scenery (grass, flowers) only keeps off the paths and out of the buildings (and off the fairground).
export function keepOffPaths(x, z, m = 0.1) { return pathDist(x, z) < m || inHouse(x, z, 0.35); }
