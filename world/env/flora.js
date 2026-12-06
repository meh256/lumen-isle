// world/env/flora.js — instanced vegetation, rocks, crystals + merged static props (stones, paving, pier).
import * as THREE from 'three';
import { makeNoise, smooth, rng, C, paint, merge, patch, Placer } from './util.js';
import {
  WATER, LAGOON, PIER, PLAZA_R, sample, groundHeight, slopeAt, normalAt, edgeRadius, lagoonRadius,
  pierDeck, grassColor, undersidePoint,
} from './terrain.js';
import { ISLETS, isletEdge, isletHeight, isletUnder } from './far.js';
import { keepOut as villageKeepOut, keepOffPaths as villagePaths } from '../village/layout.js';   // village agent: keep scenery out of the village

const rand = rng(4242);
const nG = makeNoise(606);
const R = (a, b) => a + (b - a) * rand();
const pick = (arr) => arr[(rand() * arr.length) | 0];

// ---------------------------------------------------------------- geometry helpers
function jitter(g, amt) {
  const p = g.attributes.position, seen = new Map();
  for (let i = 0; i < p.count; i++) {
    const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    if (!seen.has(k)) seen.set(k, 1 + (rand() * 2 - 1) * amt);
    const s = seen.get(k); p.setXYZ(i, p.getX(i) * s, p.getY(i) * s, p.getZ(i) * s);
  }
  return g;
}
const leafFn = (cx, cy, cz, nx, ny, nz, o) => { const v = 0.66 + 0.34 * (ny * 0.5 + 0.5) + (rand() - 0.5) * 0.12; o.setRGB(v, v, v); };
const BARK = C(0x6b4a32), BARK2 = C(0x4a3626);
const barkFn = (cx, cy, cz, nx, ny, nz, o) => { o.copy(BARK).lerp(BARK2, rand()); };
function blob(r, detail, sx, sy, sz, x, y, z, glow = 0) {
  const g = jitter(new THREE.IcosahedronGeometry(r, detail), 0.16); g.scale(sx, sy, sz); g.rotateY(rand() * 6); g.translate(x, y, z);
  return paint(g, leafFn, glow, 1);
}
function limb(r0, r1, x0, y0, z0, x1, y1, z1, sides = 5) {
  const a = new THREE.Vector3(x0, y0, z0), b = new THREE.Vector3(x1, y1, z1), len = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r1, r0, len, sides, 1, true);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return paint(g, barkFn, 0, 0);
}

