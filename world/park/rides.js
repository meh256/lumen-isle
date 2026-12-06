// world/park/rides.js — geometry for the moving things: Ferris wheel, gondola, carousel (+ animals), coaster track + car, balloon.
import * as THREE from 'three';
import { Kit, Soup, stripes, rand } from './kit.js';
import { P, PAL, BULBS } from './plan.js';

const DEG = Math.PI / 180, TAU = Math.PI * 2;

// ---------------------------------------------------------------- Ferris wheel (local to the hub, axle along X)
export function buildWheel() {
  const K = new Kit(), S = new Soup(0.04), W = P.wheel, R = W.R, X = W.rimX;
  for (const sx of [-1, 1]) {
    K.torus(R, 0.075, 4, 40, sx * X, 0, 0, sx > 0 ? PAL.pink : PAL.teal, { ry: Math.PI / 2, glow: 0.6 });
    K.torus(3.6, 0.06, 4, 24, sx * X, 0, 0, PAL.gold, { ry: Math.PI / 2, glow: 0.5 });
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU, c = Math.cos(a), s = Math.sin(a);
      S.color(i % 2 ? PAL.cream : PAL.white, 0.22).beam(sx * X, c * 0.35, s * 0.35, sx * X, c * R, s * R, 0.04, 3);
      for (let k = 0; k < 4; k++) {   // spoke bulbs: radial pulse
        const r = 1.5 + k * 1.3;
        S.color(BULBS[(k + (i % 2)) % BULBS.length], 1, 0.12 + k * 0.22).gem(sx * (X + 0.07), c * r, s * r, 0.07);
      }
    }
    for (let i = 0; i < 48; i++) {    // rim bulbs: chase
      const a = (i / 48) * TAU;
      S.color(BULBS[i % 4], 1, ((i % 6) + 0.5) / 6).gem(sx * (X + 0.1), Math.cos(a) * (R + 0.02), Math.sin(a) * (R + 0.02), 0.085);
    }
    S.color(PAL.gold, 0.9, 0.5).star(sx * (X + 0.32), 0, 0, 1.25, sx > 0 ? 'x' : '-x');
    S.color(PAL.red, 0.5).star(sx * (X + 0.3), 0, 0, 1.6, sx > 0 ? 'x' : '-x', 0.6);
  }
  for (let i = 0; i < 8; i++) {       // axles the gondolas hang from + inner cross ties
    const a = (i / 8) * TAU, c = Math.cos(a), s = Math.sin(a);   // matches pivot: (0, R sin b, R cos b) with b = a → y = R sin, z = R cos
    S.color(PAL.gold).beam(-X, s * R, c * R, X, s * R, c * R, 0.05, 4);
    S.color(PAL.cream).beam(-X, s * 3.6, c * 3.6, X, s * 3.6, c * 3.6, 0.035, 3);
  }
  K.cyl(0.42, 0.42, X * 2 + 0.55, 10, 0, 0, 0, PAL.gold, { rz: Math.PI / 2 });
  K.add(S.build());
  return K.build();
}

