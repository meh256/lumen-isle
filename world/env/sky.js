// world/env/sky.js — sky dome, sun/moon, stars, aurora, day/night cycle, lights, fog, exposure.
import * as THREE from 'three';
import { C, U, rng, smooth, lerp } from './util.js';

const DAY_SECONDS = 360;
const NIGHT_START = 0.78, NIGHT_END = 0.22;

// t, zenith, horizon(=fog), key light colour, key intensity, hemi sky, hemi ground, hemi intensity, exposure, unlit brightness
const key = (t, top, hor, sun, sunI, hs, hg, hI, exp, amb) => ({ t, top: C(top), hor: C(hor), sun: C(sun), sunI, hs: C(hs), hg: C(hg), hI, exp, amb });
const KEYS = [
  key(0.000, 0x050a22, 0x18275a, 0xa8c0ff, 1.6, 0x4a66c0, 0x38447e, 2.2, 1.0, 0.34),
  key(0.200, 0x060c26, 0x1c2b60, 0xa8c0ff, 1.5, 0x4a66c0, 0x38447e, 2.2, 1.0, 0.34),
  key(0.225, 0x1a2458, 0x8a4a7c, 0xffa080, 0.0, 0x6a66b0, 0x3c3050, 2.0, 1.0, 0.45),
  key(0.262, 0x3f6fc4, 0xffb088, 0xffb48a, 2.3, 0xb0bcea, 0x8a7060, 2.2, 1.0, 0.75),
  key(0.340, 0x3a86e0, 0xbfe0f5, 0xfff0d6, 3.0, 0xb8d4ff, 0x7b8a62, 2.0, 1.0, 0.95),
  key(0.500, 0x2f7fe6, 0xc8e6fa, 0xfffaf0, 3.1, 0xc0dcff, 0x84946a, 2.0, 1.0, 1.0),
  key(0.640, 0x3b80d8, 0xf0dcbc, 0xffe8be, 3.1, 0xbccdf4, 0x8a8a66, 2.0, 1.0, 0.97),
  key(0.720, 0x4a6ec4, 0xffb46a, 0xffae5c, 3.3, 0xc0b0e0, 0x9a7458, 2.3, 1.0, 0.88),
  key(0.750, 0x35398a, 0xff7848, 0xff8850, 2.1, 0xa088c8, 0x7a4c50, 2.1, 1.0, 0.7),
  key(0.775, 0x1a2060, 0xa8467a, 0xff6a50, 0.0, 0x6a60b0, 0x3c3050, 2.0, 1.0, 0.48),
  key(0.815, 0x070d2a, 0x22306a, 0xa8c0ff, 1.3, 0x4a66c0, 0x38447e, 2.2, 1.0, 0.36),
  key(1.000, 0x050a22, 0x18275a, 0xa8c0ff, 1.6, 0x4a66c0, 0x38447e, 2.2, 1.0, 0.34),
];

const SKY_VS = /* glsl */`
varying vec3 vDir;
void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const SKY_FS = /* glsl */`
uniform vec3 uTop, uHorizon, uSunDir, uMoonDir, uSunCol, uGlowCol;
uniform float uSunVis, uMoonVis;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = mix(uHorizon, uTop, pow(clamp(h, 0.0, 1.0), 0.5));
  float sd = max(dot(d, uSunDir), 0.0);
  float hz = 1.0 - clamp(abs(h) * 2.0, 0.0, 1.0);
  float above = smoothstep(-0.05, 0.0, h);
  col += uGlowCol * (pow(sd, 5.0) * 0.45 * hz + pow(sd, 48.0) * 0.4) * uSunVis;
  float disc = smoothstep(0.99905, 0.99935, sd) * above * uSunVis;
  col = mix(col, uSunCol, disc);
  col += uSunCol * pow(sd, 700.0) * 0.5 * uSunVis * above;
  float md = max(dot(d, uMoonDir), 0.0);
  float moon = smoothstep(0.99925, 0.99945, md);
  float bite = smoothstep(0.99935, 0.9996, dot(d, normalize(uMoonDir + vec3(0.016, 0.010, 0.006))));
  col += (vec3(1.0, 0.97, 0.88) * moon * (1.0 - 0.92 * bite) + vec3(0.35, 0.45, 0.8) * pow(md, 220.0) * 0.35) * uMoonVis * above;
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

