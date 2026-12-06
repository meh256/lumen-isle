// world/townlife/models.js — low-poly animal models for the town-life mesh. OWNER: townlife agent.
// Every model is a list of flat-shaded, vertex-coloured pieces carrying three extra attributes that the
// vertex shader in animals.js uses to pose them:
//   aid  (vec2) = animal slot, part id   (0 body · 1 head · 2 tail · 3/4 front legs · 5/6 hind legs · 7/8 wings)
//   apiv (vec3) = the part's pivot (neck, tail root, hip, wing root) in model space
//   aref (vec3) = shoulder height, shoulder z (the body pitches about this line), body half-length
// Model space: +Z is forward, the feet stand on y = 0.
import * as THREE from 'three';
import { paint, C, rng } from '../env/util.js';

const rand = rng(90210);
const HALF = Math.PI / 2;
const flat = (hex, vary = 0.05) => { const c = C(hex); return (cx, cy, cz, nx, ny, nz, o) => { o.copy(c).multiplyScalar(1 - vary + 2 * vary * rand()); }; };

function xf(g, x, y, z, o) {
  if (o) {
    if (o.sx || o.sy || o.sz) g.scale(o.sx ?? 1, o.sy ?? 1, o.sz ?? 1);
    if (o.rx) g.rotateX(o.rx); if (o.ry) g.rotateY(o.ry); if (o.rz) g.rotateZ(o.rz);
  }
  g.translate(x, y, z); return g;
}
const box = (w, h, d, x, y, z, o) => xf(new THREE.BoxGeometry(w, h, d, 1, o?.hs ?? 1, 1), x, y, z, o);
const ico = (r, x, y, z, o) => xf(new THREE.IcosahedronGeometry(r, 0), x, y, z, o);
const octa = (r, x, y, z, o) => xf(new THREE.OctahedronGeometry(r, 0), x, y, z, o);
const cyl = (rt, rb, h, seg, x, y, z, o) => xf(new THREE.CylinderGeometry(rt, rb, h, seg, o?.hs ?? 1, !!o?.open), x, y, z, o);
const cone = (r, h, seg, x, y, z, o) => xf(new THREE.ConeGeometry(r, h, seg, 1, !!o?.open), x, y, z, o);
// a triangle soup from points, each face wound to look away from `from`
function soup(faces, from) {
  const p = [];
  for (const [a, b, c] of faces) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const mx = (a[0] + b[0] + c[0]) / 3 - from[0], my = (a[1] + b[1] + c[1]) / 3 - from[1], mz = (a[2] + b[2] + c[2]) / 3 - from[2];
    if (nx * mx + ny * my + nz * mz < 0) p.push(...a, ...c, ...b); else p.push(...a, ...b, ...c);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); return g;
}
const tetra = (a, b, c, d) => soup([[a, b, c], [a, b, d], [a, c, d], [b, c, d]], [(a[0] + b[0] + c[0] + d[0]) / 4, (a[1] + b[1] + c[1] + d[1]) / 4, (a[2] + b[2] + c[2] + d[2]) / 4]);
const tri = (a, b, c, from) => soup([[a, b, c]], from);

class Model {
  constructor(slot, ref, scale = 1) { this.slot = slot; this.ref = ref; this.s = scale; this.geos = []; this.tris = 0; }
  add(g, color, part = 0, piv = null) {
    g = paint(g, typeof color === 'function' ? color : flat(color), 0, 0);
    g.deleteAttribute('glow'); g.deleteAttribute('tint');
    const s = this.s; if (s !== 1) g.scale(s, s, s);
    const n = g.attributes.position.count, aid = new Float32Array(n * 2), apiv = new Float32Array(n * 3), aref = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) {
      aid[k * 2] = this.slot; aid[k * 2 + 1] = part;
      if (piv) { apiv[k * 3] = piv[0] * s; apiv[k * 3 + 1] = piv[1] * s; apiv[k * 3 + 2] = piv[2] * s; }
      aref[k * 3] = this.ref[0] * s; aref[k * 3 + 1] = this.ref[1] * s; aref[k * 3 + 2] = this.ref[2] * s;
    }
    g.setAttribute('aid', new THREE.BufferAttribute(aid, 2)); g.setAttribute('apiv', new THREE.BufferAttribute(apiv, 3)); g.setAttribute('aref', new THREE.BufferAttribute(aref, 3));
    this.geos.push(g); this.tris += n / 3; return this;
  }
}