// ---------------------------------------------------------------- gondola (origin = pivot on the rim; painted pale, tinted per instance)
export function buildGondola() {
  const K = new Kit(), S = new Soup(0.04), D = P.wheel.drop;
  K.cyl(0.035, 0.035, 0.16, 5, 0, -0.08, 0, 0xdddddd);
  K.cone(0.84, 0.4, 8, 0, -0.32, 0, stripes([0xffffff, 0xc9c9c9], 8, 0.02), { open: true });
  S.color(0xf0f0f0);                                  // roof underside so riders see a ceiling
  for (let k = 0; k < 8; k++) {
    const a0 = (k / 8) * TAU, a1 = ((k + 1) / 8) * TAU;
    S.away([0, -0.2, 0], [Math.cos(a0) * 0.82, -0.52, Math.sin(a0) * 0.82], [Math.cos(a1) * 0.82, -0.52, Math.sin(a1) * 0.82], 0, 1, 0);
  }
  const top = -D + 0.78, r = 0.7;
  for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + Math.PI / 4; S.color(0xe6e6e6).beam(Math.cos(a) * 0.62, -0.5, Math.sin(a) * 0.62, Math.cos(a) * 0.66, top, Math.sin(a) * 0.66, 0.03, 4); }
  for (let k = 0; k < 8; k++) {                       // tub: outer + inner wall + rim
    const a0 = (k / 8) * TAU + Math.PI / 8, a1 = ((k + 1) / 8) * TAU + Math.PI / 8, c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1), ri = r - 0.06;
    S.color(k % 2 ? 0xffffff : 0xdcdcdc);
    S.quadAway([c0 * r, -D, s0 * r], [c1 * r, -D, s1 * r], [c1 * r, top, s1 * r], [c0 * r, top, s0 * r], 0, -D + 0.4, 0);
    S.color(0xbdbdbd);
    S.quadAway([c0 * ri, -D, s0 * ri], [c1 * ri, -D, s1 * ri], [c1 * ri, top, s1 * ri], [c0 * ri, top, s0 * ri], (c0 + c1) * 2, -D + 0.4, (s0 + s1) * 2);
    S.color(0xfff0b0);
    S.quadAway([c0 * r, top, s0 * r], [c1 * r, top, s1 * r], [c1 * ri, top, s1 * ri], [c0 * ri, top, s0 * ri], 0, top - 1, 0);
    S.color(0xffffff, 1, (k % 4 + 0.5) / 4).gem(c0 * 0.84, -0.55, s0 * 0.84, 0.05);
  }
  K.cyl(r - 0.04, r - 0.04, 0.06, 8, 0, -D + 0.03, 0, 0x8a8a8a, { ry: Math.PI / 8 });
  K.box(0.9, 0.07, 0.26, 0, -D + 0.42, 0.42, 0xb0b0b0); K.box(0.9, 0.07, 0.26, 0, -D + 0.42, -0.42, 0xb0b0b0);
  K.add(S.build());
  K.lit(0, 0.3);
  return K.build();
}

