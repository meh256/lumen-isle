// world/env/terrain.js — analytic height function + island mesh (top + craggy underside).
import * as THREE from 'three';
import { makeNoise, smooth, lerp, clamp, TriBuilder, rng, C } from './util.js';
import { V as VILLAGE, flatFactor as villageFlat, pathFactor as villagePath } from '../village/layout.js';   // village agent: flattened village green + its paths

export const WATER = -0.35;
export const LAGOON = { x: 0, z: -25, r: 12 };
export const PLAZA_R = 8.5;
export const PIER = { x: 0, halfW: 0.95, zStart: -11.4, zRamp: -12.8, zEnd: -22, y: 0.24 };
export const BOUNDS_R = 58;

const nA = makeNoise(101), nB = makeNoise(202), nC = makeNoise(303), nD = makeNoise(404), nE = makeNoise(505);

// East lobe: the island bulges out toward the east-south-east to make room for the town and Lumen Park.
export const LOBE = { th: 20 * Math.PI / 180, half: 62 * Math.PI / 180, amp: 50 };
export function edgeRadius(th) {
  let R = 66 + 3 * Math.sin(3 * th + 1.3) + 2 * Math.sin(5 * th + 0.4) + 1.2 * Math.sin(9 * th + 2.1) + 0.8 * Math.sin(14 * th);
  let d = th - LOBE.th; if (d > Math.PI) d -= 2 * Math.PI; else if (d < -Math.PI) d += 2 * Math.PI;
  if (d > -LOBE.half && d < LOBE.half) { const c = Math.cos((Math.PI / 2) * d / LOBE.half); R += LOBE.amp * c * c; }
  return R;
}
// Walkable radius in the direction of (x, z): the rim minus a safety margin.
export function boundsRadiusAt(x, z) { return edgeRadius(Math.atan2(z, x)) - 8; }
export function lagoonRadius(phi) {
  return LAGOON.r + 1.3 * Math.sin(3 * phi + 0.5) + 0.7 * Math.sin(5 * phi + 2.0);
}

// Brook: runs from the lagoon's north shore to the island edge and pours off as a waterfall.
export const STREAM_Z0 = -38;
export const streamX = (z) => 2.5 * Math.sin((z - STREAM_Z0) * 0.2);
export const streamY = (z) => WATER - 0.03 - Math.max(0, STREAM_Z0 - z) * 0.03;   // water surface height
export function streamPath() {
  const pts = [];
  for (let z = STREAM_Z0 + 1.5; z > -80; z -= 1) {
    const x = streamX(z), R = edgeRadius(Math.atan2(z, x));
    pts.push({ x, y: streamY(z), z });
    if (Math.hypot(x, z) > R - 0.2) break;
  }
  return pts;
}