const STAR_VS = /* glsl */`
uniform float uTime, uScale;
attribute float aSize, aPhase;
varying float vA;
varying vec3 vC;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  float tw = 0.72 + 0.28 * sin(uTime * (1.5 + aPhase * 0.4) + aPhase * 20.0);
  vA = tw * smoothstep(0.0, 0.16, (wp.y - cameraPosition.y) / 1300.0);
  vC = color;
  gl_PointSize = aSize * uScale;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const STAR_FS = /* glsl */`
uniform float uNight;
varying float vA; varying vec3 vC;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.08, d) * vA * uNight;
  gl_FragColor = vec4(vC * a, 1.0);
  #include <colorspace_fragment>
}`;

const AUR_VS = /* glsl */`
uniform float uTime;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec3 p = position;
  float w = sin(uv.x * 9.0 + uTime * 0.21) * 22.0 + sin(uv.x * 23.0 - uTime * 0.33) * 9.0;
  p.xz += normalize(p.xz) * w * (0.4 + uv.y);
  p.y += sin(uv.x * 6.0 + uTime * 0.17) * 14.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const AUR_FS = /* glsl */`
uniform float uTime, uNight, uSeed;
varying vec2 vUv;
void main() {
  float u = vUv.x, v = vUv.y;
  float rays = 0.55 + 0.45 * sin(u * 120.0 + sin(u * 11.0 + uTime * 0.3 + uSeed) * 5.0 + uTime * 0.6);
  rays *= 0.62 + 0.38 * sin(u * 31.0 - uTime * 0.27 + uSeed * 3.0);
  float prof = pow(1.0 - v, 1.7) * smoothstep(0.0, 0.3, v) * 1.6;
  float ends = smoothstep(0.0, 0.15, u) * smoothstep(1.0, 0.85, u);
  float pulse = 0.75 + 0.25 * sin(uTime * 0.4 + uSeed * 2.0 + u * 4.0);
  vec3 col = mix(vec3(0.15, 1.0, 0.55), vec3(0.2, 0.75, 1.0), smoothstep(0.0, 0.45, v));
  col = mix(col, vec3(0.75, 0.3, 1.0), smoothstep(0.3, 0.95, v));
  float a = (0.25 + 0.75 * rays) * prof * ends * pulse * smoothstep(0.45, 1.0, uNight);
  gl_FragColor = vec4(col * a * 0.6, 1.0);
  #include <colorspace_fragment>
}`;