// ---------------------------------------------------------------- carousel (local to its centre, y = 0 ground; turns about Y)
function saddle(k, col) { k.box(0.52, 0.03, 0.4, -0.02, 1.0, 0, PAL.gold); k.box(0.4, 0.07, 0.42, -0.02, 1.03, 0, col); }
function horse(k, c) {
  const { body, mane, sad, neck = 0.5, horn = false, spots = null } = c;
  const bc = spots ? ((sp) => (cx, cy, cz, nx, ny, nz, o) => { o.set(rand() < 0.3 ? sp : body).multiplyScalar(0.95 + 0.1 * rand()); })(spots) : body;
  k.box(1.0, 0.42, 0.36, 0, 0.78, 0, bc);
  k.box(0.11, 0.52, 0.11, 0.4, 0.36, 0.11, bc, { rz: 0.5 }); k.box(0.11, 0.52, 0.11, 0.42, 0.34, -0.11, bc, { rz: 0.2 });
  k.box(0.11, 0.52, 0.11, -0.4, 0.36, 0.11, bc, { rz: -0.5 }); k.box(0.11, 0.52, 0.11, -0.42, 0.34, -0.11, bc, { rz: -0.2 });
  const nx = 0.47 + Math.sin(0.45) * neck / 2, ny = 0.93 + Math.cos(0.45) * neck / 2;
  k.box(0.22, neck + 0.1, 0.24, nx, ny, 0, bc, { rz: -0.45 });
  k.box(0.07, neck, 0.1, nx - 0.14, ny + 0.04, 0, mane, { rz: -0.45 });
  const hx = 0.47 + Math.sin(0.45) * neck + 0.14, hy = 0.93 + Math.cos(0.45) * neck + 0.02;
  k.box(0.42, 0.2, 0.21, hx, hy, 0, bc, { rz: -0.5 });
  k.cone(0.04, 0.13, 4, hx - 0.14, hy + 0.2, 0.07, bc); k.cone(0.04, 0.13, 4, hx - 0.14, hy + 0.2, -0.07, bc);
  if (horn) k.cone(0.04, 0.3, 5, hx - 0.02, hy + 0.27, 0, PAL.gold, { glow: 0.8, rz: -0.3 });
  k.box(0.1, 0.44, 0.1, -0.58, 0.72, 0, mane, { rz: -0.5 });
  saddle(k, sad);
}
function bunny(k, c) {
  k.ball(0.36, 0, 0.68, 0, c.body, { sx: 1.3, sy: 0.95, sz: 0.95, detail: 1 });
  k.ball(0.23, 0.46, 1.0, 0, c.body, { detail: 1 });
  for (const s of [-1, 1]) { k.box(0.07, 0.46, 0.12, 0.4, 1.38, s * 0.1, c.body, { rz: 0.2 }); k.box(0.03, 0.34, 0.07, 0.42, 1.38, s * 0.1, PAL.pink, { rz: 0.2 }); k.box(0.3, 0.12, 0.13, 0.3, 0.3, s * 0.16, c.body); k.box(0.34, 0.12, 0.14, -0.3, 0.3, s * 0.18, c.body); }
  k.ball(0.06, 0.68, 0.98, 0, PAL.pink); k.ball(0.12, -0.5, 0.78, 0, 0xffffff);
  saddle(k, c.sad);
}
function duck(k, c) {
  k.ball(0.38, 0, 0.68, 0, c.body, { sx: 1.35, sy: 0.92, sz: 1.0, detail: 1 });
  k.ball(0.21, 0.44, 1.14, 0, c.body, { detail: 1 });
  k.cone(0.09, 0.24, 5, 0.7, 1.1, 0, PAL.orange, { rz: -Math.PI / 2 });
  for (const s of [-1, 1]) { k.box(0.5, 0.22, 0.06, -0.08, 0.76, s * 0.38, 0xffe98a, { rz: 0.15 }); k.gem(0.035, 0.56, 1.2, s * 0.15, 0x222222); k.box(0.2, 0.06, 0.16, 0.12, 0.3, s * 0.14, PAL.orange); }
  k.cone(0.14, 0.3, 4, -0.5, 0.9, 0, c.body, { rz: 0.9 });
  saddle(k, c.sad);
}
export const ANIMALS = [
  { f: horse, body: 0xfdfdfd, mane: 0xe23d3d, sad: 0x3f7fd9 },
  { f: horse, body: 0xf2c14e, mane: 0xa8652a, sad: 0x57b85a, neck: 1.05, spots: 0xa8652a },   // giraffe
  { f: horse, body: 0x9a6a44, mane: 0x3a2a20, sad: 0xe23d3d },
  { f: bunny, body: 0xfff4f4, sad: 0x8a5fd0 },
  { f: horse, body: 0x3a3a44, mane: 0xffc83a, sad: 0x2fb5a8 },
  { f: horse, body: 0xffffff, mane: 0xff7fb5, sad: 0xff7fb5, horn: true },                     // unicorn
  { f: horse, body: 0xbfc6d2, mane: 0x3f7fd9, sad: 0xff9a3c },
  { f: duck, body: 0xffd83a, sad: 0xe23d3d },
];
export const bobPhase = (i) => 1 + ((i * 5) % 8) * (Math.PI / 4);   // shader + ride use the same phase (value > 0.5 marks "bobs")