const _s = { h: 0, L: 0, d: 0, rl: 0, r: 0, R: 0, e: 0, c: 0 };
// Ground sample (no pier). Fills and returns `out` (shared scratch by default — copy what you need).
export function sample(x, z, out = _s) {
  const r = Math.hypot(x, z), R = edgeRadius(Math.atan2(z, x));
  let h = 1.9 + 2.4 * nA.noise(x * 0.017, z * 0.017) + 1.0 * nB.noise(x * 0.045 + 7, z * 0.045) + 0.3 * nC.noise(x * 0.13, z * 0.13);
  h += 8.0 * Math.exp(-((x + 36) ** 2 + (z - 22) ** 2) / (2 * 13 * 13));
  h += 6.0 * Math.exp(-((x - 40) ** 2 + (z + 26) ** 2) / (2 * 11 * 11));
  h += 4.5 * Math.exp(-((x + 40) ** 2 + (z + 32) ** 2) / (2 * 10 * 10));
  if (h < 0.6) h = 0.6 * Math.exp(h / 0.6 - 1);
  h *= smooth(PLAZA_R, 23, r);
  const dx = x - LAGOON.x, dz = z - LAGOON.z, d = Math.hypot(dx, dz), rl = lagoonRadius(Math.atan2(dz, dx));
  const L = 1 - smooth(rl + 1.5, rl + 8.5, d);
  if (L > 0) {
    const prof = d < rl ? WATER - 2.5 * (1 - (d / rl) ** 2) : WATER + Math.min((d - rl) * 0.14, -WATER);
    h = lerp(h, prof, L);
  }
  const e = smooth(R - 7, R - 1, r);
  if (e > 0) h += e * (0.7 + 1.9 * Math.max(0, nD.noise(x * 0.09, z * 0.09)));
  const vf = villageFlat(x, z);                       // village green (east of the plaza): flat at VILLAGE.y, blended edges
  if (vf > 0) h = lerp(h, VILLAGE.y, vf);
  let c = 0;
  if (z < -35.5) {
    const dxs = Math.abs(x - streamX(z));
    if (dxs < 4.2) { c = (1 - smooth(1.5, 4.0, dxs)) * smooth(-35.5, -38.5, z); h = lerp(h, streamY(z) - 0.3, c); }
  }
  if (r > R) h -= (r - R) * 3;
  out.c = c;
  out.h = h; out.L = L; out.d = d; out.rl = rl; out.r = r; out.R = R; out.e = e;
  return out;
}
export function onPier(x, z) { return Math.abs(x - PIER.x) < PIER.halfW && z < PIER.zStart && z > PIER.zEnd; }
export function pierDeck(z) { return PIER.y * smooth(PIER.zStart, PIER.zRamp, z); }
export function groundHeight(x, z) { return sample(x, z).h; }
export function getHeight(x, z) {
  const h = sample(x, z).h;
  return onPier(x, z) ? Math.max(h, pierDeck(z)) : h;
}
export function isWater(x, z) {
  const s = sample(x, z);
  return (s.c > 0.6 || (s.h < WATER - 0.03 && s.d < s.rl + 0.5)) && !onPier(x, z);
}
export function slopeAt(x, z) { // returns ny of the surface normal (1 = flat)
  const e = 0.6, hx = groundHeight(x + e, z) - groundHeight(x - e, z), hz = groundHeight(x, z + e) - groundHeight(x, z - e);
  return (2 * e) / Math.hypot(hx, 2 * e, hz);
}
export function normalAt(x, z, out) {
  const e = 0.6, hx = groundHeight(x + e, z) - groundHeight(x - e, z), hz = groundHeight(x, z + e) - groundHeight(x, z - e);
  return out.set(-hx, 2 * e, -hz).normalize();
}