function roundTreeGeo() {
  return merge([
    limb(0.3, 0.17, 0, -0.3, 0, 0, 2.4, 0, 6),
    blob(1.55, 1, 1, 0.88, 1, 0, 3.4, 0),
    blob(1.0, 0, 1, 0.9, 1, 1.0, 2.7, 0.35),
    blob(0.95, 0, 1, 0.9, 1, -0.8, 2.95, -0.6),
  ]);
}
function pineGeo() {
  const cone = (r, h, y) => { const g = new THREE.ConeGeometry(r, h, 7, 1, true); g.rotateY(rand() * 6); g.translate(0, y, 0); return paint(g, (cx, cy, cz, nx, ny, nz, o) => { const v = 0.7 + 0.2 * rand() + (cy - y) / h * 0.25; o.setRGB(v, v, v); }, 0, 1); };
  return merge([limb(0.22, 0.12, 0, -0.3, 0, 0, 1.4, 0, 5), cone(1.45, 2.0, 2.0), cone(1.1, 1.8, 3.15), cone(0.72, 1.6, 4.25)]);
}
function blossomGeo() {
  const G = 0.6;
  return merge([
    limb(0.34, 0.22, 0, -0.3, 0, 0.25, 1.3, 0.1, 6),
    limb(0.22, 0.13, 0.25, 1.3, 0.1, -0.35, 2.5, -0.1, 5),
    limb(0.14, 0.07, 0.2, 1.25, 0.1, 1.25, 2.45, 0.45, 4),
    limb(0.11, 0.06, -0.1, 1.9, 0, -1.3, 2.75, 0.7, 4),
    blob(1.35, 1, 1.15, 0.6, 1.15, -0.4, 3.0, -0.2, G),
    blob(1.0, 0, 1.1, 0.62, 1.1, 1.4, 2.75, 0.5, G),
    blob(0.95, 0, 1.1, 0.62, 1.1, -1.45, 3.0, 0.8, G),
    blob(0.8, 0, 1.1, 0.6, 1.1, 0.3, 3.45, -1.0, G),
  ]);
}
function bushGeo() {
  return merge([blob(0.6, 0, 1, 0.75, 1, 0, 0.32, 0), blob(0.45, 0, 1, 0.75, 1, 0.5, 0.25, 0.15), blob(0.42, 0, 1, 0.75, 1, -0.4, 0.22, -0.3)]);
}
function rockGeo() {
  const g = jitter(new THREE.DodecahedronGeometry(1, 0), 0.22); g.scale(1, 0.72, 0.9);
  return paint(g, (cx, cy, cz, nx, ny, nz, o) => { const v = 0.6 + 0.4 * (ny * 0.5 + 0.5) + (rand() - 0.5) * 0.14; o.setRGB(v, v, v); });
}
function crystalGeo() {
  const parts = [];
  const shard = (r, h, tiltX, tiltZ, x, z) => {
    const body = new THREE.CylinderGeometry(r * 0.82, r * 0.6, h, 6, 1, true); body.translate(0, h / 2, 0);
    const tip = new THREE.ConeGeometry(r * 0.82, h * 0.34, 6, 1, true); tip.translate(0, h + h * 0.17, 0);
    for (const g of [body, tip]) { g.rotateY(rand() * 6); g.rotateX(tiltX); g.rotateZ(tiltZ); g.translate(x, -0.12, z); }
    const fn = (cx, cy, cz, nx, ny, nz, o) => { const v = 0.5 + 0.5 * smooth(0, h * 1.2, cy) + (rand() - 0.5) * 0.25; o.setRGB(v, v, v); };
    parts.push(paint(body, fn, 1), paint(tip, fn, 1));
  };
  shard(0.24, 1.55, 0.05, -0.04, 0, 0);
  shard(0.17, 1.0, 0.42, 0.1, 0.1, 0.32);
  shard(0.15, 0.85, -0.35, -0.3, 0.28, -0.22);
  shard(0.13, 0.7, 0.1, 0.5, -0.32, 0.05);
  shard(0.1, 0.5, -0.5, 0.25, -0.15, -0.3);
  return merge(parts);
}
function rootGeo() {
  const g = new THREE.CylinderGeometry(0.15, 0.025, 1, 4, 4, true); g.translate(0, -0.5, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setX(i, p.getX(i) + 0.09 * Math.sin(y * 7.0) * -y); p.setZ(i, p.getZ(i) + 0.07 * Math.sin(y * 5.0 + 1) * -y); }
  return paint(g, (cx, cy, cz, nx, ny, nz, o) => { o.copy(BARK2).lerp(C(0x4f6b3a), rand() * 0.5).multiplyScalar(0.8 + 0.4 * rand()); });
}
function tuftGeo() {
  const pos = [], col = [], nor = [], N = 7;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * 6.283 + rand(), r = i === 0 ? 0 : R(0.05, 0.22), h = R(0.28, 0.6), w = 0.04;
    const bx = Math.cos(a) * r, bz = Math.sin(a) * r, px = -Math.sin(a + 0.8) * w, pz = Math.cos(a + 0.8) * w, lean = h * R(0.15, 0.45);
    pos.push(bx - px, 0, bz - pz, bx + px, 0, bz + pz, bx + Math.cos(a) * lean, h, bz + Math.sin(a) * lean);
    col.push(0.62, 0.66, 0.5, 0.62, 0.66, 0.5, 1.3, 1.28, 0.85);
    nor.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}
function flowerGeo() {
  const stem = new THREE.ConeGeometry(0.014, 0.3, 3, 1, true); stem.translate(0, 0.15, 0);
  const head = new THREE.OctahedronGeometry(0.07, 0); head.scale(1, 0.62, 1); head.translate(0, 0.33, 0);
  return merge([paint(stem, C(0x4c8a3a), 0, 0), paint(head, (cx, cy, cz, nx, ny, nz, o) => { const v = 0.8 + 0.25 * ny; o.setRGB(v, v, v); }, 1, 1)]);
}
function discGeo(inner, seg = 14) {
  const g = new THREE.CircleGeometry(1, seg); g.rotateX(-Math.PI / 2);
  const p = g.attributes.position, c = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) { c[i * 4] = c[i * 4 + 1] = c[i * 4 + 2] = 1; c[i * 4 + 3] = i === 0 ? inner : 0; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 4)); g.deleteAttribute('uv'); g.deleteAttribute('normal');
  return g;
}

