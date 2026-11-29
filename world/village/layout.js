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

// ---- masks ------------------------------------------------------------------------------------
// 0..1: how much the terrain is flattened to V.y at (x, z)
export function flatFactor(x, z) {
  const dx = x - V.x, dz = z - V.z, d2 = dx * dx + dz * dz;
  if (d2 >= V.rOut * V.rOut) return 0;
  return 1 - smooth(V.rIn, V.rOut, Math.sqrt(d2));
}

function segDist(x, z, ax, az, bx, bz) {
  const ux = bx - ax, uz = bz - az, l2 = ux * ux + uz * uz;
  let t = l2 > 0 ? ((x - ax) * ux + (z - az) * uz) / l2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
  const px = ax + ux * t - x, pz = az + uz * t - z;
  return Math.sqrt(px * px + pz * pz);
}

// Signed-ish distance to the nearest walkable path surface (≤ 0 on the path).
export function pathDist(x, z) {
  if (x < 4 || x > V.x + V.rOut) return 99;
  const d0 = Math.sqrt((x - V.x) ** 2 + (z - V.z) ** 2);
  let d = d0 - V.squareR;
  d = Math.min(d, Math.abs(d0 - V.ringR) - V.ringHalfW);
  if (d0 > V.ringR - 2) {
    for (let i = 0; i < ROAD.length - 1; i++) d = Math.min(d, segDist(x, z, ROAD[i][0], ROAD[i][1], ROAD[i + 1][0], ROAD[i + 1][1]) - ROAD_HALF_W);
    if (d0 < V.rIn) for (let i = 0; i < HOUSES.length; i++) { const h = HOUSES[i]; d = Math.min(d, segDist(x, z, h.ringX, h.ringZ, h.doorX, h.doorZ) - 0.7); }
  }
  return d;
}
export const pathFactor = (x, z) => 1 - smooth(-0.1, 0.7, pathDist(x, z));

const _l = [0, 0];
// inside a house footprint grown by m?
export function inHouse(x, z, m = 0) {
  const dx = x - V.x, dz = z - V.z;
  if (dx * dx + dz * dz > V.rIn * V.rIn + 40) return false;
  for (let i = 0; i < HOUSES.length; i++) {
    const h = HOUSES[i]; toLocal(h, x, z, _l);
    if (Math.abs(_l[0]) < h.w / 2 + m && Math.abs(_l[1]) < h.d / 2 + m) return true;
  }
  return false;
}
// Big scenery (trees, rocks, crystals, bushes) keeps out of the whole flat area and off the road.
export function keepOut(x, z, m = 0) {
  const dx = x - V.x, dz = z - V.z, r = V.rIn + 0.5 + m;
  if (dx * dx + dz * dz < r * r) return true;
  if (pathDist(x, z) < 1.2 + m) return true;
  if (x > 4 && x < 14 && z > -15 && z < 10) {
    for (let i = 0; i < TRAIL_LAGOON.length - 1; i++) if (segDist(x, z, TRAIL_LAGOON[i][0], TRAIL_LAGOON[i][1], TRAIL_LAGOON[i + 1][0], TRAIL_LAGOON[i + 1][1]) < 0.9 + m) return true;
  }
  return false;
}
// Small scenery (grass, flowers) only keeps off the paths and out of the houses.
export function keepOffPaths(x, z, m = 0.1) { return pathDist(x, z) < m || inHouse(x, z, 0.35); }