// --- colours -------------------------------------------------------------------------------
const G1 = C(0x4f9a3a), G2 = C(0x86c24a), G3 = C(0xb6cf62), G4 = C(0x3f8f52);
const ROCK = C(0x8d857a), ROCK2 = C(0x6f6a66), DIRT = C(0x8a6a48);
const SAND = C(0xf0deaa), SANDWET = C(0xcdb98a), SEABED = C(0x6fb7a6), PAVE = C(0xa89b80);
const _g = new THREE.Color();
export function grassColor(x, z, h, out) {
  const a = 0.5 + 0.5 * nE.noise(x * 0.035, z * 0.035), b = 0.5 + 0.5 * nC.noise(x * 0.11 + 3, z * 0.11);
  out.copy(G1).lerp(G2, a).lerp(G4, 0.35 * b * (1 - a)).lerp(G3, smooth(3.5, 9.5, h) * 0.75);
  return out;
}
function terrainColor(x, z, h, ny, rand, out) {
  const s = sample(x, z);
  grassColor(x, z, h, out);
  // rock on slopes and on the rim
  const rock = Math.max(smooth(0.86, 0.68, ny), smooth(0.55, 0.95, s.e) * 0.9);
  if (rock > 0) { _g.copy(ROCK).lerp(ROCK2, rand).lerp(DIRT, 0.25 * (1 - rand)); out.lerp(_g, rock); }
  // beach + sea bed
  if (s.L > 0.05) {
    const sandF = smooth(0.25, 0.8, s.L) * smooth(0.12, -0.12, h);
    if (sandF > 0) {
      _g.copy(SAND).lerp(SANDWET, smooth(WATER + 0.2, WATER - 0.1, h)).lerp(SEABED, smooth(0.3, 2.2, WATER - h));
      out.lerp(_g, sandF);
    }
  }
  if (s.c > 0.05) { _g.copy(SANDWET).lerp(SEABED, 0.45).lerp(ROCK2, 0.3 * rand); out.lerp(_g, smooth(0.05, 0.6, s.c)); }
  // plaza + path to the pier
  const pf = Math.max(1 - smooth(PLAZA_R - 1.2, PLAZA_R + 0.6, s.r),
    (1 - smooth(1.1, 2.0, Math.abs(x))) * (z < 0 && z > -13.2 ? 1 : 0) * smooth(-13.2, -12, z));
  if (pf > 0) { _g.copy(PAVE).lerp(DIRT, 0.25 * rand); out.lerp(_g, pf * 0.85); }
  const vp = villagePath(x, z);                       // village square, ring road and the road to the plaza
  if (vp > 0) { _g.copy(PAVE).lerp(DIRT, 0.35 + 0.3 * rand); out.lerp(_g, vp * 0.8); }
  out.multiplyScalar(0.92 + 0.16 * rand);
  return out;
}

// --- underside ------------------------------------------------------------------------------
const U_SEG = 120, U_RINGS = 12;
// k = ring index (0 = hidden cap under the turf, 1 = rock curb at the rim, then downwards).
function underPoint(th, k, out) {
  const R = edgeRadius(th), cx = Math.cos(th), cz = Math.sin(th);
  const rimH = Math.max(groundHeight(cx * R, cz * R), groundHeight(cx * (R - 1.2), cz * (R - 1.2)));
  if (k === 0) return out.set(cx * (R - 1.8), rimH - 2.2, cz * (R - 1.8));
  if (k === 1) return out.set(cx * (R + 0.6), rimH + 0.3, cz * (R + 0.6));
  const t = (k - 1) / (U_RINGS - 1);
  let rad = (R + 0.6) * Math.pow(1 - t, 0.9);
  rad += 2.2 * nB.noise(th * 5.0, t * 3.0) * (1 - t) * smooth(0, 0.12, t);
  const px = cx * rad, pz = cz * rad;
  const D = 40 + 6 * nA.noise(cx * 0.8, cz * 0.8);
  let y = rimH + 0.3 - D * Math.pow(t, 0.6);
  const sp = Math.max(0, nD.noise(px * 0.065 + 9, pz * 0.065));
  y -= sp * sp * 22 * Math.sin(Math.PI * clamp(t * 1.05, 0, 1)) + 1.5 * nC.noise(px * 0.2, pz * 0.2) * t;
  return out.set(px, y, pz);
}
// A point on the underside surface for hanging props. t in 0..1 (0 = rim, 1 = bottom centre).
export function undersidePoint(th, t, out) { return underPoint(th, 1 + t * (U_RINGS - 1), out); }