export function buildCarousel() {
  const K = new Kit(), S = new Soup(0.03), CA = P.carousel, R = CA.R, TOP = 3.5;
  const deckTop = stripes([PAL.cream, PAL.red], 24), gold = PAL.gold;
  K.cyl(R, R, 0.25, 24, 0, CA.deckY - 0.125, 0, (cx, cy, cz, nx, ny, nz, o) => { if (ny > 0.5) deckTop(cx, cy, cz, nx, ny, nz, o); else o.set(Math.floor((Math.atan2(cz, cx) / TAU + 1) * 24) % 2 ? PAL.gold : PAL.blue); });
  // mirror column
  K.cyl(0.85, 0.85, TOP - CA.deckY, 8, 0, (TOP + CA.deckY) / 2, 0, (cx, cy, cz, nx, ny, nz, o) => { o.set(Math.floor((Math.atan2(cz, cx) / TAU + 1) * 8 + 0.01) % 2 ? 0xd4ecff : 0xfff3c8); return 0.45; }, { open: true });
  K.cyl(0.98, 0.98, 0.22, 8, 0, CA.deckY + 0.11, 0, gold); K.cyl(0.98, 0.98, 0.22, 8, 0, TOP - 0.11, 0, gold);
  K.cyl(1.0, 1.0, 0.1, 8, 0, 1.9, 0, PAL.red);
  for (let k = 0; k < 8; k++) {
    const a = (k + 0.5) / 8 * TAU, c = Math.cos(a), s = Math.sin(a), rr = 0.85 * Math.cos(Math.PI / 8) + 0.02;
    K.gem(0.2, c * rr, 1.15, s * rr, k % 2 ? PAL.pink : PAL.teal, { sy: 1.5, glow: 0.7, fx: 0.1 + (k % 4) * 0.22 });
    K.gem(0.2, c * rr, 2.65, s * rr, k % 2 ? PAL.gold : PAL.purple, { sy: 1.5, glow: 0.7, fx: 0.2 + (k % 4) * 0.22 });
  }
  // canopy: striped cone, ceiling, scalloped valance, finial
  K.cone(R + 0.4, 1.45, 24, 0, TOP + 0.725, 0, stripes([PAL.red, PAL.cream], 24), { open: true });
  const cz1 = [PAL.cream, PAL.teal];
  for (let k = 0; k < 24; k++) {
    const a0 = (k / 24) * TAU, a1 = ((k + 1) / 24) * TAU, am = (a0 + a1) / 2, r = R + 0.4;
    const p0 = [Math.cos(a0) * r, TOP, Math.sin(a0) * r], p1 = [Math.cos(a1) * r, TOP, Math.sin(a1) * r];
    S.color(cz1[k % 2], 0.15).away([0, TOP + 0.25, 0], p0, p1, 0, TOP + 2, 0);                 // ceiling
    S.color(k % 2 ? PAL.gold : PAL.blue, 0.1);
    const q0 = [p0[0], TOP - 0.3, p0[2]], q1 = [p1[0], TOP - 0.3, p1[2]];
    S.quadAway(p0, p1, q1, q0, 0, TOP, 0).quadAway(p0, p1, q1, q0, p0[0] * 2, TOP, p0[2] * 2);   // both sides
    S.tri2(q0, q1, [Math.cos(am) * r, TOP - 0.58, Math.sin(am) * r]);
    S.color(BULBS[k % 4], 1, ((k % 6) + 0.5) / 6).gem(p0[0] * 1.01, TOP - 0.04, p0[2] * 1.01, 0.075);
    S.color(BULBS[(k + 2) % 4], 1, ((k % 6) + 0.5) / 6).gem(Math.cos(am) * r * 1.01, TOP - 0.04, Math.sin(am) * r * 1.01, 0.075);
    if (k % 2 === 0) for (let j = 1; j <= 3; j++) { const f = 1 - j * 0.24; S.color(BULBS[(j + k / 2) % 4], 1, j * 0.25).gem(p0[0] * f, TOP + 1.45 * (1 - f) + 0.09, p0[2] * f, 0.065); }
  }
  K.ball(0.3, 0, TOP + 1.6, 0, gold, { glow: 0.5 });
  K.cyl(0.03, 0.03, 0.9, 4, 0, TOP + 2.2, 0, 0xdddddd);
  S.color(PAL.pink, 0.2).tri2([0, TOP + 2.65, 0], [0, TOP + 2.25, 0], [0.6, TOP + 2.45, 0]);
  // poles + animals
  K.add(S.build());
  K.lit(0, 0.22);
  for (let i = 0; i < CA.n; i++) {
    const a = (i / CA.n) * TAU;
    K.at(0, 0, 0, a, (k) => { k.cyl(0.035, 0.035, TOP - CA.deckY, 5, 0, (TOP + CA.deckY) / 2, CA.seatR, i % 2 ? gold : 0xf2f2f2); });
    const s = K.g.length;
    K.at(0, 0, 0, a, (k) => { k.at(-CA.seatBack, CA.deckY, CA.seatR, 0, (kk) => ANIMALS[i].f(kk, ANIMALS[i])); });
    K.mark('bob', s, bobPhase(i)); K.lit(s, 0.3);
  }
  return K.build('bob');
}