export function createSky(ctx) {
  const { scene, renderer, params } = ctx;
  const root = new THREE.Group(); root.name = 'env-sky'; scene.add(root);

  // ---- dome
  const skyU = {
    uTop: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() },
    uSunDir: U.sunDir, uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
    uSunCol: { value: new THREE.Color() }, uGlowCol: { value: new THREE.Color() },
    uSunVis: { value: 1 }, uMoonVis: { value: 0 },
  };
  const dome = new THREE.Mesh(new THREE.IcosahedronGeometry(1500, 3),
    new THREE.ShaderMaterial({ uniforms: skyU, vertexShader: SKY_VS, fragmentShader: SKY_FS, side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false }));
  dome.renderOrder = 900; dome.frustumCulled = false; dome.name = 'env-skydome';
  root.add(dome);

  // ---- stars
  const rand = rng(99), NS = 1300;
  const sp = new Float32Array(NS * 3), sc = new Float32Array(NS * 3), ss = new Float32Array(NS), sph = new Float32Array(NS);
  for (let i = 0; i < NS; i++) {
    const y = rand() * 1.1 - 0.1, a = rand() * Math.PI * 2, rr = Math.sqrt(Math.max(0, 1 - y * y));
    sp[i * 3] = Math.cos(a) * rr * 1300; sp[i * 3 + 1] = y * 1300; sp[i * 3 + 2] = Math.sin(a) * rr * 1300;
    const big = rand() ** 6, tint = rand();
    ss[i] = 1.6 + big * 3.4 + rand() * 0.8; sph[i] = rand() * 6.28;
    const b = 0.55 + 0.45 * rand();
    sc[i * 3] = b * (tint < 0.2 ? 1.0 : 0.82); sc[i * 3 + 1] = b * 0.88; sc[i * 3 + 2] = b * (tint > 0.75 ? 0.75 : 1.0);
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(sp, 3)); sg.setAttribute('color', new THREE.BufferAttribute(sc, 3));
  sg.setAttribute('aSize', new THREE.BufferAttribute(ss, 1)); sg.setAttribute('aPhase', new THREE.BufferAttribute(sph, 1));
  const starU = { uTime: U.time, uNight: U.night, uScale: { value: 1 } };
  const stars = new THREE.Points(sg, new THREE.ShaderMaterial({
    uniforms: starU, vertexShader: STAR_VS, fragmentShader: STAR_FS, vertexColors: true,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false }));
  stars.frustumCulled = false; stars.name = 'env-stars'; stars.renderOrder = 901;
  root.add(stars);

  // ---- aurora: three wavy curtains in the northern (−Z) sky
  const auroras = [];
  const mkAurora = (phi0, span, rad, y0, hgt, seed) => {
    const SEG = 72, pos = [], uv = [], idx = [];
    for (let i = 0; i <= SEG; i++) {
      const u = i / SEG, phi = phi0 + (u - 0.5) * span, r = rad + 70 * Math.sin(u * 7 + seed);
      const x = Math.sin(phi) * r, z = -Math.cos(phi) * r, yb = y0 + 40 * Math.sin(u * 5 + seed * 2);
      pos.push(x, yb, z, x * 0.94, yb + hgt, z * 0.94); uv.push(u, 0, u, 1);
      if (i < SEG) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { uTime: U.time, uNight: U.night, uSeed: { value: seed } }, vertexShader: AUR_VS, fragmentShader: AUR_FS,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false, toneMapped: false }));
    m.frustumCulled = false; m.renderOrder = 902; m.name = 'env-aurora'; root.add(m); auroras.push(m);
  };
  mkAurora(-0.55, 1.9, 620, 150, 300, 1.0);
  mkAurora(0.5, 1.5, 760, 230, 340, 4.2);
  mkAurora(-1.9, 1.3, 700, 190, 280, 7.7);

  // ---- lights + fog
  const sun = new THREE.DirectionalLight(0xffffff, 3); sun.name = 'env-sun';
  const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1.5); hemi.name = 'env-hemi';
  scene.add(sun, sun.target, hemi);
  scene.fog = new THREE.FogExp2(0xffffff, 0.0028);
  scene.background = null;

  // ---- time
  let time = 0.72, target = null, wasNight = null;
  const frozen = params.has('freeze');
  if (params.has('time')) { const v = parseFloat(params.get('time')); if (isFinite(v)) time = ((v % 1) + 1) % 1; }
  const RISE = new THREE.Vector3(0.45, 0, 0.89).normalize(), SIDE = new THREE.Vector3(0.89, 0, -0.45).normalize();
  const MSIDE = new THREE.Vector3(0.72, 0, -0.69).normalize();
  const moonDir = skyU.uMoonDir.value, sunDir = U.sunDir.value;
  const lightDir = new THREE.Vector3();
  const DISC_LOW = C(0xff6a30), DISC_HIGH = C(0xfff2cf);
  const isNightAt = (t) => t > NIGHT_START || t < NIGHT_END;

  function apply() {
    const a = (time - 0.25) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
    sunDir.set(RISE.x * ca + SIDE.x * 0.3 * sa, 0.92 * sa, RISE.z * ca + SIDE.z * 0.3 * sa).normalize();
    moonDir.set(-RISE.x * ca * 0.75 - MSIDE.x * 0.85 * sa, -0.6 * sa + 0.06, -RISE.z * ca * 0.75 - MSIDE.z * 0.85 * sa).normalize();
    const elev = sunDir.y;
    // keyframes
    let i = 0; while (i < KEYS.length - 2 && KEYS[i + 1].t <= time) i++;
    const k0 = KEYS[i], k1 = KEYS[i + 1], f = smooth(k0.t, k1.t, time);
    skyU.uTop.value.copy(k0.top).lerp(k1.top, f);
    skyU.uHorizon.value.copy(k0.hor).lerp(k1.hor, f);
    U.skyCol.value.copy(skyU.uHorizon.value); U.zenithCol.value.copy(skyU.uTop.value);
    sun.color.copy(k0.sun).lerp(k1.sun, f); sun.intensity = lerp(k0.sunI, k1.sunI, f);
    hemi.color.copy(k0.hs).lerp(k1.hs, f); hemi.groundColor.copy(k0.hg).lerp(k1.hg, f); hemi.intensity = lerp(k0.hI, k1.hI, f);
    scene.fog.color.copy(skyU.uHorizon.value);
    renderer.toneMappingExposure = lerp(k0.exp, k1.exp, f);
    U.dayLight.value = lerp(k0.amb, k1.amb, f);
    const moonKey = time >= 0.775 || time < 0.225;
    lightDir.copy(moonKey ? moonDir : sunDir);
    if (lightDir.y < 0.12) { lightDir.y = 0.12; lightDir.normalize(); }
    sun.position.copy(lightDir).multiplyScalar(200); sun.target.position.set(0, 0, 0);
    U.sunCol.value.copy(sun.color).multiplyScalar(moonKey ? 0.35 : 1.0);
    // sky extras
    skyU.uSunVis.value = smooth(-0.1, -0.01, elev);
    skyU.uSunCol.value.copy(DISC_LOW).lerp(DISC_HIGH, smooth(0.0, 0.45, elev));
    skyU.uGlowCol.value.copy(skyU.uSunCol.value).multiplyScalar(0.55 + 0.45 * smooth(0.5, 0.0, elev));
    const night = smooth(0.0, -0.3, elev);
    U.night.value = night;
    skyU.uMoonVis.value = smooth(0.15, 0.7, night);
    stars.visible = night > 0.01;
    for (const m of auroras) m.visible = night > 0.45;
  }

  const api = {
    timeOfDay: () => time,
    setTime(v) { if (typeof v === 'number' && isFinite(v)) target = ((v % 1) + 1) % 1; },
    sunDirection: sunDir,
    moonDirection: moonDir,
    isNight: () => isNightAt(time),
    nightFactor: () => U.night.value,
    dayLength: DAY_SECONDS,
  };
  ctx.on('set-time', (d) => api.setTime(typeof d === 'number' ? d : (d?.time ?? d?.value ?? parseFloat(d))));

  const camPos = new THREE.Vector3();
  function update(dt) {
    if (target !== null) {
      const d = ((target - time + 1.5) % 1) - 0.5, step = Math.sign(d) * Math.min(Math.abs(d), dt * 0.3);
      time = (time + step + 1) % 1;
      if (Math.abs(d) < 1e-4) target = null;
    } else if (!frozen) {
      time = (time + (dt / DAY_SECONDS) * (isNightAt(time) ? 1.35 : 0.85)) % 1;
    }
    apply();
    const n = isNightAt(time);
    if (wasNight !== null && n !== wasNight) ctx.emit(n ? 'nightfall' : 'daybreak', { time });
    wasNight = n;
    ctx.camera.getWorldPosition(camPos);
    root.position.copy(camPos);
    stars.rotation.z = time * 0.6; stars.rotation.x = 0.35;
    starU.uScale.value = ctx.isXR() ? 2.2 : Math.max(1, renderer.domElement.height / 720);
  }
  apply(); wasNight = isNightAt(time);
  return { api, update, sun, hemi };
}