// ---------------------------------------------------------------- static props (one merged mesh)
const STONE = C(0x9c968c), STONE2 = C(0x7f7a74), MOSS = C(0x6f9a4a), RUNE = C(0x45e0ff), WOOD = C(0xa57c52), WOOD2 = C(0x7c5a3c), PAVE = C(0xa59c88), PAVE2 = C(0x8a8172);
const stoneFn = (cx, cy, cz, nx, ny, nz, o) => { o.copy(STONE).lerp(STONE2, rand()).lerp(MOSS, ny > 0.5 ? 0.55 : 0.08 * rand()).multiplyScalar(0.8 + 0.25 * (ny * 0.5 + 0.5)); };
const woodFn = (cx, cy, cz, nx, ny, nz, o) => { o.copy(WOOD).lerp(WOOD2, rand() * 0.8); };
export const STONE_RING = [];
function buildStatics(shadows) {
  const S = [];
  // standing stones
  for (let i = 0; i < 8; i++) {
    const a = THREE.MathUtils.degToRad(22.5 + 45 * i), gate = i === 3 || i === 4;
    const x = Math.sin(a) * 8.7, z = Math.cos(a) * 8.7, w = gate ? 1.25 : R(0.95, 1.3), H = gate ? 4.3 : R(2.7, 3.7);
    const g = jitter(new THREE.CylinderGeometry(0.44 * w, 0.62 * w, H, 5, 2), 0.07);
    g.scale(1, 1, 0.72); g.rotateY(a + R(-0.25, 0.25)); if (!gate) { g.rotateX(R(-0.06, 0.06)); g.rotateZ(R(-0.06, 0.06)); }
    g.translate(x, H / 2 - 0.25, z); S.push(paint(g, stoneFn, 0, 0));
    for (let k = 0; k < 3; k++) {       // glowing runes on the inner face
      const b = new THREE.BoxGeometry(k === 1 ? 0.3 : 0.12, k === 1 ? 0.1 : 0.3, 0.1);
      b.rotateZ(k * 0.9); b.rotateY(a); const rr = 8.7 - 0.36 * w * (1 - 0.08 * k);
      b.translate(Math.sin(a) * rr, 1.15 + k * 0.42, Math.cos(a) * rr); S.push(paint(b, RUNE, 1, 0));
    }
    STONE_RING.push({ x, z, height: H });
    shadows.add(x, 0.05, z, 0, 1.5 * w, 1, 1.5 * w);
  }
  { // lintel across the northern gate (frames the lagoon)
    const g = jitter(new THREE.BoxGeometry(8.2, 0.7, 1.0, 3, 1, 1), 0.03); g.rotateZ(0.012); g.translate(0, 4.3, -8.04);
    S.push(paint(g, stoneFn, 0, 0));
  }
  // paving: concentric rings + centre dais + path to the pier
  const paver = (x, z, s, y = 0) => {
    const g = new THREE.CylinderGeometry(0.5 * s, 0.56 * s, 0.1, 6, 1); g.scale(R(0.85, 1.2), 1, R(0.8, 1.1)); g.rotateY(rand() * 6); g.translate(x, y + 0.0 + R(0, 0.012), z);
    S.push(paint(g, (cx, cy, cz, nx, ny, nz, o) => { o.copy(PAVE).lerp(PAVE2, rand()).multiplyScalar(ny > 0.5 ? 1 : 0.7); }, 0, 0));
  };
  for (const rr of [2.75, 3.95, 5.15, 6.35, 7.5]) {
    const n = Math.round((2 * Math.PI * rr) / 1.3), off = rand() * 6;
    for (let i = 0; i < n; i++) { if (rand() < 0.1) continue; const a = off + (i / n) * 6.283; paver(Math.cos(a) * (rr + R(-0.1, 0.1)), Math.sin(a) * (rr + R(-0.1, 0.1)), R(0.9, 1.15)); }
  }
  for (let z = -8.9; z > PIER.zStart - 0.2; z -= 0.95) { paver(-0.55 + R(-0.1, 0.1), z, 1.0); paver(0.6 + R(-0.1, 0.1), z - 0.45, 1.0); }
  { // centre dais with a rune ring
    const g = new THREE.CylinderGeometry(1.75, 1.9, 0.12, 14, 1); g.translate(0, 0.0, 0);
    S.push(paint(g, (cx, cy, cz, nx, ny, nz, o) => { o.copy(PAVE).lerp(STONE, 0.5).multiplyScalar(ny > 0.5 ? 0.95 + 0.1 * rand() : 0.7); }, 0, 0));
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * 6.283, b = new THREE.BoxGeometry(0.34, 0.03, 0.08); b.rotateY(-a + (i % 2 ? 0 : Math.PI / 2));
      b.translate(Math.cos(a) * 1.3, 0.06, Math.sin(a) * 1.3); S.push(paint(b, RUNE, 1, 0));
    }
  }
  // pier
  for (let z = PIER.zStart; z > PIER.zEnd + 0.1; z -= 0.31) {
    const g = new THREE.BoxGeometry(R(1.9, 2.08), 0.06, 0.26); g.rotateY(R(-0.03, 0.03)); g.translate(PIER.x + R(-0.04, 0.04), pierDeck(z), z - 0.14);
    S.push(paint(g, woodFn, 0, 0));
  }
  for (const sx of [-0.72, 0.72]) {
    const len = PIER.zRamp - PIER.zEnd, g = new THREE.BoxGeometry(0.1, 0.14, len); g.translate(PIER.x + sx, PIER.y - 0.1, (PIER.zRamp + PIER.zEnd) / 2);
    S.push(paint(g, WOOD2, 0, 0));
  }
  const lanterns = [];
  const postZ = [-14.6, -17.1, -19.6, -21.85];
  postZ.forEach((z, i) => {
    for (const sx of [-0.98, 0.98]) {
      const last = i === postZ.length - 1, top = PIER.y + (last ? 1.15 : 0.16), bot = groundHeight(PIER.x + sx, z) - 0.4;
      const g = new THREE.CylinderGeometry(0.075, 0.095, top - bot, 6, 1); g.translate(PIER.x + sx, (top + bot) / 2, z);
      S.push(paint(g, woodFn, 0, 0));
      if (last) {
        const l = new THREE.BoxGeometry(0.17, 0.2, 0.17); l.rotateY(0.6); l.translate(PIER.x + sx, top + 0.12, z); S.push(paint(l, C(0xffb45a), 1, 0));
        const cap = new THREE.ConeGeometry(0.17, 0.12, 4); cap.rotateY(0.6); cap.translate(PIER.x + sx, top + 0.28, z); S.push(paint(cap, WOOD2, 0, 0));
        lanterns.push(new THREE.Vector3(PIER.x + sx, top + 0.12, z));
      }
    }
  });
  return { geo: merge(S), lanterns };
}

