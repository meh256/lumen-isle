// world/env/far.js — distant floating islets + sea of clouds. OWNER: environment agent.
import * as THREE from 'three';
import { makeNoise, smooth, TriBuilder, rng, C, Placer, paint } from './util.js';

const nz = makeNoise(909);

export const ISLETS = [
  { x: -58, y: 13, z: -108, r: 17, bump: 3.0, fall: true, seed: 1.0 },
  { x: 92, y: 30, z: -74, r: 12, bump: 2.5, fall: false, seed: 2.3 },
  { x: 156, y: -10, z: 92, r: 21, bump: 4.0, fall: true, seed: 3.1 },   // moved out of the way of the east lobe
  { x: -122, y: 22, z: 26, r: 14, bump: 2.5, fall: true, seed: 4.7 },
  { x: 34, y: 48, z: 150, r: 11, bump: 2.0, fall: false, seed: 5.2 },
  { x: 26, y: 62, z: -196, r: 24, bump: 5.0, fall: true, seed: 6.6 },
  { x: -150, y: -14, z: -96, r: 9, bump: 1.6, fall: false, seed: 7.9 },
  { x: 150, y: 40, z: -150, r: 13, bump: 2.5, fall: false, seed: 8.4 },
];
for (const I of ISLETS) I.fallAng = Math.atan2(-I.z, -I.x) + Math.sin(I.seed * 5) * 0.35; // roughly toward the main island

export function isletEdge(I, th) { return I.r * (1 + 0.13 * Math.sin(3 * th + I.seed) + 0.07 * Math.sin(5 * th + 2 * I.seed)); }
export function isletHeight(I, x, z) {
  const dx = x - I.x, dz = z - I.z, f = Math.min(1, Math.hypot(dx, dz) / isletEdge(I, Math.atan2(dz, dx)));
  return I.y + I.bump * (1 - f * f) + 0.5 * nz.noise(x * 0.15, z * 0.15) * (1 - f);
}
export function fallOrigin(I) {
  const e = isletEdge(I, I.fallAng) * 0.97;
  return { x: I.x + Math.cos(I.fallAng) * e, y: I.y + 0.15, z: I.z + Math.sin(I.fallAng) * e, ang: I.fallAng, width: Math.max(2.2, I.r * 0.2) };
}
// underside surface point: t 0 (rim) .. 1 (tip)
export function isletUnder(I, th, t, out) {
  const e = isletEdge(I, th), rad = e * Math.pow(1 - t, 0.8) * (1 + 0.18 * nz.noise(th * 3 + I.seed, t * 3) * smooth(0, 0.2, t));
  const x = I.x + Math.cos(th) * rad, z = I.z + Math.sin(th) * rad;
  const sp = Math.max(0, nz.noise(x * 0.12 + 5, z * 0.12));
  const y = (t === 0 ? isletHeight(I, x, z) : I.y - 0.3 - I.r * 1.45 * Math.pow(t, 0.65) - sp * I.r * 0.5 * Math.sin(Math.PI * t));
  return out.set(x, y, z);
}

