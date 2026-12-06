// world/park/kit.js — geometry helpers for the park: Kit (painted primitives) + Soup (hand-rolled triangles).
// Everything ends up as flat-shaded vertex-coloured triangle soup with `glow` and `tint` attributes
// (in the park `tint` carries an fx code: 0 steady, 0..1 twinkle phase, 2 always-on pulse — see parkMat in park.js).
import * as THREE from 'three';
import { paint, merge, rng, C } from '../env/util.js';
import { BULBS } from './plan.js';

export const rand = rng(77031);
export const RR = (a, b) => a + (b - a) * rand();
export const tone = (hex, vary = 0.05) => { const c = C(hex); return (cx, cy, cz, nx, ny, nz, o) => { o.copy(c).multiplyScalar(1 - vary + 2 * vary * rand()); }; };
// stripes around the Y axis (n stripes per turn, cycling through cols)
export const stripes = (cols, n, vary = 0.03, off = 0) => {
  const cs = cols.map(C);
  return (cx, cy, cz, nx, ny, nz, o) => {
    const k = Math.floor((Math.atan2(cz, cx) / (2 * Math.PI) + 1 + off) * n + 1e-4);
    o.copy(cs[k % cs.length]).multiplyScalar(1 - vary + 2 * vary * rand());
  };
};
const fnOf = (col, vary) => (typeof col === 'function' ? col : tone(col, vary));

function fin(g, col, x, y, z, o) {
  if (o.sx || o.sy || o.sz) g.scale(o.sx || 1, o.sy || 1, o.sz || 1);
  g = paint(g, fnOf(col, o.vary), o.glow || 0, o.fx || 0);
  if (o.rx) g.rotateX(o.rx); if (o.rz) g.rotateZ(o.rz); if (o.ry) g.rotateY(o.ry);
  g.translate(x, y, z);
  return g;
}

export class Kit {
  constructor() { this.g = []; }
  add(g) { this.g.push(g); return this; }
  box(w, h, d, x, y, z, col, o = {}) { return this.add(fin(new THREE.BoxGeometry(w, h, d), col, x, y, z, o)); }
  cyl(rt, rb, h, seg, x, y, z, col, o = {}) { return this.add(fin(new THREE.CylinderGeometry(rt, rb, h, seg, 1, !!o.open), col, x, y, z, o)); }
  cone(r, h, seg, x, y, z, col, o = {}) { return this.add(fin(new THREE.ConeGeometry(r, h, seg, 1, !!o.open), col, x, y, z, o)); }
  ball(r, x, y, z, col, o = {}) { return this.add(fin(new THREE.IcosahedronGeometry(r, o.detail || 0), col, x, y, z, o)); }
  gem(r, x, y, z, col, o = {}) { return this.add(fin(new THREE.OctahedronGeometry(r, 0), col, x, y, z, o)); }
  torus(R, r, rs, ts, x, y, z, col, o = {}) { return this.add(fin(new THREE.TorusGeometry(R, r, rs, ts), col, x, y, z, o)); }
  // run fn, then move everything it added to (x, y, z) rotated by yaw
  at(x, y, z, yaw, fn) {
    const s = this.g.length; fn(this);
    for (let i = s; i < this.g.length; i++) { const g = this.g[i]; if (yaw) g.rotateY(yaw); g.translate(x, y, z); }
    return this;
  }
  mark(name, from, value) {   // float attribute on every geometry added since `from`
    for (let i = from; i < this.g.length; i++) { const g = this.g[i]; g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(value), 1)); }
    return this;
  }
  lit(from, v) {              // raise the night glow of everything added since `from` to at least v (lit-from-within look)
    for (let i = from; i < this.g.length; i++) { const a = this.g[i].attributes.glow.array; for (let k = 0; k < a.length; k++) if (a[k] < v) a[k] = v; }
    return this;
  }
  get tris() { let n = 0; for (const g of this.g) n += g.attributes.position.count / 3; return n; }
  build(ensure = null) {
    if (ensure) for (const g of this.g) if (!g.attributes[ensure]) g.setAttribute(ensure, new THREE.BufferAttribute(new Float32Array(g.attributes.position.count), 1));
    const g = merge(this.g);
    g.computeBoundingSphere();
    return g;
  }
}