// ---------------------------------------------------------------- build everything
export function buildFlora() {
  const group = new THREE.Group(); group.name = 'env-flora';
  const glow = { tree: { value: 0 }, crystal: { value: 0.5 }, flower: { value: 0 }, statics: { value: 0.2 } };
  const leafMat = patch(new THREE.MeshLambertMaterial({ vertexColors: true }), { tint: true });
  const blossomMat = patch(new THREE.MeshLambertMaterial({ vertexColors: true }), { tint: true, glow: glow.tree });
  const rockMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const crystalMat = patch(new THREE.MeshLambertMaterial({ vertexColors: true }), { glow: glow.crystal });
  const flowerMat = patch(new THREE.MeshLambertMaterial({ vertexColors: true }), { tint: true, glow: glow.flower, wind: 0.45 });
  const grassMat = patch(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), { wind: 0.26, keepNormal: true });
  const staticMat = patch(new THREE.MeshLambertMaterial({ vertexColors: true }), { glow: glow.statics });
  const shadowMat = new THREE.MeshBasicMaterial({ color: 0x0c1a18, vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const poolMat = new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });

  const P = { round: new Placer(), pine: new Placer(), blossom: new Placer(), bush: new Placer(), rock: new Placer(), crystal: new Placer(),
    root: new Placer(), grass: [new Placer(), new Placer(), new Placer(), new Placer()], flower: new Placer(), shadow: new Placer(), pool: new Placer() };
  const col = new THREE.Color(), nrm = new THREE.Vector3(), q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3();
  const GREENS = [0x4f9e3c, 0x69b244, 0x3f9150, 0x88ba3c, 0x5aa84a].map(C), AUTUMN = [0xe6a43a, 0xdc7a30, 0xf0c04a].map(C);
  const PINES = [0x2f7c58, 0x3a8c5c, 0x2a6c62, 0x418f4e].map(C), BLOSSOMS = [0xff94cc, 0xffb4de, 0xc79cff, 0xffe9f2, 0xff9fb0].map(C);
  const ROCKS = [0x9a948a, 0x847e78, 0xa89c88, 0x74726f].map(C), CRYS = [0x5ff0ff, 0xff6ad5, 0xffc44a, 0x9a7bff, 0x7dffb0].map(C);
  const FLOWERS = [0xffffff, 0xffe066, 0xff8fc8, 0x8fd0ff, 0xc09bff, 0xff7a5c].map(C);

  const statics = buildStatics(P.shadow);
  const sMesh = new THREE.Mesh(statics.geo, staticMat); sMesh.name = 'env-statics'; sMesh.matrixAutoUpdate = false; group.add(sMesh);

  const onPath = (x, z) => Math.abs(x) < 2.3 && z < 0 && z > -15;
  const shadowAt = (x, z, r) => { normalAt(x, z, nrm); q.setFromUnitVectors(UP, nrm); v.set(x, groundHeight(x, z) + 0.06, z); P.shadow.addQ(v, q, r, 1, r); };
  const spots = [];   // {x,z,r} occupied by big things
  const free = (x, z, r) => { for (const s of spots) if ((s.x - x) ** 2 + (s.z - z) ** 2 < (s.r + r) ** 2) return false; return true; };
  const rndPt = (maxR = 66) => { const a = rand() * 6.283, r = Math.sqrt(rand()) * maxR; return [Math.cos(a) * r, Math.sin(a) * r]; };
  const tint = (palette, varAmt = 0.12) => col.copy(pick(palette)).multiplyScalar(1 - varAmt + 2 * varAmt * rand());

  // ---- crystals (placed first so trees keep clear)
  const crystals = [];
  const addCrystal = (x, z, s, c) => {
    const y = groundHeight(x, z); col.copy(c);
    P.crystal.add(x, y, z, rand() * 6.28, s, s * R(0.9, 1.25), s, col, R(-0.08, 0.08), R(-0.08, 0.08));
    normalAt(x, z, nrm); q.setFromUnitVectors(UP, nrm); v.set(x, y + 0.07, z); P.pool.addQ(v, q, 3.4 * s, 1, 3.4 * s, col);
    spots.push({ x, z, r: 1.6 * s }); crystals.push({ position: new THREE.Vector3(x, y + s * 0.9, z), color: c.clone(), scale: s });
  };
  [[-11.2, -3.5, 1.25, 0], [11.6, -2.2, 1.1, 1], [-9.5, 9.5, 0.9, 3], [10.2, 9.8, 0.95, 2], [-15.5, -19.5, 1.3, 4], [14.8, -31.5, 1.2, 0], [-9, -40.5, 1.0, 1], [4.5, -41.5, 0.8, 3]]
    .forEach(([x, z, s, ci]) => addCrystal(x, z, s, CRYS[ci]));
  for (let i = 0, n = 0; i < 600 && n < 16; i++) {
    const [x, z] = rndPt(62), s = sample(x, z);
    if (s.r < 16 || s.r > s.R - 3 || s.L > 0.1 || s.c > 0 || !free(x, z, 9) || onPath(x, z) || villageKeepOut(x, z, 2.5)) continue;
    addCrystal(x, z, R(0.8, 1.9), pick(CRYS)); n++;
  }
  // hanging crystals + roots under the main island
  for (let i = 0; i < 16; i++) { undersidePoint(rand() * 6.283, R(0.12, 0.75), v); col.copy(pick(CRYS)); const s = R(2.2, 4.5); P.crystal.add(v.x, v.y + 0.6, v.z, rand() * 6, s, s * 1.3, s, col, Math.PI + R(-0.25, 0.25), R(-0.25, 0.25)); }
  for (let i = 0; i < 46; i++) { undersidePoint(rand() * 6.283, R(0.0, 0.3), v); const s = R(1.2, 2.6); P.root.add(v.x, v.y + 0.3, v.z, rand() * 6, s, R(4, 11), s); }

  // ---- trees
  const addTree = (kind, x, z, s) => {
    const y = groundHeight(x, z) - 0.05;
    if (kind === 'round') { tint(rand() < 0.13 ? AUTUMN : GREENS); P.round.add(x, y, z, rand() * 6.28, s, s * R(0.9, 1.2), s, col); shadowAt(x, z, 2.3 * s); }
    else if (kind === 'pine') { tint(PINES); P.pine.add(x, y, z, rand() * 6.28, s, s * R(1.0, 1.35), s, col); shadowAt(x, z, 1.8 * s); }
    else { tint(BLOSSOMS, 0.06); P.blossom.add(x, y, z, rand() * 6.28, s, s * R(0.9, 1.1), s, col); shadowAt(x, z, 2.7 * s); }
    spots.push({ x, z, r: 1.3 * s });
  };
  // hand-placed blossom trees framing the plaza and the lagoon
  [[-12.5, 4.5, 1.25], [12.8, 5.5, 1.15], [-10.5, -11.5, 1.1], [11.5, -10.5, 1.2], [-17.5, -29, 1.3], [17, -22, 1.15], [-6, -43.5, 1.2], [9.5, -42, 1.05], [-3, 14.5, 1.3]]
    .forEach(([x, z, s]) => { if (free(x, z, 1.5)) addTree('blossom', x, z, s); });
  for (let i = 0, n = 0; i < 4000 && n < 235; i++) {
    const [x, z] = rndPt(64), s = sample(x, z), h = s.h;
    if (s.r < 13.5 || s.r > s.R - 4.5 || s.L > 0.02 || s.c > 0 || onPath(x, z) || villageKeepOut(x, z, 1.2)) continue;
    const grove = nG.noise(x * 0.03, z * 0.03);
    if (grove < -0.25 && rand() < 0.85) continue;
    if (slopeAt(x, z) < 0.86) continue;
    const sc = R(0.8, 1.45);
    if (!free(x, z, 1.6 * sc)) continue;
    const pineP = smooth(2.5, 6, h) * 0.75 + (nG.noise(x * 0.02 + 30, z * 0.02) > 0.2 ? 0.45 : 0.05);
    const k = rand() < 0.07 ? 'blossom' : rand() < pineP ? 'pine' : 'round';
    addTree(k, x, z, k === 'blossom' ? sc * 0.9 : sc); n++;
  }
  // ---- bushes + rocks
  for (let i = 0, n = 0; i < 3000 && n < 190; i++) {
    const [x, z] = rndPt(64), s = sample(x, z);
    if (s.r < 10.8 || s.r > s.R - 2.5 || s.L > 0.3 || s.c > 0.2 || onPath(x, z) || !free(x, z, 0.5) || villageKeepOut(x, z, 0.6)) continue;
    const sc = R(0.7, 1.7); tint(GREENS, 0.15);
    P.bush.add(x, s.h - 0.05, z, rand() * 6.28, sc, sc * R(0.8, 1.2), sc, col); n++;
    if (sc > 1.2) shadowAt(x, z, 1.0 * sc);
  }
  for (let i = 0, n = 0; i < 4000 && n < 170; i++) {
    const [x, z] = rndPt(67), s = sample(x, z);
    if (s.r < 10.8 || s.r > s.R - 0.5 || onPath(x, z) || s.c > 0.55 || (s.c === 0 && s.h < WATER - 0.5) || !free(x, z, 0.4) || villageKeepOut(x, z, 0.8)) continue;
    const rim = s.e > 0.3, shore = s.L > 0.5 || s.c > 0;
    if (!rim && !shore && rand() < 0.6) continue;
    const sc = rim ? R(0.5, 2.4) : shore ? R(0.25, 0.9) : R(0.3, 1.5); tint(ROCKS, 0.1);
    P.rock.add(x, s.h - 0.12 * sc, z, rand() * 6.28, sc * R(0.8, 1.3), sc * R(0.6, 1.25), sc, col, R(-0.3, 0.3), R(-0.3, 0.3)); n++;
    if (sc > 1.5) spots.push({ x, z, r: sc });
  }
  // floating boulders drifting around the island rim
  for (let i = 0; i < 34; i++) {
    const a = rand() * 6.283, rr = edgeRadius(a) + R(5, 34), sc = R(0.6, 3.2); tint(ROCKS, 0.1);
    P.rock.add(Math.cos(a) * rr, R(-16, 12), Math.sin(a) * rr, rand() * 6.28, sc * R(0.8, 1.3), sc * R(0.9, 1.6), sc, col, R(-0.6, 0.6), R(-0.6, 0.6));
  }
  // ---- grass tufts
  for (let i = 0, n = 0; i < 60000 && n < 8200; i++) {
    const [x, z] = rndPt(65), s = sample(x, z);
    if (s.r < PLAZA_R + 0.5 || s.r > s.R - 2 || s.e > 0.65 || s.c > 0.25 || onPath(x, z) || villagePaths(x, z, 0.15)) continue;
    if (s.L > 0.05 && s.h < 0.14) continue;       // beach
    const h = s.h, dens = 0.3 + 0.7 * smooth(-0.35, 0.35, nG.noise(x * 0.07 + 11, z * 0.07)) + 0.5 * smooth(30, 10, s.r);
    if (rand() > dens) continue;
    grassColor(x, z, h, col).multiplyScalar(R(0.95, 1.25));
    const sc = R(0.8, 1.6); P.grass[(x < 0 ? 0 : 1) + (z < 0 ? 0 : 2)].add(x, h - 0.02, z, rand() * 6.28, sc, sc * R(0.8, 1.3), sc, col); n++;
  }
  // ---- flowers in clumps
  for (let c = 0, n = 0; c < 400 && n < 1200; c++) {
    const [cx, cz] = rndPt(60), s0 = sample(cx, cz);
    if (s0.r < PLAZA_R + 1.5 || s0.r > s0.R - 5 || s0.L > 0.2) continue;
    const base = pick(FLOWERS), m = 8 + (rand() * 16 | 0), spread = R(1.2, 3.2);
    for (let k = 0; k < m; k++) {
      const a = rand() * 6.283, rr = Math.sqrt(rand()) * spread, x = cx + Math.cos(a) * rr, z = cz + Math.sin(a) * rr, s = sample(x, z);
      if (s.r < PLAZA_R + 0.6 || s.L > 0.25 || s.c > 0.2 || onPath(x, z) || villagePaths(x, z, 0.25)) continue;
      col.copy(base).multiplyScalar(R(0.85, 1.1)); const sc = R(0.75, 1.5);
      P.flower.add(x, s.h - 0.01, z, rand() * 6.28, sc, sc * R(0.8, 1.5), sc, col, R(-0.15, 0.15), R(-0.15, 0.15)); n++;
    }
  }
  // lantern light pools on the pier
  for (const l of statics.lanterns) { col.set(0xffa040); P.pool.add(l.x * 0.8, PIER.y + 0.05, l.z + 0.3, 0, 1.5, 1, 1.5, col); }
  col.set(0x58d8ff); P.pool.add(0, 0.09, 0, 0, 3.2, 1, 3.2, col);

  // ---- islets: trees, bushes, rocks, hanging roots + crystals
  for (const I of ISLETS) {
    const nT = Math.round(I.r / 2.6);
    for (let i = 0, n = 0; i < 80 && n < nT; i++) {
      const a = rand() * 6.283, f = Math.sqrt(rand()) * 0.78, e = isletEdge(I, a) * f, x = I.x + Math.cos(a) * e, z = I.z + Math.sin(a) * e;
      const da = Math.abs(((a - I.fallAng + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      if (I.fall && (f < 0.3 || da < 0.35)) continue;
      const y = isletHeight(I, x, z) - 0.1, sc = R(0.9, 1.5), k = rand();
      if (k < 0.2) { tint(BLOSSOMS, 0.06); P.blossom.add(x, y, z, rand() * 6, sc, sc, sc, col); }
      else if (k < 0.6) { tint(PINES); P.pine.add(x, y, z, rand() * 6, sc, sc * 1.2, sc, col); }
      else { tint(rand() < 0.2 ? AUTUMN : GREENS); P.round.add(x, y, z, rand() * 6, sc, sc, sc, col); }
      n++;
    }
    for (let i = 0; i < 4; i++) {
      const a = rand() * 6.283, e = isletEdge(I, a) * R(0.3, 0.9), x = I.x + Math.cos(a) * e, z = I.z + Math.sin(a) * e, sc = R(0.6, 1.8);
      tint(ROCKS, 0.1); P.rock.add(x, isletHeight(I, x, z) - 0.1 * sc, z, rand() * 6, sc, sc * 0.9, sc, col);
    }
    for (let i = 0; i < 7; i++) { isletUnder(I, rand() * 6.283, R(0.0, 0.2), v); const s = R(1.0, 2.0); P.root.add(v.x, v.y + 0.2, v.z, rand() * 6, s, R(3, 8) * (I.r / 14), s); }
    for (let i = 0; i < 2; i++) { isletUnder(I, rand() * 6.283, R(0.25, 0.7), v); col.copy(pick(CRYS)); const s = R(1.4, 2.6) * (I.r / 14); P.crystal.add(v.x, v.y + 0.4, v.z, rand() * 6, s, s * 1.3, s, col, Math.PI + R(-0.3, 0.3), R(-0.3, 0.3)); }
    if (rand() < 0.75) { const a = rand() * 6.283, e = isletEdge(I, a) * 0.5, x = I.x + Math.cos(a) * e, z = I.z + Math.sin(a) * e, s = R(1.5, 2.6); col.copy(pick(CRYS)); P.crystal.add(x, isletHeight(I, x, z), z, rand() * 6, s, s * 1.2, s, col); }
  }

  // ---- the east lobe (town + park): its own passes, after everything else, so the old island keeps its exact layout
  {
    const lobePt = () => [R(52, 120), R(-34, 76)];
    const inLobe = (s) => s.r > 60 && s.r < s.R - 3;
    for (let i = 0, n = 0; i < 3000 && n < 85; i++) {
      const [x, z] = lobePt(), s = sample(x, z);
      if (!inLobe(s) || s.r > s.R - 4.5 || villageKeepOut(x, z, 1.4) || slopeAt(x, z) < 0.86) continue;
      const sc = R(0.8, 1.45); if (!free(x, z, 1.7 * sc)) continue;
      const k = rand() < 0.22 ? 'blossom' : rand() < 0.3 ? 'pine' : 'round';
      addTree(k, x, z, k === 'blossom' ? sc * 0.9 : sc); n++;
    }
    for (let i = 0, n = 0; i < 2500 && n < 70; i++) {
      const [x, z] = lobePt(), s = sample(x, z);
      if (!inLobe(s) || !free(x, z, 0.5) || villageKeepOut(x, z, 0.6)) continue;
      const sc = R(0.7, 1.7); tint(GREENS, 0.15);
      P.bush.add(x, s.h - 0.05, z, rand() * 6.28, sc, sc * R(0.8, 1.2), sc, col); n++;
    }
    for (let i = 0, n = 0; i < 3000 && n < 60; i++) {
      const [x, z] = lobePt(), s = sample(x, z);
      if (s.r < 62 || s.r > s.R - 0.5 || !free(x, z, 0.4) || villageKeepOut(x, z, 0.8)) continue;
      const rim = s.e > 0.3; if (!rim && rand() < 0.7) continue;
      const sc = rim ? R(0.5, 2.4) : R(0.3, 1.3); tint(ROCKS, 0.1);
      P.rock.add(x, s.h - 0.12 * sc, z, rand() * 6.28, sc * R(0.8, 1.3), sc * R(0.6, 1.25), sc, col, R(-0.3, 0.3), R(-0.3, 0.3)); n++;
    }
    for (let i = 0, n = 0; i < 300 && n < 5; i++) {
      const [x, z] = lobePt(), s = sample(x, z);
      if (!inLobe(s) || s.r > s.R - 6 || !free(x, z, 8) || villageKeepOut(x, z, 3)) continue;
      addCrystal(x, z, R(0.8, 1.6), pick(CRYS)); n++;
    }
    for (let i = 0, n = 0; i < 40000 && n < 3600; i++) {
      const [x, z] = lobePt(), s = sample(x, z);
      if (s.r < 58 || s.r > s.R - 2 || s.e > 0.65 || villagePaths(x, z, 0.15)) continue;
      grassColor(x, z, s.h, col).multiplyScalar(R(0.95, 1.25));
      const sc = R(0.8, 1.6); P.grass[1 + (z < 0 ? 0 : 2)].add(x, s.h - 0.02, z, rand() * 6.28, sc, sc * R(0.8, 1.3), sc, col); n++;
    }
    for (let c = 0, n = 0; c < 300 && n < 520; c++) {
      const [cx, cz] = lobePt(), s0 = sample(cx, cz);
      if (s0.r < 58 || s0.r > s0.R - 5) continue;
      const base = pick(FLOWERS), m = 8 + (rand() * 16 | 0), spread = R(1.2, 3.2);
      for (let k = 0; k < m; k++) {
        const a = rand() * 6.283, rr = Math.sqrt(rand()) * spread, x = cx + Math.cos(a) * rr, z = cz + Math.sin(a) * rr, s = sample(x, z);
        if (s.r > s.R - 2 || villagePaths(x, z, 0.25)) continue;
        col.copy(base).multiplyScalar(R(0.85, 1.1)); const sc = R(0.75, 1.5);
        P.flower.add(x, s.h - 0.01, z, rand() * 6.28, sc, sc * R(0.8, 1.5), sc, col, R(-0.15, 0.15), R(-0.15, 0.15)); n++;
      }
    }
  }

  const add = (pl, geo, mat, name) => { const m = pl.build(geo, mat, name); group.add(m); return m; };
  const meshes = {
    round: add(P.round, roundTreeGeo(), leafMat, 'env-trees-round'),
    pine: add(P.pine, pineGeo(), leafMat, 'env-trees-pine'),
    blossom: add(P.blossom, blossomGeo(), blossomMat, 'env-trees-blossom'),
    bush: add(P.bush, bushGeo(), leafMat, 'env-bushes'),
    rock: add(P.rock, rockGeo(), rockMat, 'env-rocks'),
    crystal: add(P.crystal, crystalGeo(), crystalMat, 'env-crystals'),
    root: add(P.root, rootGeo(), rockMat, 'env-roots'),
    flower: add(P.flower, flowerGeo(), flowerMat, 'env-flowers'),
    shadow: add(P.shadow, discGeo(0.6), shadowMat, 'env-blobshadows'),
    pool: add(P.pool, discGeo(0.55), poolMat, 'env-glowpools'),
  };
  { const tg = tuftGeo(); P.grass.forEach((pl, i) => add(pl, tg, grassMat, 'env-grass-' + i)); }   // 4 quadrants so most of it frustum-culls
  meshes.shadow.renderOrder = 1; meshes.pool.renderOrder = 4;
  for (const k of ['round', 'pine', 'blossom', 'rock', 'crystal', 'root']) meshes[k].frustumCulled = false; // span the whole sky anyway

  function update(night, dayLight) {
    glow.crystal.value = 0.4 + 0.75 * night;
    glow.tree.value = 0.04 + 0.6 * night;
    glow.flower.value = 0.55 * night;
    glow.statics.value = 0.3 + 0.8 * night;
    shadowMat.opacity = 0.2 + 0.8 * smooth(0.3, 1.0, dayLight);
    poolMat.opacity = 0.5 * night; meshes.pool.visible = night > 0.02;
  }
  const counts = {}; for (const k in P) counts[k] = Array.isArray(P[k]) ? P[k].reduce((a, b) => a + b.count, 0) : P[k].count;
  return { group, update, crystals, lanterns: statics.lanterns, counts };
}