const GA = C(0x5aa544), GB = C(0x93c856), RK1 = C(0x8b7d6b), RK2 = C(0x716557), DEEP = C(0x3b3554), WAT = C(0x7fd6ea), DIRT = C(0x7a5c3e);
export function buildIslets() {
  const tb = new TriBuilder(), rand = rng(31), col = new THREE.Color();
  const F = [0, 0.3, 0.55, 0.8, 1.0], T = [0, 0.14, 0.34, 0.58, 0.82, 1.0], SEG = 18;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), d = new THREE.Vector3();
  for (const I of ISLETS) {
    const top = (th, f, out) => {
      const e = isletEdge(I, th) * f, x = I.x + Math.cos(th) * e, z = I.z + Math.sin(th) * e;
      return out.set(x, isletHeight(I, x, z), z);
    };
    for (let k = 0; k < F.length - 1; k++) for (let i = 0; i < SEG; i++) {
      const t0 = (i / SEG) * Math.PI * 2, t1 = ((i + 1) / SEG) * Math.PI * 2, tm = (t0 + t1) / 2;
      top(t0, F[k], a); top(t1, F[k], b); top(t0, F[k + 1], c); top(t1, F[k + 1], d);
      const fm = (F[k] + F[k + 1]) / 2;
      let da = Math.abs(((tm - I.fallAng + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      const water = I.fall && (fm < 0.2 || da < 0.2);
      for (let s = 0; s < 2; s++) {
        if (water) col.copy(WAT).multiplyScalar(0.9 + 0.2 * rand());
        else col.copy(GA).lerp(GB, rand()).lerp(RK1, smooth(0.75, 0.95, fm) * 0.8).multiplyScalar(0.9 + 0.2 * rand());
        if (s === 0) tb.tri(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, col.r, col.g, col.b, a.x, -1e5, a.z);
        else tb.tri(b.x, b.y, b.z, d.x, d.y, d.z, c.x, c.y, c.z, col.r, col.g, col.b, a.x, -1e5, a.z);
      }
    }
    for (let k = 0; k < T.length - 1; k++) for (let i = 0; i < SEG; i++) {
      const t0 = (i / SEG) * Math.PI * 2, t1 = ((i + 1) / SEG) * Math.PI * 2;
      isletUnder(I, t0, T[k], a); isletUnder(I, t1, T[k], b); isletUnder(I, t0, T[k + 1], c); isletUnder(I, t1, T[k + 1], d);
      const tm = (T[k] + T[k + 1]) / 2, ry = (a.y + c.y) / 2 + I.r * 0.5;
      for (let s = 0; s < 2; s++) {
        col.copy(rand() < 0.5 ? RK1 : RK2).lerp(DIRT, smooth(0.15, 0, tm) * 0.6).lerp(DEEP, smooth(0.1, 1, tm) * 0.7).multiplyScalar(0.86 + 0.28 * rand());
        if (s === 0) tb.tri(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, col.r, col.g, col.b, I.x, ry, I.z);
        else tb.tri(b.x, b.y, b.z, d.x, d.y, d.z, c.x, c.y, c.z, col.r, col.g, col.b, I.x, ry, I.z);
      }
    }
  }
  const mesh = new THREE.Mesh(tb.build(), new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.name = 'env-islets'; mesh.matrixAutoUpdate = false; mesh.frustumCulled = false;
  return mesh;
}

// Sea of clouds: a faceted, softly bumpy floor far below + instanced low-poly puffs (floor banks and sky clouds).
export function buildClouds() {
  const rand = rng(77), group = new THREE.Group(); group.name = 'env-clouds';
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  // floor
  const tb = new TriBuilder(), radii = [0, 70, 140, 230, 340, 480, 680, 950, 1300, 1750], SEG = 44;
  const P = (k, i, o) => {
    const ii = i % SEG, j1 = Math.sin(ii * 12.9898 + k * 78.233) * 43758.5453, j2 = Math.sin(ii * 39.346 + k * 11.135) * 24634.6345;
    const th = ((ii + (j1 - Math.floor(j1) - 0.5) * 0.7) / SEG) * Math.PI * 2 + (k % 2) * (Math.PI / SEG);
    const r = k === 0 ? 0 : radii[k] * (1 + (j2 - Math.floor(j2) - 0.5) * 0.22);
    const x = Math.cos(th) * r + (k === 0 ? 0 : 0), z = Math.sin(th) * r;
    return o.set(x, -84 + 7 * nz.noise(x * 0.006, z * 0.006) + 3 * nz.noise(x * 0.02 + 40, z * 0.02) - r * 0.012, z);
  };
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), d = new THREE.Vector3();
  for (let k = 0; k < radii.length - 1; k++) for (let i = 0; i < SEG; i++) {
    P(k, i, a); P(k, i + 1, b); P(k + 1, i, c); P(k + 1, i + 1, d);
    let v = 0.86 + 0.14 * rand(); tb.tri(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, v, v, v, a.x, -1e5, a.z);
    v = 0.86 + 0.14 * rand(); tb.tri(b.x, b.y, b.z, d.x, d.y, d.z, c.x, c.y, c.z, v, v, v, a.x, -1e5, a.z);
  }
  const floor = new THREE.Mesh(tb.build(), mat); floor.name = 'env-cloudfloor'; floor.matrixAutoUpdate = false; floor.frustumCulled = false;
  group.add(floor);
  // puffs
  const base = new THREE.IcosahedronGeometry(1, 1), bp = base.attributes.position;
  const seen = new Map();
  for (let i = 0; i < bp.count; i++) {
    const key = `${bp.getX(i).toFixed(3)},${bp.getY(i).toFixed(3)},${bp.getZ(i).toFixed(3)}`;
    if (!seen.has(key)) seen.set(key, 0.82 + 0.36 * rand());
    const s = seen.get(key), y = bp.getY(i);
    bp.setXYZ(i, bp.getX(i) * s, (y < 0 ? y * 0.45 : y) * s, bp.getZ(i) * s);
  }
  const puffGeo = paint(base, (cx, cy, cz, nx, ny, nzz, o) => { const v = 0.88 + 0.12 * ny; o.setRGB(v, v, v); });
  const pl = new Placer();
  const cluster = (x, y, z, n, s, flat) => {
    for (let i = 0; i < n; i++) {
      const a2 = rand() * 6.28, rr = rand() * s * 1.5, sc = s * (0.55 + 0.6 * rand());
      pl.add(x + Math.cos(a2) * rr, y + (rand() - 0.3) * s * 0.3, z + Math.sin(a2) * rr * 0.7, rand() * 6.28, sc * 1.25, sc * flat * (0.8 + 0.4 * rand()), sc);
    }
  };
  for (let i = 0; i < 62; i++) {       // banks rising out of the cloud floor
    const a2 = rand() * 6.28, r = 85 + Math.pow(rand(), 1.4) * 620;
    cluster(Math.cos(a2) * r, -82 + rand() * 9 - r * 0.012, Math.sin(a2) * r, 3 + (rand() * 3 | 0), 13 + rand() * 16 + r * 0.02, 0.5);
  }
  for (let i = 0; i < 15; i++) {       // drifting sky clouds
    const a2 = rand() * 6.28, r = 190 + rand() * 260;
    cluster(Math.cos(a2) * r, 20 + rand() * 120, Math.sin(a2) * r, 3 + (rand() * 3 | 0), 12 + rand() * 12, 0.42);
  }
  const puffs = pl.build(puffGeo, mat, 'env-cloudpuffs'); puffs.frustumCulled = false;
  const spin = new THREE.Group(); spin.add(puffs); group.add(spin);
  return { group, spin, count: pl.count };
}