const S1 = C(0x8b7d6b), S2 = C(0x74685b), S3 = C(0x9c8a70), SDEEP = C(0x3b3554), STOP = C(0x7a5c3e);
export function buildIsland() {
  const tb = new TriBuilder(), rand = rng(7), col = new THREE.Color();
  // ---- top surface: square grid, vertices outside the coast are snapped onto it
  // (the grid is wider toward +X to cover the east lobe)
  const N = 144, HALF = 74, cell = (2 * HALF) / N, XMAX = 122, NX = Math.ceil((XMAX + HALF) / cell), W = NX + 1, WZ = N + 1;
  const vx = new Float32Array(W * WZ), vy = new Float32Array(W * WZ), vz = new Float32Array(W * WZ), out = new Uint8Array(W * WZ);
  for (let j = 0; j < WZ; j++) for (let i = 0; i < W; i++) {
    let x = -HALF + i * cell, z = -HALF + j * cell;
    const r = Math.hypot(x, z), R = edgeRadius(Math.atan2(z, x)), k = j * W + i;
    if (r > R) { x *= R / r; z *= R / r; out[k] = 1; }
    vx[k] = x; vz[k] = z; vy[k] = groundHeight(x, z);
  }
  const face = (a, b, c) => {
    if (out[a] && out[b] && out[c]) return;
    const mx = (vx[a] + vx[b] + vx[c]) / 3, mz = (vz[a] + vz[b] + vz[c]) / 3, my = (vy[a] + vy[b] + vy[c]) / 3;
    const ux = vx[b] - vx[a], uy = vy[b] - vy[a], uz = vz[b] - vz[a], wx = vx[c] - vx[a], wy = vy[c] - vy[a], wz = vz[c] - vz[a];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    const l = Math.hypot(nx, ny, nz); if (l < 1e-9) return;
    terrainColor(mx, mz, my, Math.abs(ny) / l, rand(), col);
    tb.tri(vx[a], vy[a], vz[a], vx[b], vy[b], vz[b], vx[c], vy[c], vz[c], col.r, col.g, col.b, mx, my - 1e5, mz);
  };
  for (let j = 0; j < N; j++) for (let i = 0; i < NX; i++) {
    const a = j * W + i, b = a + 1, c = a + W, d = c + 1;
    if ((i + j) & 1) { face(a, c, b); face(b, c, d); } else { face(a, c, d); face(a, d, b); }
  }
  const topTris = tb.triangles;
  // ---- underside
  const p = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const ucol = (y, t, o) => {
    const band = Math.floor(y / 2.6 + 2 * nC.noise(o.x * 0.05, o.z * 0.05));
    col.copy(((band % 3) + 3) % 3 === 0 ? S1 : ((band % 3) + 3) % 3 === 1 ? S2 : S3);
    col.lerp(STOP, smooth(0.1, 0.0, t) * 0.7).lerp(SDEEP, smooth(0.15, 1.0, t) * 0.75).multiplyScalar(0.88 + 0.24 * rand());
  };
  for (let k = 0; k < U_RINGS; k++) for (let i = 0; i < U_SEG; i++) {
    const t0 = (i / U_SEG) * Math.PI * 2, t1 = ((i + 1) / U_SEG) * Math.PI * 2;
    underPoint(t0, k, p[0]); underPoint(t1, k, p[1]); underPoint(t0, k + 1, p[2]); underPoint(t1, k + 1, p[3]);
    const my = (p[0].y + p[3].y) / 2, t = Math.max(0, (k - 0.5) / (U_RINGS - 1));
    // reference point: island axis, a bit above -> normals face outward/down (curb faces up)
    const rx = k === 0 ? p[0].x : 0, ry = k === 0 ? -1e5 : my + 14, rz = k === 0 ? p[0].z : 0;
    ucol(my, t, p[0]); tb.tri(p[0].x, p[0].y, p[0].z, p[1].x, p[1].y, p[1].z, p[2].x, p[2].y, p[2].z, col.r, col.g, col.b, rx, ry, rz);
    ucol(my, t, p[3]); tb.tri(p[1].x, p[1].y, p[1].z, p[3].x, p[3].y, p[3].z, p[2].x, p[2].y, p[2].z, col.r, col.g, col.b, rx, ry, rz);
  }
  const geo = tb.build();
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.name = 'env-island'; mesh.matrixAutoUpdate = false; mesh.frustumCulled = false;
  return { mesh, topTris, tris: tb.triangles };
}