// ---------------------------------------------------------------- roller coaster
export function buildCoaster() {
  const pts = [], RO = 13.8, RI = 10.6;
  const add = (deg, r, h) => { const a = deg * DEG; pts.push(new THREE.Vector3(Math.cos(a) * r, h, Math.sin(a) * r)); };
  [[-100, 3.0], [-85, 3.6], [-70, 5.2], [-55, 7.2], [-40, 8.9], [-28, 9.4], [-14, 6.2], [-2, 3.3], [12, 4.8], [24, 6.4], [38, 4.6], [52, 3.1], [66, 3.8], [80, 5.1], [92, 5.3], [100, 4.9]].forEach(([d, h]) => add(d, RO, h));
  add(109, 12.2, 4.5);
  [[100, 4.1], [84, 3.4], [66, 4.5], [48, 5.3], [32, 3.7], [14, 3.0], [-4, 4.1], [-22, 4.9], [-40, 3.5], [-58, 3.0], [-76, 3.4], [-92, 3.2], [-100, 3.0]].forEach(([d, h]) => add(d, RI, h));
  add(-109, 12.2, 2.95);
  const curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal');
  const N = 480, sp = curve.getSpacedPoints(N), length = curve.getLength(), ds = length / N;
  const T = { n: N, length, ds, px: new Float32Array(N), py: new Float32Array(N), pz: new Float32Array(N), tx: new Float32Array(N), ty: new Float32Array(N), tz: new Float32Array(N), ux: new Float32Array(N), uy: new Float32Array(N), uz: new Float32Array(N), yMax: 0 };
  const w = (i) => ((i % N) + N) % N;
  for (let i = 0; i < N; i++) {
    const a = sp[w(i - 1)], b = sp[w(i + 1)], l = a.distanceTo(b) || 1;
    T.px[i] = sp[i].x; T.py[i] = sp[i].y; T.pz[i] = sp[i].z;
    T.tx[i] = (b.x - a.x) / l; T.ty[i] = (b.y - a.y) / l; T.tz[i] = (b.z - a.z) / l;
    if (sp[i].y > T.yMax) T.yMax = sp[i].y;
  }
  const kx = new Float32Array(N), kz = new Float32Array(N);
  for (let i = 0; i < N; i++) { kx[i] = (T.tx[w(i + 1)] - T.tx[w(i - 1)]) / (2 * ds); kz[i] = (T.tz[w(i + 1)] - T.tz[w(i - 1)]) / (2 * ds); }
  for (let i = 0; i < N; i++) {
    let sx = 0, sz = 0; for (let j = -8; j <= 8; j++) { sx += kx[w(i + j)]; sz += kz[w(i + j)]; } sx /= 17; sz /= 17;
    let lx = sx * 2.4, lz = sz * 2.4; const ll = Math.hypot(lx, lz); if (ll > 0.75) { lx *= 0.75 / ll; lz *= 0.75 / ll; }
    const tx = T.tx[i], ty = T.ty[i], tz = T.tz[i];
    let ux = lx - tx * ty, uy = 1 - ty * ty, uz = lz - tz * ty;          // (world up + lean), minus its component along the tangent
    const d = lx * tx + lz * tz; ux -= tx * d; uy -= ty * d; uz -= tz * d;
    const ul = Math.hypot(ux, uy, uz) || 1; T.ux[i] = ux / ul; T.uy[i] = uy / ul; T.uz[i] = uz / ul;
  }
  // geometry
  const S = new Soup(0.05), posts = [];
  const side = (i) => { const tx = T.tx[i], ty = T.ty[i], tz = T.tz[i], ux = T.ux[i], uy = T.uy[i], uz = T.uz[i]; return [ty * uz - tz * uy, tz * ux - tx * uz, tx * uy - ty * ux]; };
  const HW = 0.4;
  for (let j = 0; j < N / 2; j++) {
    const i0 = j * 2, i1 = w(i0 + 2), s0 = side(i0), s1 = side(i1);
    for (const sg of [-1, 1]) {
      S.color(j % 2 ? PAL.red : 0xf05050, 0.35);
      S.beam(T.px[i0] + s0[0] * HW * sg, T.py[i0] + s0[1] * HW * sg, T.pz[i0] + s0[2] * HW * sg, T.px[i1] + s1[0] * HW * sg, T.py[i1] + s1[1] * HW * sg, T.pz[i1] + s1[2] * HW * sg, 0.045, 3);
    }
    const D = 0.3;
    const cx0 = T.px[i0] - T.ux[i0] * D, cy0 = T.py[i0] - T.uy[i0] * D, cz0 = T.pz[i0] - T.uz[i0] * D;
    S.color(PAL.blue).beam(cx0, cy0, cz0, T.px[i1] - T.ux[i1] * D, T.py[i1] - T.uy[i1] * D, T.pz[i1] - T.uz[i1] * D, 0.1, 3);
    S.color(PAL.cream).beam(T.px[i0] - s0[0] * HW, T.py[i0] - s0[1] * HW, T.pz[i0] - s0[2] * HW, T.px[i0] + s0[0] * HW, T.py[i0] + s0[1] * HW, T.pz[i0] + s0[2] * HW, 0.03, 3);
    if (j % 3 === 0) for (const sg of [-1, 1]) S.color(PAL.blue).beam(cx0, cy0, cz0, T.px[i0] + s0[0] * HW * sg, T.py[i0] + s0[1] * HW * sg, T.pz[i0] + s0[2] * HW * sg, 0.03, 3);
    if (j % 4 === 0) S.color(BULBS[(j / 4) % 4], 1, ((j / 4 % 5) + 0.5) / 5).gem(cx0 - T.ux[i0] * 0.14, cy0 - T.uy[i0] * 0.14, cz0 - T.uz[i0] * 0.14, 0.07);
  }
  let prev = null;
  for (let i = 4; i < N; i += 16) {
    const x = T.px[i] - T.ux[i] * 0.3, y = T.py[i] - T.uy[i] * 0.3, z = T.pz[i] - T.uz[i] * 0.3;
    S.color(0xf4f1ea).beam(x, y, z, x, 0, z, 0.085, 4);
    S.color(PAL.stone).box(x, 0.1, z, 0.22, 0.1, 0.22, Math.atan2(x, z));
    const cur = { x, y, z };
    if (prev && Math.hypot(prev.x - x, prev.z - z) < 5 && Math.min(prev.y, y) > 4.2) {
      S.color(0xe4e0d6).beam(prev.x, prev.y - 0.4, prev.z, x, y * 0.5, z, 0.04, 3).beam(prev.x, prev.y * 0.5, prev.z, x, y - 0.4, z, 0.04, 3);
    }
    posts.push(cur); prev = cur;
  }
  return { geo: S.build(), table: T, posts, tris: S.tris };
}