// ---------------------------------------------------------------- the cat (a ginger tabby with white socks)
export const CAT = { scale: 1.25, leg: 0.15, shoulderZ: 0.11, back: 0.26 };
export function buildCat(slot, pal = { fur: 0xee9a3c, dark: 0xb9601c, cream: 0xfff3e0 }) {
  const m = new Model(slot, [0.15, CAT.shoulderZ, 0.17], CAT.scale);
  const FUR = C(pal.fur), DARK = C(pal.dark), CREAM = C(pal.cream);
  const fur = (cx, cy, cz, nx, ny, nz, o) => {
    if (ny < -0.45 || nz > 0.8) o.copy(CREAM);
    else o.copy(ny > 0.05 && (Math.floor((cz + 1) / 0.052) & 1) ? DARK : FUR);
    o.multiplyScalar(0.95 + 0.1 * rand());
  };
  m.add(cyl(0.07, 0.08, 0.31, 7, 0, 0.2, 0, { hs: 3, sx: 0.92, rx: HALF }), fur);
  // head: skull, ears, muzzle, nose, eyes — all swing about the neck
  const neck = [0, 0.235, 0.13];
  m.add(ico(0.08, 0, 0.288, 0.2, { sx: 1.12, sy: 0.94 }), (cx, cy, cz, nx, ny, nz, o) => { o.copy(ny > 0.55 ? DARK : ny < -0.5 ? CREAM : FUR).multiplyScalar(0.96 + 0.08 * rand()); }, 1, neck);
  for (const s of [-1, 1]) {
    m.add(cone(0.034, 0.07, 3, s * 0.052, 0.37, 0.19, { open: true, rz: -s * 0.22 }), (cx, cy, cz, nx, ny, nz, o) => { o.copy(nz > 0.3 ? C(0xf2a8a0) : FUR); }, 1, neck);
    m.add(box(0.024, 0.03, 0.014, s * 0.036, 0.3, 0.262), 0x1c2a18, 1, neck);
  }
  m.add(box(0.056, 0.034, 0.032, 0, 0.262, 0.265), pal.cream, 1, neck);
  m.add(box(0.018, 0.013, 0.012, 0, 0.279, 0.283), 0xe88a92, 1, neck);
  // legs with white socks: part 3/4 front, 5/6 hind (3 + 6 and 4 + 5 swing together → a diagonal walk)
  const sock = (cx, cy, cz, nx, ny, nz, o) => { o.copy(cy < 0.062 ? CREAM : FUR).multiplyScalar(0.95 + 0.08 * rand()); };
  let part = 3;
  for (const z of [CAT.shoulderZ, -0.11]) for (const x of [0.046, -0.046]) { m.add(box(0.042, 0.15, 0.05, x, 0.075, z, { hs: 2 }), sock, part, [x, 0.15, z]); part++; }
  // tail: two segments lying back and curling up, cream tip
  const root = [0, 0.235, -0.15];
  m.add(cyl(0.018, 0.023, 0.15, 4, 0, 0.254, -0.222, { open: true, rx: -1.31 }), pal.fur, 2, root);
  m.add(cyl(0.015, 0.018, 0.12, 4, 0, 0.314, -0.335, { open: true, rx: -0.8 }), pal.dark, 2, root);
  m.add(cone(0.016, 0.05, 4, 0, 0.372, -0.394, { open: true, rx: -0.8 }), pal.cream, 2, root);
  return m;
}

