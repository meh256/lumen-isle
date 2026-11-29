// world/env/water.js — lagoon water + waterfall ribbons. OWNER: environment agent.
import * as THREE from 'three';
import { U, smooth } from './util.js';
import { WATER, LAGOON, lagoonRadius, groundHeight } from './terrain.js';

const fogU = () => ({ fogColor: { value: new THREE.Color() }, fogDensity: { value: 0.003 }, fogNear: { value: 1 }, fogFar: { value: 1000 } });

const LAG_VS = /* glsl */`
uniform float uTime;
attribute float depth;
varying float vDepth; varying vec3 vW;
#include <fog_pars_vertex>
void main() {
  vDepth = depth;
  vec3 p = position;
  float k = smoothstep(0.0, 0.6, depth);
  p.y += (sin(p.x * 0.9 + uTime * 1.3) + sin(p.z * 1.2 + uTime * 1.05)) * 0.022 * k;
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vW = wp.xyz;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const LAG_FS = /* glsl */`
uniform float uTime, uDay;
uniform vec3 uSunDir, uSunCol, uSky, uZenith;
varying float vDepth; varying vec3 vW;
#include <fog_pars_fragment>
void main() {
  float t = uTime;
  vec2 q = vW.xz;
  vec3 n = normalize(vec3(
    0.10 * cos(q.x * 1.7 + t * 1.1) + 0.06 * cos(q.x * 4.3 - q.y * 2.1 + t * 1.9),
    1.0,
    0.10 * cos(q.y * 1.9 + t * 0.9) + 0.06 * cos(q.y * 3.7 + q.x * 2.6 - t * 1.6)));
  vec3 V = normalize(cameraPosition - vW);
  float fres = pow(1.0 - max(dot(n, V), 0.0), 3.0);
  vec3 shallow = vec3(0.10, 0.80, 0.74), deep = vec3(0.01, 0.27, 0.52);
  vec3 base = mix(shallow, deep, smoothstep(0.0, 1.9, vDepth)) * uDay;
  vec3 refl = mix(uSky, uZenith, clamp(reflect(-V, n).y, 0.0, 1.0));
  vec3 col = mix(base, refl, 0.04 + 0.6 * fres);
  float spec = pow(max(dot(reflect(-V, n), uSunDir), 0.0), 90.0);
  col += uSunCol * spec * 0.9;
  float wob = 0.05 * sin(t * 1.4 + q.x * 2.3 + q.y * 1.9);
  float foam = smoothstep(0.16, 0.03, vDepth + wob);
  float band = smoothstep(0.05, 0.0, abs(vDepth - 0.42 - 0.12 * sin(t * 0.7 + q.x * 0.6 + q.y * 0.8))) * 0.22;
  float f = clamp(foam + band, 0.0, 1.0);
  col = mix(col, vec3(1.0) * (0.35 + 0.65 * uDay), f * 0.85);
  float alpha = clamp(mix(0.42, 0.93, smoothstep(0.0, 1.3, vDepth)) + fres * 0.4 + f * 0.5, 0.0, 1.0);
  alpha *= smoothstep(-0.06, 0.0, vDepth);
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export function createLagoon() {
  const RINGS = 14, SEG = 56, pos = [], dep = [], idx = [];
  for (let k = 0; k <= RINGS; k++) for (let i = 0; i < SEG; i++) {
    const phi = (i / SEG) * Math.PI * 2, f = Math.pow(k / RINGS, 0.8), r = (lagoonRadius(phi) + 1.2) * f;
    const x = LAGOON.x + Math.cos(phi) * r, z = LAGOON.z + Math.sin(phi) * r;
    pos.push(x, WATER, z); dep.push(WATER - groundHeight(x, z));
  }
  for (let k = 0; k < RINGS; k++) for (let i = 0; i < SEG; i++) {
    const a = k * SEG + i, b = k * SEG + ((i + 1) % SEG), c = a + SEG, d = b + SEG;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('depth', new THREE.Float32BufferAttribute(dep, 1));
  g.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: U.time, uDay: U.dayLight, uSunDir: U.sunDir, uSunCol: U.sunCol, uSky: U.skyCol, uZenith: U.zenithCol, ...fogU() },
    vertexShader: LAG_VS, fragmentShader: LAG_FS, transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide,
  });
  const m = new THREE.Mesh(g, mat);
  m.name = 'env-lagoon'; m.matrixAutoUpdate = false; m.renderOrder = 2;
  return m;
}

