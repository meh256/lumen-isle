// world/env/util.js — shared helpers for the environment module. OWNER: environment agent.
import * as THREE from 'three';
import { SimplexNoise } from 'three/addons/math/SimplexNoise.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const makeNoise = (seed) => new SimplexNoise({ random: rng(seed) });
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { let t = (x - a) / (b - a); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };
export const C = (hex) => new THREE.Color(hex);

// Non-indexed, per-face coloured triangle soup (gives the faceted low-poly look for free).
export class TriBuilder {
  constructor() { this.p = []; this.n = []; this.c = []; }
  // Triangle a,b,c with colour; the winding is fixed so the normal points AWAY from (rx,ry,rz).
  tri(ax, ay, az, bx, by, bz, cx, cy, cz, r, g, b, rx, ry, rz) {
    const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-9) return;
    nx /= l; ny /= l; nz /= l;
    const mx = (ax + bx + cx) / 3 - rx, my = (ay + by + cy) / 3 - ry, mz = (az + bz + cz) / 3 - rz;
    if (nx * mx + ny * my + nz * mz < 0) {
      this.p.push(ax, ay, az, cx, cy, cz, bx, by, bz); nx = -nx; ny = -ny; nz = -nz;
    } else this.p.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    this.n.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    this.c.push(r, g, b, r, g, b, r, g, b);
  }
  get triangles() { return this.p.length / 9; }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeBoundingSphere();
    return g;
  }
}

const _col = new THREE.Color();
// Turn any geometry into a flat-shaded, per-face coloured one with a `glow` attribute.
// colorFn(cx,cy,cz, nx,ny,nz, outColor, faceIndex) fills outColor; may return a glow value (0..1).
export function paint(geo, colorFn, glow = 0, tint = 1) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
  g.computeVertexNormals();
  const p = g.attributes.position, n = g.attributes.normal;
  const col = new Float32Array(p.count * 3), gl = new Float32Array(p.count), ti = new Float32Array(p.count).fill(tint);
  for (let i = 0; i < p.count; i += 3) {
    const cx = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3;
    const cy = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3;
    const cz = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3;
    let gv = glow;
    if (typeof colorFn === 'function') {
      const r = colorFn(cx, cy, cz, n.getX(i), n.getY(i), n.getZ(i), _col, i / 3);
      if (typeof r === 'number') gv = r;
    } else _col.copy(colorFn);
    for (let k = 0; k < 3; k++) { col[(i + k) * 3] = _col.r; col[(i + k) * 3 + 1] = _col.g; col[(i + k) * 3 + 2] = _col.b; gl[i + k] = gv; }
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('glow', new THREE.BufferAttribute(gl, 1));
  g.setAttribute('tint', new THREE.BufferAttribute(ti, 1));
  return g;
}
export const merge = (list) => mergeGeometries(list, false);

// Shared uniforms (same object references are handed to every shader that needs them).
export const U = {
  time: { value: 0 },
  night: { value: 0 },          // 0 day .. 1 deep night
  dayLight: { value: 1 },       // scalar brightness for unlit shaders
  sunDir: { value: new THREE.Vector3(0, 1, 0) },
  sunCol: { value: new THREE.Color(1, 1, 1) },
  skyCol: { value: new THREE.Color(1, 1, 1) },   // horizon / fog colour
  zenithCol: { value: new THREE.Color(1, 1, 1) },
};

// Patch a Lambert material: optional wind sway, emissive glow from vertex colour * `glow` attribute,
// and "always up" normals for double-sided foliage cards.
export function patch(mat, { wind = 0, glow = null, keepNormal = false, tint = false } = {}) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = U.time;
    if (glow) sh.uniforms.uGlow = glow;
    let vs = sh.vertexShader, fs = sh.fragmentShader;
    vs = 'uniform float uTime;\n' + (glow ? 'attribute float glow;\nvarying float vGlow;\n' : '') + vs;
    let inject = '#include <begin_vertex>\n';
    if (wind > 0) {
      inject += `
      #ifdef USE_INSTANCING
        vec4 wpos = instanceMatrix * vec4(position, 1.0);
      #else
        vec4 wpos = vec4(position, 1.0);
      #endif
      float sw = sin(uTime * 1.7 + wpos.x * 0.37 + wpos.z * 0.29) + 0.5 * sin(uTime * 2.9 + wpos.x * 0.9 - wpos.z * 0.7);
      float wk = position.y * position.y * ${wind.toFixed(3)};
      transformed.x += sw * wk; transformed.z += sw * wk * 0.6;\n`;
    }
    if (glow) inject += 'vGlow = glow;\n';
    vs = vs.replace('#include <begin_vertex>', inject);
    if (tint) {
      vs = 'attribute float tint;\n' + vs;
      vs = vs.replace('#include <color_vertex>', `#include <color_vertex>
      #ifdef USE_INSTANCING_COLOR
        vColor.xyz = color.xyz * mix(vec3(1.0), instanceColor.xyz, tint);
      #endif\n`);
    }
    if (glow) {
      fs = 'uniform float uGlow;\nvarying float vGlow;\n' + fs;
      fs = fs.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vColor.rgb * (uGlow * vGlow);');
    }
    if (keepNormal) fs = fs.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;');
    sh.vertexShader = vs; sh.fragmentShader = fs;
  };
  mat.customProgramCacheKey = () => `env-${wind}-${glow ? 1 : 0}-${keepNormal ? 1 : 0}-${tint ? 1 : 0}`;
  return mat;
}

// Collects instance transforms + colours, then bakes an InstancedMesh.
const _d = new THREE.Object3D();
export class Placer {
  constructor() { this.m = []; this.c = []; }
  add(x, y, z, ry = 0, sx = 1, sy = sx, sz = sx, color = null, rx = 0, rz = 0) {
    _d.position.set(x, y, z); _d.rotation.set(rx, ry, rz, 'YXZ'); _d.scale.set(sx, sy, sz); _d.updateMatrix();
    for (let i = 0; i < 16; i++) this.m.push(_d.matrix.elements[i]);
    if (color) this.c.push(color.r, color.g, color.b); else this.c.push(1, 1, 1);
  }
  addQ(pos, quat, sx, sy, sz, color = null) {
    _d.position.copy(pos); _d.quaternion.copy(quat); _d.scale.set(sx, sy, sz); _d.updateMatrix();
    for (let i = 0; i < 16; i++) this.m.push(_d.matrix.elements[i]);
    if (color) this.c.push(color.r, color.g, color.b); else this.c.push(1, 1, 1);
  }
  get count() { return this.m.length / 16; }
  build(geo, mat, name) {
    const n = this.count;
    const mesh = new THREE.InstancedMesh(geo, mat, Math.max(n, 1));
    mesh.count = n;
    mesh.instanceMatrix.array.set(this.m);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.c.length ? this.c : [1, 1, 1]), 3);
    mesh.name = name; mesh.matrixAutoUpdate = false;
    mesh.computeBoundingSphere();
    return mesh;
  }
}