const _c = new THREE.Color();
export class Soup {
  constructor(vary = 0.05) { this.p = []; this.c = []; this.gl = []; this.fx = []; this.vary = vary; this.r = this.g = this.b = 1; this.G = 0; this.F = 0; }
  color(col, glow = 0, fx = 0) {
    _c.set(col).multiplyScalar(1 - this.vary + 2 * this.vary * rand());
    this.r = _c.r; this.g = _c.g; this.b = _c.b; this.G = glow; this.F = fx; return this;
  }
  tri(ax, ay, az, bx, by, bz, cx, cy, cz) {
    this.p.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    for (let k = 0; k < 3; k++) { this.c.push(this.r, this.g, this.b); this.gl.push(this.G); this.fx.push(this.F); }
    return this;
  }
  // triangle wound so its normal points away from the reference point
  away(a, b, c, rx, ry, rz) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const mx = (a[0] + b[0] + c[0]) / 3 - rx, my = (a[1] + b[1] + c[1]) / 3 - ry, mz = (a[2] + b[2] + c[2]) / 3 - rz;
    if (nx * mx + ny * my + nz * mz < 0) this.tri(a[0], a[1], a[2], c[0], c[1], c[2], b[0], b[1], b[2]);
    else this.tri(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    return this;
  }
  quadAway(a, b, c, d, rx, ry, rz) { return this.away(a, b, c, rx, ry, rz).away(a, c, d, rx, ry, rz); }
  tri2(a, b, c) { this.tri(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]); return this.tri(a[0], a[1], a[2], c[0], c[1], c[2], b[0], b[1], b[2]); }
  // prism between two points (no end caps)
  beam(ax, ay, az, bx, by, bz, w, sides = 3) {
    let dx = bx - ax, dy = by - ay, dz = bz - az; const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
    let ux, uy, uz;
    if (Math.abs(dy) < 0.98) { ux = -dz; uy = 0; uz = dx; } else { ux = 1; uy = 0; uz = 0; }
    const ul = Math.hypot(ux, uy, uz); ux /= ul; uy /= ul; uz /= ul;
    const vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux;
    const mx = (ax + bx) / 2, my = (ay + by) / 2, mz = (az + bz) / 2;
    for (let k = 0; k < sides; k++) {
      const a0 = (k / sides) * 6.2832 + 0.7854, a1 = ((k + 1) / sides) * 6.2832 + 0.7854;
      const o0x = (ux * Math.cos(a0) + vx * Math.sin(a0)) * w, o0y = (uy * Math.cos(a0) + vy * Math.sin(a0)) * w, o0z = (uz * Math.cos(a0) + vz * Math.sin(a0)) * w;
      const o1x = (ux * Math.cos(a1) + vx * Math.sin(a1)) * w, o1y = (uy * Math.cos(a1) + vy * Math.sin(a1)) * w, o1z = (uz * Math.cos(a1) + vz * Math.sin(a1)) * w;
      this.quadAway([ax + o0x, ay + o0y, az + o0z], [ax + o1x, ay + o1y, az + o1z], [bx + o1x, by + o1y, bz + o1z], [bx + o0x, by + o0y, bz + o0z], mx, my, mz);
    }
    return this;
  }
  // yawed box (three.js yaw convention), optional bottom face
  box(cx, cy, cz, hx, hy, hz, yaw = 0, bottom = false) {
    const c = Math.cos(yaw), s = Math.sin(yaw), P = [];
    for (const sy of [-1, 1]) for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const lx = sx * hx, lz = sz * hz; P.push([cx + lx * c + lz * s, cy + sy * hy, cz - lx * s + lz * c]);
    }
    for (let k = 0; k < 4; k++) this.quadAway(P[k], P[(k + 1) % 4], P[4 + (k + 1) % 4], P[4 + k], cx, cy, cz);
    this.quadAway(P[4], P[5], P[6], P[7], cx, cy, cz);
    if (bottom) this.quadAway(P[0], P[1], P[2], P[3], cx, cy, cz);
    return this;
  }
  gem(x, y, z, r, ry = r) {
    const t = [x, y + ry, z], b = [x, y - ry, z], e = [[x + r, y, z], [x, y, z + r], [x - r, y, z], [x, y, z - r]];
    for (let k = 0; k < 4; k++) { this.away(t, e[k], e[(k + 1) % 4], x, y, z); this.away(b, e[k], e[(k + 1) % 4], x, y, z); }
    return this;
  }
  // flat fan star lying in the plane with normal n ('y' up or 'x' / '-x')
  star(x, y, z, r, n = 'y', inner = 0.45) {
    const pt = (i) => {
      const a = i * Math.PI / 5 + Math.PI / 2, rr = i % 2 ? r * inner : r, u = Math.cos(a) * rr, v = Math.sin(a) * rr;
      return n === 'y' ? [x + u, y, z - v] : [x, y + v, z + (n === 'x' ? -u : u)];
    };
    const ref = n === 'y' ? [x, y - 1, z] : n === 'x' ? [x - 1, y, z] : [x + 1, y, z];
    for (let i = 0; i < 10; i++) this.away([x, y, z], pt(i), pt(i + 1), ref[0], ref[1], ref[2]);
    return this;
  }
  // sagging wire with bulbs
  string(ax, ay, az, bx, by, bz, { n = 8, sag = 0.4, cols = BULBS, r = 0.06, wire = 0x3a3a44, chase = 4, ci = 0 } = {}) {
    const pt = (t) => [ax + (bx - ax) * t, ay + (by - ay) * t - sag * 4 * t * (1 - t), az + (bz - az) * t];
    if (wire !== null) {
      const m = Math.max(4, Math.ceil(n / 2)); this.color(wire);
      for (let i = 0; i < m; i++) { const p = pt(i / m), q = pt((i + 1) / m); this.beam(p[0], p[1], p[2], q[0], q[1], q[2], 0.012); }
    }
    for (let i = 0; i < n; i++) {
      const p = pt((i + 0.5) / n);
      this.color(cols[(i + ci) % cols.length], 1, ((i % chase) + 0.5) / chase).gem(p[0], p[1] - r, p[2], r, r * 1.25);
    }
    return this;
  }
  // sagging wire with pennant flags
  bunting(ax, ay, az, bx, by, bz, { n = 10, sag = 0.5, cols, size = 0.32, wire = 0x4a4a52 } = {}) {
    const pt = (t) => [ax + (bx - ax) * t, ay + (by - ay) * t - sag * 4 * t * (1 - t), az + (bz - az) * t];
    const m = Math.max(4, Math.ceil(n / 2)); this.color(wire);
    for (let i = 0; i < m; i++) { const p = pt(i / m), q = pt((i + 1) / m); this.beam(p[0], p[1], p[2], q[0], q[1], q[2], 0.012); }
    const hw = 0.38 / n;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, a = pt(t - hw), b = pt(t + hw), c = pt(t);
      const k = Math.min(1, size / (Math.hypot(b[0] - a[0], b[2] - a[2]) || 1));   // keep flags ~size wide
      const a2 = [c[0] + (a[0] - c[0]) * k, c[1] + (a[1] - c[1]) * k, c[2] + (a[2] - c[2]) * k], b2 = [c[0] + (b[0] - c[0]) * k, c[1] + (b[1] - c[1]) * k, c[2] + (b[2] - c[2]) * k];
      this.color(cols[i % cols.length], 0.12).tri2(a2, b2, [c[0], c[1] - size * 1.15, c[2]]);
    }
    return this;
  }
  get tris() { return this.p.length / 9; }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.computeVertexNormals();
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('glow', new THREE.Float32BufferAttribute(this.gl, 1));
    g.setAttribute('tint', new THREE.Float32BufferAttribute(this.fx, 1));
    return g;
  }
}