// ---------------------------------------------------------------- the dog (a golden puppy with a red collar)
export const DOG = { scale: 1.0, leg: 0.27, shoulderZ: 0.16, back: 0.4 };
export function buildDog(slot) {
  const m = new Model(slot, [0.27, DOG.shoulderZ, 0.25], DOG.scale);
  const FUR = C(0xdba24e), CREAM = C(0xf8e6c0), EAR = 0x9a6630;
  m.add(cyl(0.118, 0.122, 0.44, 6, 0, 0.385, 0, { hs: 2, sx: 0.95, rx: HALF }), (cx, cy, cz, nx, ny, nz, o) => { o.copy(ny < -0.45 || nz > 0.8 ? CREAM : FUR).multiplyScalar(0.95 + 0.1 * rand()); });
  m.add(box(0.13, 0.17, 0.13, 0, 0.5, 0.215, { rx: 0.5 }), 0xdba24e);
  m.add(cyl(0.098, 0.104, 0.045, 6, 0, 0.5, 0.222, { open: true, rx: HALF - 1.0 }), 0xd9463a);
  m.add(octa(0.024, 0, 0.42, 0.31), 0xffcf4a);
  const neck = [0, 0.52, 0.22];
  m.add(ico(0.118, 0, 0.6, 0.3, { sy: 0.95 }), (cx, cy, cz, nx, ny, nz, o) => { o.copy(FUR).multiplyScalar(0.97 + 0.08 * rand()); }, 1, neck);
  m.add(box(0.092, 0.076, 0.12, 0, 0.565, 0.415), 0xf8e6c0, 1, neck);
  m.add(box(0.042, 0.032, 0.03, 0, 0.593, 0.48), 0x241c1c, 1, neck);
  m.add(box(0.036, 0.012, 0.07, 0, 0.525, 0.465, { rx: 0.45 }), 0xf07a8a, 1, neck);
  for (const s of [-1, 1]) {
    m.add(box(0.036, 0.15, 0.09, s * 0.122, 0.59, 0.285, { rz: s * 0.22 }), EAR, 1, neck);
    m.add(box(0.028, 0.034, 0.016, s * 0.052, 0.637, 0.397), 0x1e1a1a, 1, neck);
  }
  let part = 3;
  for (const z of [DOG.shoulderZ, -0.16]) for (const x of [0.07, -0.07]) { m.add(box(0.066, 0.275, 0.074, x, 0.1375, z), (cx, cy, cz, nx, ny, nz, o) => { o.copy(FUR).multiplyScalar(0.92 + 0.1 * rand()); }, part, [x, 0.27, z]); part++; }
  const root = [0, 0.45, -0.21];
  m.add(cyl(0.02, 0.034, 0.2, 4, 0, 0.52, -0.28, { open: true, rx: -0.78 }), 0xdba24e, 2, root);
  m.add(cone(0.021, 0.07, 4, 0, 0.616, -0.375, { open: true, rx: -0.78 }), 0xf8e6c0, 2, root);
  return m;
}

// ---------------------------------------------------------------- a hen (or a chick: scale 0.5, no comb)
export const HEN = { leg: 0.12 };
export function buildHen(slot, col, scale = 1, comb = true) {
  const m = new Model(slot, [HEN.leg, 0, 0.11], scale);
  const BODY = C(col), DARK = C(col).multiplyScalar(0.72);
  m.add(ico(0.105, 0, 0.205, 0, { sx: 0.86, sy: 0.9, sz: 1.16 }), (cx, cy, cz, nx, ny, nz, o) => { o.copy(cz < -0.04 ? DARK : BODY).multiplyScalar(0.94 + 0.12 * rand()); });
  const neck = [0, 0.27, 0.06];
  m.add(octa(0.054, 0, 0.318, 0.092, { sy: 1.35 }), col, 1, neck);
  m.add(cone(0.02, 0.05, 3, 0, 0.338, 0.155, { open: true, rx: HALF }), 0xf0a030, 1, neck);
  if (comb) m.add(cone(0.026, 0.055, 3, 0, 0.405, 0.088, { open: true, sx: 0.45 }), 0xd9362e, 1, neck);
  for (const s of [-1, 1]) m.add(tri([s * 0.034, 0.366, 0.108], [s * 0.037, 0.348, 0.12], [s * 0.039, 0.348, 0.096], [0, 0.335, 0.095]), 0x1a1616, 1, neck);
  m.add(tetra([-0.045, 0.25, -0.08], [0.045, 0.25, -0.08], [0, 0.19, -0.115], [0, 0.37, -0.2]), DARK.getHex(), 2, [0, 0.24, -0.09]);
  for (const s of [-1, 1]) {
    m.add(tetra([s * 0.078, 0.255, 0.06], [s * 0.078, 0.15, 0.01], [s * 0.066, 0.215, -0.11], [s * 0.106, 0.205, -0.01]), DARK.getHex(), s > 0 ? 7 : 8, [s * 0.075, 0.245, 0.03]);
    m.add(cyl(0.009, 0.011, HEN.leg, 3, s * 0.04, HEN.leg / 2, 0, { open: true }), 0xf0a030, s > 0 ? 3 : 4, [s * 0.04, HEN.leg, 0]);
  }
  return m;
}