const FALL_VS = /* glsl */`
uniform float uTime;
attribute vec4 fuv;
varying vec4 vUv;
#include <fog_pars_vertex>
void main() {
  vUv = fuv;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const FALL_FS = /* glsl */`
uniform float uTime, uDay, uNight;
uniform vec3 uSky;
varying vec4 vUv;
#include <fog_pars_fragment>
void main() {
  float u = vUv.x, v = vUv.y;                       // v in metres along the fall
  float s1 = sin(u * 26.0 + 1.8 * sin(v * 0.33 - uTime * 1.6));
  float s2 = sin(v * 1.1 - uTime * 7.0 + u * 11.0);
  float s3 = sin(v * 0.47 - uTime * 4.2 + u * 37.0);
  float streak = 0.62 + 0.2 * s1 + 0.1 * s2 + 0.08 * s3;
  vec3 col = mix(vec3(0.5, 0.8, 1.0), vec3(1.0), streak) * (0.35 + 0.8 * uDay) + vec3(0.1, 0.35, 0.5) * uNight * 0.5;
  col = mix(col, uSky, 0.08);
  vec3 brook = mix(vec3(0.10, 0.62, 0.70), vec3(0.75, 0.97, 1.0), smoothstep(0.62, 0.95, streak)) * (0.3 + 0.7 * uDay);
  col = mix(col, brook, vUv.w);
  float a = mix(0.55 + 0.45 * streak, 0.8, vUv.w) * vUv.z * smoothstep(0.0, 0.1, u) * smoothstep(1.0, 0.9, u);
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

// falls: [{x,y,z, ang (direction the water leaves, radians in XZ), width}]
export function createWaterfalls(falls, streams = []) {
  const pos = [], uv = [], idx = [];
  const SEG = 16, COLS = 4;
  for (const f of falls) {
    const base = pos.length / 3, dx = Math.cos(f.ang), dz = Math.sin(f.ang), tx = -dz, tz = dx;
    for (let j = 0; j <= SEG; j++) {
      const tt = (j / SEG) * 3.1, out = 2.2 * tt, drop = 4.9 * tt * tt, w = f.width * (1 + 0.12 * tt);
      for (let c = 0; c < COLS; c++) {
        const cu = c / (COLS - 1), a = (cu - 0.5) * Math.PI * 0.9;            // arc cross-section, bulging outward
        const lx = Math.sin(a) * w * 0.5, lo = Math.cos(a) * w * 0.28 - w * 0.2;
        pos.push(f.x + dx * (out + lo) + tx * lx, f.y - drop, f.z + dz * (out + lo) + tz * lx);
        uv.push(cu, drop + out, smooth(1.0, 0.5, j / SEG) * (f.noFadeIn || j > 0 ? 1 : 0), 0);
      }
    }
    for (let j = 0; j < SEG; j++) for (let c = 0; c < COLS - 1; c++) {
      const a = base + j * COLS + c, b = a + 1, d = a + COLS, e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
  }
  for (const st of streams) {       // flat ribbons following a polyline (brooks)
    const base = pos.length / 3, P = st.points, hw = st.width / 2; let dist = 0;
    for (let i = 0; i < P.length; i++) {
      const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)];
      let tx = b.x - a.x, tz = b.z - a.z; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      if (i > 0) dist += Math.hypot(P[i].x - P[i - 1].x, P[i].z - P[i - 1].z);
      const fade = smooth(0, 3, dist) * 0.9;
      pos.push(P[i].x - tz * hw, P[i].y, P[i].z + tx * hw, P[i].x + tz * hw, P[i].y, P[i].z - tx * hw);
      uv.push(0, dist * 3, fade, 1, 1, dist * 3, fade, 1);
      if (i < P.length - 1) { const k = base + i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('fuv', new THREE.Float32BufferAttribute(uv, 4));
  g.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: U.time, uDay: U.dayLight, uNight: U.night, uSky: U.skyCol, ...fogU() },
    vertexShader: FALL_VS, fragmentShader: FALL_FS, transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide,
  });
  const m = new THREE.Mesh(g, mat);
  m.name = 'env-waterfalls'; m.matrixAutoUpdate = false; m.renderOrder = 3;
  return m;
}