// one coaster car: forward = +X, origin on the rails
export function buildCar() {
  const K = new Kit();
  K.box(1.15, 0.12, 0.72, 0, 0.14, 0, 0x3a3a44);
  K.box(1.1, 0.34, 0.07, 0, 0.36, 0.34, PAL.red); K.box(1.1, 0.34, 0.07, 0, 0.36, -0.34, PAL.red);
  K.box(0.07, 0.4, 0.68, -0.53, 0.4, 0, PAL.red);
  K.box(0.34, 0.3, 0.68, 0.46, 0.34, 0, PAL.red, { rz: -0.35 });
  K.box(1.12, 0.06, 0.09, 0, 0.55, 0.34, PAL.gold); K.box(1.12, 0.06, 0.09, 0, 0.55, -0.34, PAL.gold);
  K.box(0.1, 0.5, 0.6, -0.4, 0.5, 0, PAL.blue); K.box(0.1, 0.5, 0.6, 0.02, 0.45, 0, PAL.blue);
  K.gem(0.09, 0.63, 0.36, 0, 0xfff2c0, { glow: 1 });
  for (const sx of [-0.38, 0.38]) for (const sz of [-0.4, 0.4]) K.cyl(0.11, 0.11, 0.06, 6, sx, 0.06, sz, 0x222226, { rx: Math.PI / 2 });
  const riders = [[-0.22, 0.16, 0xffd9b0, PAL.teal], [-0.22, -0.16, 0xe8b48a, PAL.orange], [0.2, 0.15, 0xf6c9a0, PAL.purple]];
  for (const [x, z, skin, shirt] of riders) { K.box(0.2, 0.3, 0.22, x, 0.5, z, shirt); K.ball(0.12, x, 0.8, z, skin); K.box(0.05, 0.3, 0.05, x + 0.04, 0.82, z + 0.1, shirt, { rz: -0.2 }); }
  return K.build();
}

// balloon (unit radius, knot at the bottom); also used, scaled small, for the throwing balls
export function buildBalloon() {
  const K = new Kit();
  K.ball(1, 0, 0, 0, (cx, cy, cz, nx, ny, nz, o) => { o.setScalar(0.86 + 0.14 * Math.max(0, ny * 0.6 + nx * 0.3 + 0.4) + 0.03 * rand()); return 0.22; }, { detail: 1 });
  K.cone(0.13, 0.16, 4, 0, -1.04, 0, 0xd0d0d0, { rx: Math.PI });
  return K.build();
}