// ---------------------------------------------------------------- a pigeon
export const PIGEON = { scale: 1.2, leg: 0.06 };
export function buildPigeon(slot, tint = 0x8f9aa8) {
  const m = new Model(slot, [PIGEON.leg, 0, 0.09], PIGEON.scale);
  const GREY = C(tint), SHEEN = [C(0x4f9a84), C(0x8a6ab0)], PALE = C(tint).lerp(C(0xffffff), 0.35);
  m.add(ico(0.07, 0, 0.118, 0, { sx: 0.86, sy: 0.86, sz: 1.36 }), (cx, cy, cz, nx, ny, nz, o) => { o.copy(cz > 0.03 && cy > 0.11 ? SHEEN[(rand() * 2) | 0] : ny < -0.4 ? PALE : GREY).multiplyScalar(0.94 + 0.12 * rand()); });
  const neck = [0, 0.16, 0.055];
  m.add(octa(0.039, 0, 0.186, 0.07, { sy: 1.35 }), C(tint).multiplyScalar(0.78).getHex(), 1, neck);
  m.add(cone(0.012, 0.036, 3, 0, 0.2, 0.118, { open: true, rx: HALF }), 0x3a3a44, 1, neck);
  for (const s of [-1, 1]) m.add(tri([s * 0.027, 0.219, 0.08], [s * 0.029, 0.206, 0.09], [s * 0.03, 0.206, 0.071], [0, 0.2, 0.07]), 0xf08a2a, 1, neck);
  m.add(tetra([-0.036, 0.125, -0.075], [0.036, 0.125, -0.075], [0, 0.1, -0.075], [0, 0.108, -0.205]), 0x4a5262, 2, [0, 0.115, -0.08]);
  for (const s of [-1, 1]) {
    m.add(tetra([s * 0.04, 0.15, 0.062], [s * 0.04, 0.15, -0.03], [s * 0.17, 0.15, -0.012], [s * 0.075, 0.172, 0.015]), (cx, cy, cz, nx, ny, nz, o) => { o.copy(ny > 0.3 ? GREY : PALE).multiplyScalar(ny > 0.3 ? 0.82 : 1); }, s > 0 ? 7 : 8, [s * 0.04, 0.15, 0.015]);
    m.add(cyl(0.006, 0.007, PIGEON.leg, 3, s * 0.025, PIGEON.leg / 2, 0, { open: true }), 0xd8605a, s > 0 ? 3 : 4, [s * 0.025, PIGEON.leg, 0]);
  }
  return m;
}

// ---------------------------------------------------------------- static props that ride along in the same draw call
// Each entry: { kind: 'coop' | 'bowl' | 'post', x, y, z, yaw }. They are baked in world space (slot transform = identity).
export function buildProps(slot, list) {
  const m = new Model(slot, [0, 0, 1], 1);
  const WOOD = 0xb5835a, WOOD2 = 0x6b4a2e;
  for (const p of list) {
    const P = [];
    if (p.kind === 'coop') {
      P.push([box(0.8, 0.5, 0.66, 0, 0.4, 0), WOOD], [box(0.07, 0.16, 0.6, 0.33, 0.08, 0), WOOD2], [box(0.07, 0.16, 0.6, -0.33, 0.08, 0), WOOD2]);
      for (const s of [-1, 1]) P.push([box(0.56, 0.04, 0.86, s * 0.22, 0.765, 0, { rz: -s * 0.52 }), 0xc8553d]);
      for (const s of [-1, 1]) P.push([tri([-0.4, 0.65, s * 0.33], [0.4, 0.65, s * 0.33], [0, 0.88, s * 0.33], [0, 0.6, 0]), WOOD]);
      P.push([box(0.26, 0.32, 0.03, 0, 0.33, 0.325), 0x2a1c14], [box(0.24, 0.025, 0.5, 0, 0.085, 0.54, { rx: 0.34 }), 0xd8b07a], [octa(0.13, 0, 0.19, 0.3, { sy: 0.3 }), 0xf0d27a], [cyl(0.1, 0.08, 0.05, 6, 0.55, 0.025, 0.5), 0x8f9aa0]);
    } else if (p.kind === 'bowl') {
      P.push([cyl(0.1, 0.125, 0.07, 7, 0, 0.035, 0), 0x3f8fd9], [cyl(0.085, 0.085, 0.012, 7, 0, 0.074, 0, { open: false }), 0x8a5a34]);
    } else if (p.kind === 'post') {
      P.push([box(0.07, 0.96, 0.07, 0, 0.48, 0), WOOD2], [box(0.74, 0.4, 0.05, 0, 1.16, 0), WOOD], [box(0.8, 0.05, 0.09, 0, 1.385, 0), WOOD2], [octa(0.05, 0, 1.46, 0), 0xffcf4a]);
    }
    for (const [g, col] of P) { g.rotateY(p.yaw || 0); g.translate(p.x, p.y, p.z); m.add(g, col); }
  }
  return m;
}
