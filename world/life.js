// world/life.js — OWNER: audio+life agent. See CONTRACT.md.
// Creatures of Lumen Isle: birds (boids), lagoon fish, butterflies (day), fireflies (night) and Lumi,
// a small glowing fox-spirit that keeps the player company.
// 10 draw calls total; every animation that can live in a vertex shader does. No per-frame allocations.
//
// Service `life`: { attractTo(position|null), wisp: Object3D, counts }
// Events consumed: splash, note, grab, release, nightfall, daybreak, xrstart, service.

import { createSkyLife } from './life/skylife.js';

export async function init(ctx) {
  const { THREE, scene, camera, renderer } = ctx;
  if (ctx.params?.has('nolife')) { ctx.provide('life', { attractTo() {} }); return; }

  const rand = Math.random;
  const rr = (a, b) => a + rand() * (b - a);
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const TAU = Math.PI * 2;

  // ───────────────────────── world queries (all defensive) ─────────────────────────
  const LAG = { x: 0, z: -25, r: 11 };
  let terrain = ctx.get('terrain') || null;
  function groundY(x, z) {
    if (!terrain || !terrain.getHeight) return 0;
    let h = 0;
    try { h = terrain.getHeight(x, z); } catch (e) { h = 0; }
    return Number.isFinite(h) ? h : 0;
  }
  function waterY() { return terrain && Number.isFinite(terrain.waterLevel) ? terrain.waterLevel : -0.4; }
  function isWater(x, z) {
    if (!terrain || !terrain.isWater) return Math.hypot(x - LAG.x, z - LAG.z) < LAG.r;
    try { return !!terrain.isWater(x, z); } catch (e) { return false; }
  }
  function readLagoon() {
    const l = terrain && (terrain.lagoon || terrain.lagoonCenter);
    if (!l) return;
    const x = l.x ?? l.center?.x, z = l.z ?? l.center?.z, r = l.radius ?? l.r;
    if (Number.isFinite(x) && Number.isFinite(z)) { LAG.x = x; LAG.z = z; }
    if (Number.isFinite(r) && r > 2) LAG.r = r;
  }
  readLagoon();

  // 1 = full day, 0 = deep night
  let day = 1;
  function computeDay() {
    const sky = ctx.get('sky');
    if (!sky || typeof sky.timeOfDay !== 'function') return 1;
    let t = 0.6;
    try { t = sky.timeOfDay(); } catch (e) { return 1; }
    const h = Math.sin((t - 0.25) * TAU);
    const k = clamp((h + 0.12) / 0.3, 0, 1);
    return k * k * (3 - 2 * k);
  }
  const audio = () => ctx.get('audio');
  function sfx(name, position, volume, pitch, refDistance) {
    const a = audio();
    if (a && a.play) { try { a.play(name, { position, volume, pitch, refDistance }); } catch (e) { /* ignore */ } }
  }

  // head pose straight from the camera world matrix (valid in XR and on desktop)
  const head = new THREE.Vector3(0, 1.6, 6);
  const headFwd = new THREE.Vector3(0, 0, -1);      // flattened, smoothed
  function readHead(dt) {
    const e = camera.matrixWorld.elements;
    head.set(e[12], e[13], e[14]);
    let fx = -e[8], fz = -e[10];
    const l = Math.hypot(fx, fz);
    if (l > 0.2) {
      fx /= l; fz /= l;
      const k = Math.min(1, dt * 1.6);
      headFwd.x += (fx - headFwd.x) * k; headFwd.z += (fz - headFwd.z) * k;
      const l2 = Math.hypot(headFwd.x, headFwd.z) || 1;
      headFwd.x /= l2; headFwd.z /= l2;
    }
  }

  // ───────────────────────── attraction ─────────────────────────
  const attract = new THREE.Vector3();
  let attractT = 0;
  function attractTo(p) {
    if (!p || !Number.isFinite(p.x)) { attractT = 0; return; }
    if (attractT <= 0) birdSwoopCue = true;
    attract.set(p.x, p.y || 0, p.z);
    attractT = 7;
  }
  let birdSwoopCue = false;
  let skyLife = null;

  // write a basis + position + uniform scale into an instanceMatrix array
  function setMat(a, o, rx, ry, rz, ux, uy, uz, fx, fy, fz, px, py, pz, s) {
    a[o] = rx * s; a[o + 1] = ry * s; a[o + 2] = rz * s; a[o + 3] = 0;
    a[o + 4] = ux * s; a[o + 5] = uy * s; a[o + 6] = uz * s; a[o + 7] = 0;
    a[o + 8] = fx * s; a[o + 9] = fy * s; a[o + 10] = fz * s; a[o + 11] = 0;
    a[o + 12] = px; a[o + 13] = py; a[o + 14] = pz; a[o + 15] = 1;
  }
  // heading (forward f, world up) -> matrix, with roll about the forward axis
  function setHeadingMat(a, o, fx, fy, fz, roll, px, py, pz, s) {
    let l = Math.hypot(fx, fy, fz);
    if (l < 1e-5) { fx = 0; fy = 0; fz = 1; l = 1; }
    fx /= l; fy /= l; fz /= l;
    // right = up × f
    let rx = fz, rz = -fx; const rl = Math.hypot(rx, rz) || 1; rx /= rl; rz /= rl;
    // up' = f × right
    const ux = fy * rz, uy = fz * rx - fx * rz, uz = -fy * rx;
    const c = Math.cos(roll), sn = Math.sin(roll);
    setMat(a, o,
      rx * c + ux * sn, uy * sn, rz * c + uz * sn,
      -rx * sn + ux * c, uy * c, -rz * sn + uz * c,
      fx, fy, fz, px, py, pz, s);
  }

  const FOG_UNIFORMS = THREE.UniformsLib.fog;

  // ═════════════════════════ BIRDS ═════════════════════════
  const NB = 36;
  const bP = new Float32Array(NB * 3), bV = new Float32Array(NB * 3), bRoll = new Float32Array(NB), bSize = new Float32Array(NB);
  let birds, birdMat;
  {
    const pos = [], wing = [], col = [];
    const tri = (a, b, c, wa, wb, wc, ca, cb, cc) => {
      pos.push(...a, ...b, ...c); wing.push(wa, wb, wc); col.push(...ca, ...cb, ...cc);
    };
    const cream = [1.0, 0.96, 0.88], belly = [0.82, 0.8, 0.78], tip = [0.32, 0.36, 0.46], beak = [1.0, 0.7, 0.25];
    // body: slim octahedron, nose +Z
    const N = [0, 0, 0.34], T = [0, 0, -0.26], U = [0, 0.06, 0.04], D = [0, -0.055, 0.04], Lf = [-0.06, 0, 0.04], Rt = [0.06, 0, 0.04];
    tri(N, U, Rt, 0, 0, 0, beak, cream, cream); tri(N, Lf, U, 0, 0, 0, beak, cream, cream);
    tri(N, Rt, D, 0, 0, 0, beak, cream, belly); tri(N, D, Lf, 0, 0, 0, beak, belly, cream);
    tri(T, Rt, U, 0, 0, 0, cream, cream, cream); tri(T, U, Lf, 0, 0, 0, cream, cream, cream);
    tri(T, D, Rt, 0, 0, 0, cream, belly, cream); tri(T, Lf, D, 0, 0, 0, cream, cream, belly);
    // tail fan
    tri([0, 0.01, -0.2], [0.09, 0.01, -0.42], [-0.09, 0.01, -0.42], 0, 0, 0, cream, tip, tip);
    // wings (aWing = signed span fraction; the shader flaps by it)
    for (const s of [1, -1]) {
      const a = [0.04 * s, 0.02, 0.14], b = [0.04 * s, 0.02, -0.1], c = [0.42 * s, 0.02, 0.1], d = [0.42 * s, 0.02, -0.12], e = [0.86 * s, 0.02, -0.14];
      tri(a, c, b, 0, 0.5 * s, 0, cream, cream, cream);
      tri(b, c, d, 0, 0.5 * s, 0.5 * s, cream, cream, belly);
      tri(c, e, d, 0.5 * s, 1 * s, 0.5 * s, cream, tip, belly);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aWing', new THREE.Float32BufferAttribute(wing, 1));
    g.setAttribute('aCol', new THREE.Float32BufferAttribute(col, 3));
    const phase = new Float32Array(NB);
    for (let i = 0; i < NB; i++) phase[i] = rand() * 40;
    g.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phase, 1));
    birdMat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([FOG_UNIFORMS, { uTime: { value: 0 }, uTint: { value: new THREE.Color(1, 1, 1) } }]),
      fog: true, side: THREE.DoubleSide,
      vertexShader: /* glsl */`
        attribute float aWing; attribute vec3 aCol; attribute float aPhase;
        uniform float uTime; varying vec3 vCol;
        #include <fog_pars_vertex>
        void main() {
          vec3 p = position;
          float w = abs(aWing);
          float glide = smoothstep(-0.35, 0.45, sin(uTime * 0.43 + aPhase * 1.7));   // flap bursts, then glide
          float th = uTime * 10.5 + aPhase;
          float flap = sin(th - w * 0.9) * (0.12 + 0.88 * glide) + 0.28 * (1.0 - glide);
          p.y += flap * w * 0.42;
          p.x *= 1.0 - 0.1 * w * abs(flap);
          p.y += sin(th + 1.6) * 0.02 * glide * (1.0 - w);                            // body bobs against the wings
          vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          vCol = aCol * (0.82 + 0.18 * sign(flap) * w);
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 uTint; varying vec3 vCol;
        #include <common>
        #include <fog_pars_fragment>
        void main() {
          gl_FragColor = vec4(vCol * uTint, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    birds = new THREE.InstancedMesh(g, birdMat, NB);
    birds.name = 'life-birds'; birds.frustumCulled = false;
    birds.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < NB; i++) {
      const a = rand() * TAU, r = i % 2 ? 40 : 27;
      bP[i * 3] = Math.cos(a) * r + rr(-4, 4); bP[i * 3 + 1] = rr(15, 26); bP[i * 3 + 2] = Math.sin(a) * r + rr(-4, 4);
      bV[i * 3] = -Math.sin(a) * 7; bV[i * 3 + 2] = Math.cos(a) * 7;
      bSize[i] = rr(0.85, 1.25);
    }
    scene.add(birds);
  }
  let nextBirdCall = 4;
  function updateBirds(dt, t) {
    const m = birds.instanceMatrix.array;
    const cxw = 5 * Math.sin(t * 0.05), czw = -8 + 6 * Math.cos(t * 0.041);
    const att = attractT > 0;
    for (let i = 0; i < NB; i++) {
      const o = i * 3;
      const x = bP[o], y = bP[o + 1], z = bP[o + 2];
      let vx = bV[o], vy = bV[o + 1], vz = bV[o + 2];
      let sx = 0, sy = 0, sz = 0, ax = 0, ay = 0, az = 0, cx = 0, cy = 0, cz = 0, n = 0;
      for (let j = 0; j < NB; j++) {
        if (j === i) continue;
        const q = j * 3;
        const dx = bP[q] - x, dy = bP[q + 1] - y, dz = bP[q + 2] - z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < 90) {
          n++; cx += dx; cy += dy; cz += dz; ax += bV[q]; ay += bV[q + 1]; az += bV[q + 2];
          if (d2 < 7) { const inv = 1 / (d2 + 0.15); sx -= dx * inv; sy -= dy * inv; sz -= dz * inv; }
        }
      }
      let fx = sx * 3.2, fy = sy * 3.2, fz = sz * 3.2;
      if (n) {
        const k = 1 / n;
        fx += cx * k * 0.14 + (ax * k - vx) * 0.22;
        fy += cy * k * 0.14 + (ay * k - vy) * 0.22;
        fz += cz * k * 0.14 + (az * k - vz) * 0.22;
      }
      let minS = 5.5, maxS = 10.5;
      if (att) {
        // swoop down to the point of interest and wheel around it
        const tx = attract.x - x, ty = attract.y + 2.2 + (i % 6) * 0.45 - y, tz = attract.z - z;
        const d = Math.hypot(tx, tz) || 1;
        const orbitR = 2.5 + (i % 5) * 0.7;
        const pull = d > orbitR ? 1 : -0.6;
        fx += (tx / d) * 7 * pull + (-tz / d) * 5;
        fz += (tz / d) * 7 * pull + (tx / d) * 5;
        fy += ty * 1.6 - vy * 1.2;
        minS = 4; maxS = d > 12 ? 14 : 7.5;
      } else {
        const R = i % 2 ? 40 : 27, hy = (i % 2 ? 25 : 17) + 3 * Math.sin(t * 0.21 + i);
        const px = x - cxw, pz = z - czw;
        const d = Math.hypot(px, pz) || 1;
        const cruise = 7.5 + (i % 3);
        fx += (px / d) * (R - d) * 0.3 + ((-pz / d) * cruise - vx) * 0.55;
        fz += (pz / d) * (R - d) * 0.3 + ((px / d) * cruise - vz) * 0.55;
        fy += (hy - y) * 0.45 - vy * 0.8;
      }
      // never dive into the ground
      if (y < 14) { const floor = groundY(x, z) + 2.2; if (y < floor + 2) fy += (floor + 2 - y) * 9; }
      vx += fx * dt; vy += fy * dt; vz += fz * dt;
      const sp = Math.hypot(vx, vy, vz) || 1;
      const lim = sp > maxS ? maxS / sp : sp < minS ? minS / sp : 1;
      vx *= lim; vy = clamp(vy * lim, -5, 5); vz *= lim;
      // bank into the turn: lateral force relative to heading
      const hl = Math.hypot(vx, vz) || 1;
      const lat = (fx * vz - fz * vx) / hl;
      bRoll[i] += (clamp(-lat * 0.09, -0.9, 0.9) - bRoll[i]) * Math.min(1, dt * 3);
      bV[o] = vx; bV[o + 1] = vy; bV[o + 2] = vz;
      const nx = x + vx * dt, ny = y + vy * dt, nz = z + vz * dt;
      bP[o] = nx; bP[o + 1] = ny; bP[o + 2] = nz;
      setHeadingMat(m, i * 16, vx, vy * 0.6, vz, bRoll[i], nx, ny, nz, bSize[i]);
    }
    birds.instanceMatrix.needsUpdate = true;
    birdMat.uniforms.uTime.value = t;
    // warm white by day, cool silhouettes at night
    const k = 0.2 + 0.8 * day;
    birdMat.uniforms.uTint.value.setRGB(k, 0.22 + 0.78 * day, 0.3 + 0.7 * day);
    // positional calls from the flock
    if (t > nextBirdCall) {
      nextBirdCall = t + rr(2.5, 7) / Math.max(0.2, day);
      if (day > 0.25) {
        const i = ((rand() * NB) | 0) * 3;
        _a.set(bP[i], bP[i + 1], bP[i + 2]);
        sfx('chirp', _a, rr(0.5, 0.9) * day, rr(0.8, 1.1), 11);
      }
    }
    if (birdSwoopCue) {
      birdSwoopCue = false;
      if (day > 0.25) { _a.set(bP[0], bP[1], bP[2]); sfx('chirp', _a, 0.9, 1.2, 14); }
    }
  }

  // ═════════════════════════ FISH ═════════════════════════
  const NF = 28;
  const fP = new Float32Array(NF * 3), fV = new Float32Array(NF * 3), fFlee = new Float32Array(NF), fFloor = new Float32Array(NF);
  const fDepth = new Float32Array(NF), fWander = new Float32Array(NF), fOut = new Uint8Array(NF), fSize = new Float32Array(NF);
  let fish, fishMat, fishPhase;
  {
    const pos = [], col = [];
    const tri = (a, b, c, k) => { pos.push(...a, ...b, ...c); col.push(k, k, k); };
    const N = [0, 0, 0.22], T = [0, 0, -0.15], U = [0, 0.08, 0.04], D = [0, -0.065, 0.04], Lf = [-0.058, 0, 0.04], Rt = [0.058, 0, 0.04];
    tri(N, U, Rt, 1); tri(N, Lf, U, 1); tri(N, Rt, D, 0.8); tri(N, D, Lf, 0.8);
    tri(T, Rt, U, 1); tri(T, U, Lf, 1); tri(T, D, Rt, 0.8); tri(T, Lf, D, 0.8);
    tri([0, 0, -0.12], [0, 0.07, -0.27], [0, -0.03, -0.22], 1.35); tri([0, 0, -0.12], [0, -0.03, -0.22], [0, -0.07, -0.27], 1.2);
    tri([0.01, -0.01, 0.06], [0.11, -0.03, -0.02], [0.03, -0.01, -0.02], 1.25); tri([-0.01, -0.01, 0.06], [-0.03, -0.01, -0.02], [-0.11, -0.03, -0.02], 1.25);   // pectoral fins        // tail fin (brighter, translucent feel)
    tri([0, 0.06, 0.07], [0, 0.11, -0.03], [0, 0.055, -0.06], 1.3);      // dorsal fin
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aShade', new THREE.Float32BufferAttribute(col, 1));
    fishPhase = new THREE.InstancedBufferAttribute(new Float32Array(NF), 1);
    fishPhase.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aPhase', fishPhase);
    const colors = new Float32Array(NF * 3);
    const palette = [[1.0, 0.36, 0.06], [1.0, 0.68, 0.1], [1.0, 0.95, 0.88], [0.95, 0.18, 0.12], [0.3, 0.95, 1.0], [0.7, 0.5, 1.0]];
    for (let i = 0; i < NF; i++) {
      const c = palette[i % 5 === 4 ? 4 + ((rand() * 2) | 0) : (rand() * 4) | 0];
      colors[i * 3] = c[0]; colors[i * 3 + 1] = c[1]; colors[i * 3 + 2] = c[2];
    }
    g.setAttribute('aColor', new THREE.InstancedBufferAttribute(colors, 3));
    fishMat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([FOG_UNIFORMS, { uGlow: { value: 1 }, uWater: { value: -0.35 }, uDeep: { value: new THREE.Color(0.05, 0.4, 0.5) } }]),
      fog: true, side: THREE.DoubleSide, transparent: true,   // transparent only so it sorts after the lagoon surface
      vertexShader: /* glsl */`
        attribute float aShade; attribute float aPhase; attribute vec3 aColor;
        uniform float uGlow; uniform float uWater; uniform vec3 uDeep;
        varying vec3 vCol;
        #include <fog_pars_vertex>
        void main() {
          vec3 p = position;
          float tail = smoothstep(0.16, -0.3, p.z);
          p.x += sin(aPhase - p.z * 9.0) * (0.012 + 0.07 * tail);
          vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0);
          vec4 mvPosition = viewMatrix * wp;
          gl_Position = projectionMatrix * mvPosition;
          // drawn after the water surface, so fake the water's absorption by depth below the surface
          float under = clamp((uWater - wp.y) * 0.7, 0.0, 0.8);
          vec3 c = aColor * aShade * uGlow * mix(vec3(1.0), vec3(0.5, 0.85, 0.95), under);
          vCol = mix(c, uDeep, under * 0.5);
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */`
        varying vec3 vCol;
        #include <common>
        #include <fog_pars_fragment>
        void main() {
          gl_FragColor = vec4(vCol, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    fish = new THREE.InstancedMesh(g, fishMat, NF);
    fish.name = 'life-fish'; fish.frustumCulled = false; fish.renderOrder = 2.5;
    fish.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(fish);
  }
  function seedFish() {
    for (let i = 0; i < NF; i++) {
      const a = rand() * TAU, r = Math.sqrt(rand()) * (LAG.r - 3);
      fP[i * 3] = LAG.x + Math.cos(a) * r; fP[i * 3 + 1] = waterY() - 0.5; fP[i * 3 + 2] = LAG.z + Math.sin(a) * r;
      const h = rand() * TAU;
      fV[i * 3] = Math.cos(h) * 0.4; fV[i * 3 + 2] = Math.sin(h) * 0.4;
      fDepth[i] = rand(); fWander[i] = rand() * TAU; fSize[i] = rr(0.8, 1.5); fFloor[i] = -100;
    }
  }
  seedFish();
  const school = [0, 0, 0, 0, 0, 0, 0, 0];     // per school: cx, cz, vx, vz
  let frameNo = 0, jumpI = -1, jumpU = 0, nextJump = 12, jumpDX = 0, jumpDZ = 0;
  function updateFish(dt, t) {
    const m = fish.instanceMatrix.array, ph = fishPhase.array;
    const wl = waterY();
    for (let s = 0; s < 8; s++) school[s] = 0;
    for (let i = 0; i < NF; i++) { const s = (i & 1) * 4, o = i * 3; school[s] += fP[o]; school[s + 1] += fP[o + 2]; school[s + 2] += fV[o]; school[s + 3] += fV[o + 2]; }
    for (let s = 0; s < 8; s++) school[s] /= NF / 2;
    const att = attractT > 0 && Math.hypot(attract.x - LAG.x, attract.z - LAG.z) < LAG.r + 9;
    const R = LAG.r - 1.6;
    for (let i = 0; i < NF; i++) {
      const o = i * 3, s = (i & 1) * 4;
      let x = fP[o], y = fP[o + 1], z = fP[o + 2], vx = fV[o], vz = fV[o + 2];
      if (i === jumpI) {
        // a leap: ballistic arc out of the water and back
        const u0 = jumpU; jumpU += dt / 0.85;
        x += jumpDX * 1.9 * dt; z += jumpDZ * 1.9 * dt;
        const yy = wl - 0.12 + Math.sin(Math.PI * Math.min(1, jumpU)) * 0.8;
        const vyv = Math.cos(Math.PI * Math.min(1, jumpU)) * 2.4;
        fP[o] = x; fP[o + 1] = yy; fP[o + 2] = z;
        ph[i] += dt * 22;
        setHeadingMat(m, i * 16, jumpDX * 1.9, vyv, jumpDZ * 1.9, 0, x, yy, z, fSize[i]);
        if (u0 < 0.12 && jumpU >= 0.12) { _a.set(x, wl, z); sfx('splash', _a, 0.22, 1.7, 3); }
        if (jumpU >= 1) { _a.set(x, wl, z); sfx('splash', _a, 0.3, 1.5, 3); jumpI = -1; fV[o] = jumpDX * 1.2; fV[o + 2] = jumpDZ * 1.2; }
        continue;
      }
      fWander[i] += (rand() - 0.5) * dt * 3;
      let ax = Math.cos(fWander[i]) * 0.35, az = Math.sin(fWander[i]) * 0.35;
      ax += (school[s] - x) * 0.22 + (school[s + 2] - vx) * 0.35;
      az += (school[s + 1] - z) * 0.22 + (school[s + 3] - vz) * 0.35;
      for (let j = 0; j < NF; j++) {
        if (j === i) continue;
        const dx = fP[j * 3] - x, dz = fP[j * 3 + 2] - z, d2 = dx * dx + dz * dz;
        if (d2 < 0.36) { const inv = 0.35 / (d2 + 0.02); ax -= dx * inv; az -= dz * inv; }
      }
      const cx = x - LAG.x, cz = z - LAG.z, cd = Math.hypot(cx, cz) || 1;
      if (cd > R) { const k = (cd - R) * 2.5 + 0.5; ax -= (cx / cd) * k; az -= (cz / cd) * k; }
      if (((frameNo + i) & 7) === 0) {
        fFloor[i] = groundY(x, z) + 0.1;
        fOut[i] = (terrain && terrain.isWater && !isWater(x, z)) ? 1 : 0;
      }
      if (fOut[i] || fFloor[i] > wl - 0.12) { ax -= (cx / cd) * 3; az -= (cz / cd) * 3; }
      let maxS = 0.55 + (i % 4) * 0.08, surface = 0;
      if (att && fFlee[i] <= 0) {
        const tx = attract.x - x, tz = attract.z - z, d = Math.hypot(tx, tz) || 1;
        if (d > 0.9) { ax += (tx / d) * 1.6; az += (tz / d) * 1.6; } else { ax += (-tz / d) * 0.8; az += (tx / d) * 0.8; }
        maxS = 1.3; surface = 1;
      }
      if (fFlee[i] > 0) { fFlee[i] -= dt; maxS = 0.8 + 3.2 * clamp(fFlee[i] / 1.2, 0, 1); }
      vx += ax * dt; vz += az * dt;
      const sp = Math.hypot(vx, vz) || 1e-4;
      if (sp > maxS) { const k = 1 - Math.min(1, dt * 4) * (1 - maxS / sp); vx *= k; vz *= k; }
      else if (sp < 0.2) { vx *= 0.2 / sp; vz *= 0.2 / sp; }
      x += vx * dt; z += vz * dt;
      let ty = wl - 0.18 - fDepth[i] * 0.6 * (1 - surface * 0.85) + Math.sin(t * 0.6 + i) * 0.05;
      if (ty < fFloor[i]) ty = fFloor[i];
      if (ty > wl - 0.1) ty = wl - 0.1;
      const ny = y + (ty - y) * Math.min(1, dt * 1.5);
      fV[o] = vx; fV[o + 2] = vz;
      fP[o] = x; fP[o + 1] = ny; fP[o + 2] = z;
      ph[i] += dt * (3.5 + Math.hypot(vx, vz) * 9);
      if (ph[i] > 1000) ph[i] -= 1000;
      setHeadingMat(m, i * 16, vx, (ny - y) / Math.max(dt, 1e-3) * 0.5, vz, 0, x, ny, z, fSize[i]);
    }
    fish.instanceMatrix.needsUpdate = true;
    fishPhase.needsUpdate = true;
    fishMat.uniforms.uGlow.value = 0.6 + 0.4 * day + 0.5 * (1 - day);     // lit by day, softly luminous at night
    fishMat.uniforms.uWater.value = wl;
    fishMat.uniforms.uDeep.value.setRGB(0.05 * (0.25 + 0.75 * day), 0.4 * (0.25 + 0.75 * day), 0.5 * (0.3 + 0.7 * day));
    // now and then a fish leaps
    if (jumpI < 0 && t > nextJump) {
      nextJump = t + rr(9, 26);
      const i = (rand() * NF) | 0, o = i * 3;
      const sp = Math.hypot(fV[o], fV[o + 2]) || 1;
      const cd = Math.hypot(fP[o] - LAG.x, fP[o + 2] - LAG.z);
      if (fFlee[i] <= 0 && cd < R - 2.5 && fFloor[i] < waterY() - 0.3) { jumpI = i; jumpU = 0; jumpDX = fV[o] / sp; jumpDZ = fV[o + 2] / sp; }
    }
  }
  ctx.on('splash', (d) => {
    const p = d && (d.position || d);
    if (!p || !Number.isFinite(p.x)) return;
    for (let i = 0; i < NF; i++) {
      const o = i * 3, dx = fP[o] - p.x, dz = fP[o + 2] - p.z, dd = Math.hypot(dx, dz) || 0.01;
      if (dd < 7) {
        const k = 4.2 * (1 - dd / 9);
        fV[o] += (dx / dd) * k; fV[o + 2] += (dz / dd) * k;
        fFlee[i] = 1.2 + rand() * 0.6;
        fWander[i] = Math.atan2(dz, dx);
      }
    }
  });

  // ═════════════════════════ BUTTERFLIES ═════════════════════════
  const NBF = 22;
  const bfAnchor = new Float32Array(NBF * 3), bfHome = new Float32Array(NBF * 3), bfPrev = new Float32Array(NBF * 3), bfSeed = new Float32Array(NBF * 4);
  let bflies, bflyMat;
  {
    const pos = [], edge = [];
    const tri = (a, b, c, ea, eb, ec) => { pos.push(...a, ...b, ...c); edge.push(ea, eb, ec); };
    for (const s of [1, -1]) {
      // fore wing + hind wing, hinged on the body axis (z)
      tri([0, 0, 0.012], [0.1 * s, 0, 0.085], [0.11 * s, 0, 0.0], 0, 1, 1);
      tri([0, 0, 0.012], [0.11 * s, 0, 0.0], [0, 0, -0.02], 0, 1, 0);
      tri([0, 0, -0.012], [0.085 * s, 0, -0.02], [0.06 * s, 0, -0.09], 0, 1, 1);
      tri([0, 0, -0.012], [0.06 * s, 0, -0.09], [0, 0, -0.045], 0, 1, 0);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aEdge', new THREE.Float32BufferAttribute(edge, 1));
    const colors = new Float32Array(NBF * 3), phase = new Float32Array(NBF);
    const palette = [[1.0, 0.55, 0.12], [0.35, 0.7, 1.0], [1.0, 0.5, 0.75], [1.0, 0.9, 0.3], [0.95, 0.95, 1.0], [0.6, 1.0, 0.75]];
    for (let i = 0; i < NBF; i++) {
      const c = palette[(rand() * palette.length) | 0];
      colors[i * 3] = c[0]; colors[i * 3 + 1] = c[1]; colors[i * 3 + 2] = c[2];
      phase[i] = rand() * 30;
      bfSeed[i * 4] = rr(0.5, 1.1); bfSeed[i * 4 + 1] = rr(0.4, 0.9); bfSeed[i * 4 + 2] = rand() * TAU; bfSeed[i * 4 + 3] = rr(0.8, 1.3);
    }
    g.setAttribute('aColor', new THREE.InstancedBufferAttribute(colors, 3));
    g.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phase, 1));
    bflyMat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([FOG_UNIFORMS, { uTime: { value: 0 }, uVis: { value: 1 } }]),
      fog: true, side: THREE.DoubleSide,
      vertexShader: /* glsl */`
        attribute float aEdge; attribute float aPhase; attribute vec3 aColor;
        uniform float uTime; uniform float uVis; varying vec3 vCol;
        #include <fog_pars_vertex>
        void main() {
          vec3 p = position * uVis;
          float beat = sin(uTime * 17.0 + aPhase);
          float ang = 0.25 + 0.95 * (0.5 + 0.5 * beat);        // wings swing between nearly flat and nearly closed
          float w = abs(p.x);
          p.x = sign(p.x) * w * cos(ang);
          p.y += w * sin(ang);
          vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          vCol = aColor * (1.0 - 0.72 * aEdge * aEdge) * (0.85 + 0.15 * beat);
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */`
        varying vec3 vCol;
        #include <common>
        #include <fog_pars_fragment>
        void main() {
          gl_FragColor = vec4(vCol, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    bflies = new THREE.InstancedMesh(g, bflyMat, NBF);
    bflies.name = 'life-butterflies'; bflies.frustumCulled = false;
    bflies.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(bflies);
  }
  function seedButterflies() {
    // prefer real flowers: sample instances of the environment's flower mesh near the plaza
    let fm = null, fn = 0;
    try { const f = scene.getObjectByName('env-flowers'); if (f && f.isInstancedMesh && f.count > 10) { fm = f.instanceMatrix.array; fn = f.count; } } catch (e) { fm = null; }
    for (let i = 0; i < NBF; i++) {
      let x = 0, z = 0, ok = false;
      if (fm) {
        for (let k = 0; k < 40 && !ok; k++) {
          const j = ((rand() * fn) | 0) * 16;
          x = fm[j + 12]; z = fm[j + 14];
          ok = Number.isFinite(x) && Number.isFinite(z) && Math.hypot(x, z) < (i < 10 ? 20 : 36) && Math.hypot(x, z) > 1;
        }
      }
      for (let k = 0; k < 12 && !ok; k++) {
        const a = rand() * TAU, r = i < 8 ? rr(9.5, 14) : rr(11, 26);
        x = Math.cos(a) * r; z = Math.sin(a) * r;
        ok = !isWater(x, z) && groundY(x, z) > waterY() - 0.2;
      }
      const y = groundY(x, z);
      bfHome[i * 3] = x; bfHome[i * 3 + 1] = y; bfHome[i * 3 + 2] = z;
      bfAnchor[i * 3] = x; bfAnchor[i * 3 + 1] = y; bfAnchor[i * 3 + 2] = z;
      bfPrev[i * 3] = x; bfPrev[i * 3 + 1] = y + 1; bfPrev[i * 3 + 2] = z;
    }
  }
  seedButterflies();
  function updateButterflies(dt, t) {
    const vis = clamp((day - 0.25) / 0.35, 0, 1);
    bflies.visible = vis > 0.01;
    if (!bflies.visible) return;
    bflyMat.uniforms.uVis.value = vis; bflyMat.uniforms.uTime.value = t;
    const m = bflies.instanceMatrix.array;
    const att = attractT > 0;
    for (let i = 0; i < NBF; i++) {
      const o = i * 3, q = i * 4;
      // anchors drift toward the attraction point (if close enough to care), else back home
      let hx = bfHome[o], hy = bfHome[o + 1], hz = bfHome[o + 2], lift = 0.55;
      if (att && Math.hypot(attract.x - hx, attract.z - hz) < 22) { hx = attract.x; hy = attract.y - 0.35; hz = attract.z; lift = 0; }
      const k = Math.min(1, dt * (att ? 0.9 : 0.35));
      bfAnchor[o] += (hx - bfAnchor[o]) * k; bfAnchor[o + 1] += (hy - bfAnchor[o + 1]) * k; bfAnchor[o + 2] += (hz - bfAnchor[o + 2]) * k;
      const s1 = bfSeed[q], s2 = bfSeed[q + 1], p0 = bfSeed[q + 2];
      const rad = (lift > 0 ? 1.5 : 0.45) * bfSeed[q + 3];
      const x = bfAnchor[o] + Math.sin(t * s1 + p0) * rad + Math.sin(t * 2.3 * s2 + p0 * 2) * 0.25;
      const z = bfAnchor[o + 2] + Math.cos(t * s2 * 1.1 + p0 * 1.7) * rad + Math.cos(t * 1.9 * s1 + p0) * 0.25;
      const y = bfAnchor[o + 1] + lift + 0.35 * Math.sin(t * 0.7 * s1 + p0 * 3) + 0.07 * Math.sin(t * 8.5 + p0) + 0.35;
      const dx = x - bfPrev[o], dy = y - bfPrev[o + 1], dz = z - bfPrev[o + 2];
      bfPrev[o] = x; bfPrev[o + 1] = y; bfPrev[o + 2] = z;
      setHeadingMat(m, i * 16, dx, dy * 0.3, dz, Math.sin(t * 3 + p0) * 0.25, x, y, z, 0.8 + 0.5 * (bfSeed[q + 3] - 0.8));
    }
    bflies.instanceMatrix.needsUpdate = true;
  }

  // ═════════════════════════ FIREFLIES ═════════════════════════
  const NFF = 260;
  let flies, flyMat, flyPos;
  {
    const g = new THREE.BufferGeometry();
    flyPos = new THREE.BufferAttribute(new Float32Array(NFF * 3), 3);
    const seed = new Float32Array(NFF * 3);
    for (let i = 0; i < NFF * 3; i++) seed[i] = rand();
    g.setAttribute('position', flyPos);
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
    flyMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 }, uFade: { value: 0 }, uScale: { value: 400 },
        uAttract: { value: new THREE.Vector4(0, 0, 0, 0) },
      },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      vertexShader: /* glsl */`
        attribute vec3 aSeed;
        uniform float uTime; uniform float uFade; uniform float uScale; uniform vec4 uAttract;
        varying float vA; varying float vWarm;
        void main() {
          vec3 p = position;
          float a = aSeed.x * 6.2831, b = aSeed.y * 6.2831, c = aSeed.z * 6.2831;
          p.x += sin(uTime * (0.21 + 0.2 * aSeed.y) + a) * 1.3 + sin(uTime * 0.07 + c) * 2.2;
          p.z += cos(uTime * (0.19 + 0.2 * aSeed.z) + b) * 1.3 + cos(uTime * 0.06 + a) * 2.2;
          p.y += sin(uTime * (0.33 + 0.3 * aSeed.x) + c) * 0.45 + sin(uTime * 1.7 + b) * 0.06;
          // gather around whatever the player is holding up
          vec3 d = uAttract.xyz - p;
          float dist = length(d);
          float pull = uAttract.w * smoothstep(16.0, 2.0, dist);
          vec3 shell = uAttract.xyz + vec3(sin(a + uTime * 0.9), 0.6 * sin(b + uTime * 0.7), cos(a + uTime * 0.9)) * (0.5 + 1.2 * aSeed.z);
          p = mix(p, shell, pull * 0.85);
          float pulse = pow(0.5 + 0.5 * sin(uTime * (1.1 + 1.8 * aSeed.x) + c * 7.0), 2.0);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float dz = max(0.4, -mv.z);
          float size = (0.065 + 0.085 * pulse) * (0.7 + 0.6 * aSeed.y);
          gl_PointSize = clamp(size * uScale * projectionMatrix[1][1] / dz, 1.5, 48.0) * step(0.004, uFade);
          vA = uFade * (0.2 + 1.2 * pulse) * smoothstep(90.0, 45.0, dz);
          vWarm = aSeed.z;
        }`,
      fragmentShader: /* glsl */`
        varying float vA; varying float vWarm;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float core = smoothstep(0.35, 0.0, d);
          float halo = smoothstep(1.0, 0.0, d);
          float i = core * 1.6 + halo * halo * 0.7;
          vec3 col = mix(vec3(0.75, 1.0, 0.3), vec3(1.0, 0.85, 0.35), vWarm);
          gl_FragColor = vec4(col * i * vA, 1.0);
        }`,
    });
    flies = new THREE.Points(g, flyMat);
    flies.name = 'life-fireflies'; flies.frustumCulled = false; flies.visible = false; flies.renderOrder = 5;
    scene.add(flies);
  }
  function seedFireflies() {
    const a = flyPos.array;
    const maxR = Math.min(50, (terrain?.bounds?.radius || 60) - 8);
    for (let i = 0; i < NFF; i++) {
      let x = 0, z = 0, y = 0;
      for (let k = 0; k < 8; k++) {
        const ang = rand() * TAU;
        const r = i < NFF * 0.45 ? rr(2, 18) : Math.sqrt(rand()) * maxR;
        x = Math.cos(ang) * r; z = Math.sin(ang) * r;
        y = groundY(x, z);
        if (y > waterY() - 1.5) break;
      }
      if (isWater(x, z)) y = Math.max(y, waterY());
      a[i * 3] = x; a[i * 3 + 1] = y + rr(0.5, 2.6); a[i * 3 + 2] = z;
    }
    flyPos.needsUpdate = true;
  }
  seedFireflies();
  let xrViewH = 0;
  function updateFireflies(dt, t) {
    const fade = clamp((0.42 - day) / 0.35, 0, 1);
    flies.visible = fade > 0.004;
    if (!flies.visible) return;
    const u = flyMat.uniforms;
    u.uTime.value = t; u.uFade.value = fade;
    u.uScale.value = (renderer.xr.isPresenting ? (xrViewH || 2000) : renderer.domElement.height) * 0.5;
    const w = u.uAttract.value;
    w.x = attract.x; w.y = attract.y; w.z = attract.z;
    w.w += ((attractT > 0 ? 1 : 0) - w.w) * Math.min(1, dt * 1.2);
  }

  // re-seed everything that sits on the terrain when the real terrain shows up
  function reseedAll() {
    terrain = ctx.get('terrain') || terrain;
    readLagoon();
    seedFish(); seedButterflies(); seedFireflies();
    try { skyLife?.reseed(); } catch (e) { /* ignore */ }
  }
  ctx.on('service', (name) => { if (name === 'terrain') reseedAll(); });
  ctx.on('ready', () => { if (ctx.get('terrain') !== terrain) reseedAll(); else seedButterflies(); });

  // ═════════════════════════ LUMI — the spirit companion ═════════════════════════
  // A little floating fox-spirit: round head with ears and snout, teardrop body with stubby paws, a tail of
  // glowing beads that trails behind, a soft halo and a few orbiting motes.
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
  const wisp = new THREE.Group(); wisp.name = 'life-wisp';
  const W = {
    pos: new THREE.Vector3(8, 7, -4), vel: new THREE.Vector3(), target: new THREE.Vector3(), look: new THREE.Vector3(),
    mode: 'follow', modeT: 0, side: 1, sideT: 8, yaw: 0, spin: 0, spinLeft: 0,
    dance: 0, happy: 0, noteGlow: 0, burst: 0, blink: 0, nextBlink: 3, nextIdle: 14, arrived: false,
    grabbed: null, fetchObj: null, notePos: new THREE.Vector3(), hasNotePos: false,
    explore: new THREE.Vector3(), lastPurr: -10, lastSing: -10, singAt: -1, singF: 0, lastPet: -10,
    headYaw: 0, headPitch: 0, headTilt: 0, loop: null, squash: 0,
    fetchBody: null, tour: null, tourI: 0, tourPhase: 0, tourT: 0, tourBeckon: 0, trailT: 0,
    songs: new Float32Array(8),   // up to 4 queued notes: [time, freq] pairs (time < 0 = free)
  };
  const TAILN = 7;
  const tailP = new Float32Array(TAILN * 3);
  let spiritMat, headMesh, eyes, tailMesh, halo, motes, moteMat;
  const rimBase = new THREE.Color(0.25, 0.85, 1.0), rimNow = new THREE.Color(0.25, 0.85, 1.0), rimNote = new THREE.Color(1, 0.6, 0.9);
  {
    // merge helper: bake transforms + a flat tint into non-indexed geometry
    const P = [], Nn = [], C = [];
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), eu = new THREE.Euler(), sc = new THREE.Vector3(), tr = new THREE.Vector3();
    const add = (geo, px, py, pz, rx, ry, rz, sx, sy, sz, tint) => {
      const g = geo.index ? geo.toNonIndexed() : geo;
      mtx.compose(tr.set(px, py, pz), q.setFromEuler(eu.set(rx, ry, rz)), sc.set(sx, sy, sz));
      g.applyMatrix4(mtx);
      const p = g.attributes.position.array, n = g.attributes.normal.array;
      for (let i = 0; i < p.length; i += 3) { P.push(p[i], p[i + 1], p[i + 2]); Nn.push(n[i], n[i + 1], n[i + 2]); C.push(tint[0], tint[1], tint[2]); }
      geo.dispose(); if (g !== geo) g.dispose();
    };
    const flush = () => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P.slice(), 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(Nn.slice(), 3));
      g.setAttribute('aCol', new THREE.Float32BufferAttribute(C.slice(), 3));
      P.length = 0; Nn.length = 0; C.length = 0;
      return g;
    };
    const white = [1, 1, 1], peach = [1.0, 0.72, 0.62], nose = [0.25, 0.3, 0.5];

    spiritMat = new THREE.ShaderMaterial({
      uniforms: { uCore: { value: new THREE.Color(0.93, 1.0, 0.97) }, uRim: { value: rimNow }, uGlow: { value: 0.5 } },
      toneMapped: false,
      vertexShader: /* glsl */`
        attribute vec3 aCol;
        varying vec3 vN; varying vec3 vV; varying vec3 vC;
        void main() {
          #ifdef USE_INSTANCING
            mat4 mm = modelViewMatrix * instanceMatrix;
          #else
            mat4 mm = modelViewMatrix;
          #endif
          vec4 mv = mm * vec4(position, 1.0);
          vN = normalize(mat3(mm) * normal);
          vV = normalize(-mv.xyz);
          vC = aCol;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 uCore; uniform vec3 uRim; uniform float uGlow;
        varying vec3 vN; varying vec3 vV; varying vec3 vC;
        void main() {
          float f = pow(1.0 - clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0), 1.5);
          vec3 col = mix(uCore, uRim, f * 0.85) * vC;
          col += uRim * f * uGlow;
          gl_FragColor = vec4(col, 1.0);
        }`,
    });

    // head (faces +Z)
    add(new THREE.IcosahedronGeometry(0.105, 2), 0, 0, 0, 0, 0, 0, 1.05, 0.94, 1, white);
    add(new THREE.ConeGeometry(0.042, 0.115, 6), 0.062, 0.105, -0.012, -0.12, 0, -0.38, 1, 1, 0.7, peach);
    add(new THREE.ConeGeometry(0.042, 0.115, 6), -0.062, 0.105, -0.012, -0.12, 0, 0.38, 1, 1, 0.7, peach);
    add(new THREE.ConeGeometry(0.04, 0.075, 7), 0, -0.022, 0.105, Math.PI / 2, 0, 0, 1, 1, 0.8, white);
    add(new THREE.IcosahedronGeometry(0.012, 1), 0, -0.02, 0.143, 0, 0, 0, 1, 1, 1, nose);
    headMesh = new THREE.Mesh(flush(), spiritMat);
    headMesh.position.set(0, 0.03, 0.02);
    // eyes: dark beads with a tiny glint, separate so they can blink
    const eyeP = [], eyeC = [];
    for (const s of [1, -1]) {
      for (const [r, ox, oy, oz, cr, cg, cb] of [[0.0175, 0.043 * s, 0.018, 0.09, 0.07, 0.09, 0.2], [0.006, 0.043 * s + 0.006, 0.026, 0.104, 1, 1, 1]]) {
        const g0 = new THREE.IcosahedronGeometry(r, 1); const g = g0.index ? g0.toNonIndexed() : g0;
        const p = g.attributes.position.array;
        for (let i = 0; i < p.length; i += 3) { eyeP.push(p[i] + ox, p[i + 1] + oy, p[i + 2] + oz); eyeC.push(cr, cg, cb); }
        g0.dispose();
      }
    }
    const eg = new THREE.BufferGeometry();
    eg.setAttribute('position', new THREE.Float32BufferAttribute(eyeP, 3));
    eg.setAttribute('color', new THREE.Float32BufferAttribute(eyeC, 3));
    eyes = new THREE.Mesh(eg, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
    headMesh.add(eyes);
    // body + paws
    add(new THREE.IcosahedronGeometry(0.085, 2), 0, -0.135, -0.05, 0.5, 0, 0, 0.92, 0.95, 1.3, white);
    add(new THREE.IcosahedronGeometry(0.027, 1), 0.05, -0.19, 0.03, 0, 0, 0, 1, 1, 1.2, peach);
    add(new THREE.IcosahedronGeometry(0.027, 1), -0.05, -0.19, 0.03, 0, 0, 0, 1, 1, 1.2, peach);
    add(new THREE.IcosahedronGeometry(0.024, 1), 0.045, -0.2, -0.11, 0, 0, 0, 1, 1, 1.2, peach);
    add(new THREE.IcosahedronGeometry(0.024, 1), -0.045, -0.2, -0.11, 0, 0, 0, 1, 1, 1.2, peach);
    const body = new THREE.Mesh(flush(), spiritMat);
    wisp.add(body, headMesh);
    // tail: instanced beads in world space
    add(new THREE.IcosahedronGeometry(0.06, 1), 0, 0, 0, 0, 0, 0, 1, 1, 1, white);
    tailMesh = new THREE.InstancedMesh(flush(), spiritMat, TAILN);
    tailMesh.name = 'life-wisp-tail'; tailMesh.frustumCulled = false;
    tailMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(tailMesh);
    // halo
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const c2 = cv.getContext('2d');
    const gr = c2.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.25, 'rgba(190,240,255,0.35)');
    gr.addColorStop(0.6, 'rgba(120,200,255,0.1)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    c2.fillStyle = gr; c2.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(cv);
    halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.5, toneMapped: false, fog: false }));
    halo.scale.setScalar(0.9); halo.position.set(0, -0.04, -0.02); halo.renderOrder = 6;
    wisp.add(halo);
    // orbiting motes
    const NM = 12;
    const mg = new THREE.BufferGeometry();
    const ms = new Float32Array(NM * 3);
    for (let i = 0; i < NM * 3; i++) ms[i] = rand();
    mg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(NM * 3), 3));
    mg.setAttribute('aSeed', new THREE.BufferAttribute(ms, 3));
    moteMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uBurst: { value: 0 }, uScale: { value: 400 }, uColor: { value: rimNow } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      vertexShader: /* glsl */`
        attribute vec3 aSeed; uniform float uTime; uniform float uBurst; uniform float uScale; varying float vA;
        void main() {
          float a = aSeed.x * 6.2831 + uTime * (0.8 + aSeed.y * 1.6) * (aSeed.z > 0.5 ? 1.0 : -1.0);
          float r = 0.2 + 0.12 * aSeed.z + uBurst * (0.25 + 0.5 * aSeed.y);
          vec3 p = vec3(cos(a) * r, -0.05 + (aSeed.y - 0.5) * 0.3 + 0.08 * sin(uTime * 1.3 + aSeed.x * 20.0) + uBurst * 0.2 * aSeed.x, sin(a) * r);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float tw = 0.5 + 0.5 * sin(uTime * 5.0 + aSeed.x * 40.0);
          gl_PointSize = clamp((0.02 + 0.03 * tw + 0.03 * uBurst) * uScale * projectionMatrix[1][1] / max(0.2, -mv.z), 1.0, 40.0);
          vA = 0.35 + 0.65 * tw;
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 uColor; varying float vA;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float i = smoothstep(1.0, 0.0, d); i = i * i + smoothstep(0.3, 0.0, d);
          gl_FragColor = vec4(mix(uColor, vec3(1.0), 0.5) * i * vA, 1.0);
        }`,
    });
    motes = new THREE.Points(mg, moteMat);
    motes.frustumCulled = false; motes.renderOrder = 6;
    wisp.add(motes);
    scene.add(wisp);
    for (let i = 0; i < TAILN; i++) { tailP[i * 3] = W.pos.x; tailP[i * 3 + 1] = W.pos.y; tailP[i * 3 + 2] = W.pos.z; }
  }

  for (let i = 0; i < 8; i += 2) W.songs[i] = -1;
  function queueNote(at, f) { const q = W.songs; for (let i = 0; i < 8; i += 2) { if (q[i] < 0) { q[i] = at; q[i + 1] = f; return; } } }

  // sparkle breadcrumbs: a ring buffer of points that twinkle and fade where she has been
  const NTR = 72;
  let trail, trailMat, trailPos, trailBirth, trailHead = 0;
  {
    const g = new THREE.BufferGeometry();
    trailPos = new THREE.BufferAttribute(new Float32Array(NTR * 3), 3); trailPos.setUsage(THREE.DynamicDrawUsage);
    trailBirth = new THREE.BufferAttribute(new Float32Array(NTR).fill(-100), 1); trailBirth.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', trailPos); g.setAttribute('aBirth', trailBirth);
    trailMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uScale: { value: 400 }, uLife: { value: 12 }, uColor: { value: new THREE.Color(1.0, 0.9, 0.6) } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      vertexShader: /* glsl */`
        attribute float aBirth; uniform float uTime; uniform float uScale; uniform float uLife; varying float vA;
        void main() {
          float age = uTime - aBirth;
          float k = clamp(age / uLife, 0.0, 1.0);
          vec3 p = position;
          p.y += 0.25 * k + 0.04 * sin(age * 3.0 + aBirth * 40.0);
          p.x += 0.05 * sin(age * 2.1 + aBirth * 17.0);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float tw = 0.6 + 0.4 * sin(age * 9.0 + aBirth * 60.0);
          vA = smoothstep(0.0, 0.15, age) * (1.0 - k) * (1.0 - k) * tw * step(age, uLife);
          gl_PointSize = clamp((0.05 + 0.07 * (1.0 - k)) * uScale * projectionMatrix[1][1] / max(0.3, -mv.z), 1.0, 40.0) * step(0.002, vA);
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 uColor; varying float vA;
        void main() {
          vec2 q = abs(gl_PointCoord - 0.5) * 2.0;
          float d = length(q);
          float star = max(0.0, 1.0 - (q.x + q.y)) + smoothstep(0.45, 0.0, d);      // little four-point sparkle
          gl_FragColor = vec4(uColor * star * vA, 1.0);
        }`,
    });
    trail = new THREE.Points(g, trailMat);
    trail.name = 'life-wisp-trail'; trail.frustumCulled = false; trail.renderOrder = 6;
    scene.add(trail);
  }
  function dropCrumb(t) {
    const a = trailPos.array, o = trailHead * 3;
    a[o] = W.pos.x + rr(-0.06, 0.06); a[o + 1] = W.pos.y - 0.12 + rr(-0.06, 0.06); a[o + 2] = W.pos.z + rr(-0.06, 0.06);
    trailBirth.array[trailHead] = t;
    trailHead = (trailHead + 1) % NTR;
    trailPos.needsUpdate = true; trailBirth.needsUpdate = true;
  }

  // The tour: a handful of the island's sights. Each stop = where Lumi hovers + what she shows off.
  const tourStops = [];
  function addStop(kind, x, y, z, lx, ly, lz) { tourStops.push({ kind, pos: new THREE.Vector3(x, y, z), look: new THREE.Vector3(lx, ly, lz) }); }
  function buildTour() {
    tourStops.length = 0;
    const gy = (x, z) => Math.max(groundY(x, z), waterY());
    addStop('xylophone', 6.3, gy(6.3, 0.9) + 1.55, 0.9, 6.6, gy(6.6, 0) + 0.9, 0);
    addStop('gong', -5.5, gy(-5.5, 1.0) + 1.5, 1.0, -6.4, gy(-6.4, 0) + 1.3, 0);
    const pier = terrain && terrain.pier;
    const px = pier && Number.isFinite(pier.x) ? pier.x : LAG.x;
    const pz0 = pier && Number.isFinite(pier.zStart) ? pier.zStart : LAG.z + LAG.r + 1.5;
    const pz1 = pier && Number.isFinite(pier.zEnd) ? pier.zEnd : LAG.z + LAG.r - 4;
    addStop('pier', px, gy(px, pz0 - 1) + 1.5, pz0 - 1, px, waterY(), pz1);
    addStop('lagoon', px + 0.4, gy(px, pz1 + 0.8) + 1.35, pz1 + 0.6, px + 1.5, waterY(), pz1 - 3.5);
    // the nearest good crystal that is off the plaza
    const cr = terrain && terrain.crystals;
    if (Array.isArray(cr)) {
      let best = null, bd = 1e9;
      for (const c of cr) {
        const p = c && (c.position || c); if (!p || !Number.isFinite(p.x)) continue;
        const r = Math.hypot(p.x, p.z), d = Math.hypot(p.x - px, p.z - pz0);
        if (r > 10 && r < 34 && !isWater(p.x, p.z) && d < bd) { bd = d; best = p; }
      }
      if (best) { const l = Math.hypot(best.x, best.z) || 1; addStop('crystal', best.x - (best.x / l) * 1.3, gy(best.x, best.z) + 1.6, best.z - (best.z / l) * 1.3, best.x, best.y, best.z); }
    }
    addStop('home', 0, gy(0, 1.5) + 1.5, 1.5, 0, gy(0, 0), 0);
  }
  function startTour(t) {
    buildTour();
    W.tour = tourStops; W.tourI = 0; W.tourPhase = 0; W.tourT = 0; W.tourBeckon = 0;
    setMode('tour', 600);
    W.spinLeft = TAU * W.side; W.burst = 1; W.happy = 1;
    sfx('sparkle', W.pos, 0.6, 1);
    queueNote(t + 0.05, VOICE[0]); queueNote(t + 0.2, VOICE[2]); queueNote(t + 0.35, VOICE[4]);
  }
  function endTour(t, finished) {
    W.tour = null; setMode('follow', 0);
    if (finished) { W.spinLeft = TAU * 2; W.burst = 1; W.happy = 1; sfx('sparkle', W.pos, 0.7, 1.2); W.lastPurr = -10; purr(t, 0.7); }
    else { chirpTone(VOICE[2], 0.12, 0.5); queueNote(t + 0.18, VOICE[0]); }
  }
  function toggleTour() { if (W.mode === 'tour') endTour(lastT, false); else if (W.mode !== 'carry') startTour(lastT); }
  // point at her and pull the trigger
  ctx.on('triggerdown', (d) => {
    if (!d || d.ui) return;
    const ray = d.controller && d.controller.ray;
    if (!ray || !ray.matrixWorld) return;
    const e = ray.matrixWorld.elements;
    let dx = -e[8], dy = -e[9], dz = -e[10];
    const dl = Math.hypot(dx, dy, dz) || 1; dx /= dl; dy /= dl; dz /= dl;
    const vx = W.pos.x - e[12], vy = W.pos.y - e[13], vz = W.pos.z - e[14];
    const along = vx * dx + vy * dy + vz * dz;
    if (along < 0.15 || along > 16) return;
    const perp = Math.sqrt(Math.max(0, vx * vx + vy * vy + vz * vz - along * along));
    if (perp < 0.3 + along * 0.07) {
      toggleTour();
      try { ctx.get('player')?.haptic?.(d.hand, 0.5, 50); } catch (err) { /* ignore */ }
    }
  });
  window.addEventListener('keydown', (ev) => { if (ev.key === 'l' || ev.key === 'L') toggleTour(); });

  // Lumi's little voice: pentatonic, matching the island's music (C major pentatonic)
  const VOICE = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.7, 1318.5];
  function chirpTone(f, vol, dur, type) {
    const a = audio();
    if (a && a.tone) { try { a.tone(f, { position: W.pos, duration: dur || 0.7, type: type || 'soft', volume: vol || 0.16 }); } catch (e) { /* ignore */ } }
  }
  function purr(t, vol) {
    if (t - W.lastPurr < 2.2) return;
    W.lastPurr = t;
    sfx('purr', W.pos, vol || 0.6, rr(0.95, 1.1));
  }
  function setMode(mode, dur) { W.mode = mode; W.modeT = dur; }

  ctx.on('note', (d) => {
    if (!d) return;
    W.dance = Math.min(3.2, W.dance + 1.3);
    W.noteGlow = 1; W.burst = Math.min(1, W.burst + 0.5);
    if (W.spinLeft <= 0.01 && rand() < 0.45) W.spinLeft = TAU * (rand() < 0.5 ? 1 : -1);
    const ix = Number.isFinite(d.index) ? d.index : Math.round(Math.log2((d.freq || 440) / 261.6) * 5);
    rimNote.setHSL((((ix * 0.137) % 1) + 1) % 1, 0.95, 0.66);
    const p = d.position;
    if (p && Number.isFinite(p.x) && Math.hypot(p.x - head.x, p.z - head.z) < 14) { W.notePos.set(p.x, p.y || 0, p.z); W.hasNotePos = true; }
    else W.hasNotePos = false;
    if (W.mode === 'follow' || W.mode === 'explore' || W.mode === 'note') setMode('note', 4.5);
    if (W.mode === 'tour' && W.tour && W.tour[W.tourI] && W.tourPhase === 1) W.tourT = Math.max(W.tourT, 0);
    // sometimes she sings the note back, an octave up
    if (d.freq > 20 && lastT - W.lastSing > 0.9 && rand() < 0.5) { W.lastSing = lastT; W.singAt = lastT + 0.2; W.singF = d.freq * (d.freq < 600 ? 2 : 1); }
  });
  ctx.on('grab', (d) => {
    const obj = d && (d.object || d.mesh);
    W.grabbed = obj && obj.isObject3D ? obj : null;
    if (W.mode === 'tour') return;
    W.fetchObj = null;
    setMode('grab', 60);
    W.happy = Math.max(W.happy, 0.6); W.burst = Math.max(W.burst, 0.5);
    purr(lastT, 0.5);
  });
  ctx.on('release', (d) => {
    const obj = (d && d.object && d.object.isObject3D) ? d.object : W.grabbed;
    W.grabbed = null;
    const v = d && d.velocity;
    const sp = v && Number.isFinite(v.x) ? Math.hypot(v.x, v.y || 0, v.z) : 0;
    if (W.mode === 'tour' || W.mode === 'carry') return;
    if (obj && sp > 1.8) { W.fetchObj = obj; W.fetchBody = obj.userData && obj.userData.body && obj.userData.body.kind === 'orb' ? obj.userData.body : null; setMode('fetch', W.fetchBody ? 8 : 3.2); chirpTone(VOICE[5], 0.14, 0.4); W.singAt = lastT + 0.12; W.singF = VOICE[7]; }
    else if (W.mode === 'grab') setMode('follow', 0);
  });
  ctx.on('gong', (d) => {
    // the gong startles the flock into a burst and makes Lumi twirl
    const p = d && d.position;
    for (let i = 0; i < NB; i++) {
      const o = i * 3;
      const dx = bP[o] - (p ? p.x : 0), dz = bP[o + 2] - (p ? p.z : 0), l = Math.hypot(dx, dz) || 1;
      bV[o] += (dx / l) * 5 + rr(-2, 2); bV[o + 1] += rr(2, 5); bV[o + 2] += (dz / l) * 5 + rr(-2, 2);
    }
    W.spinLeft = TAU * 2 * W.side; W.burst = 1; W.happy = 0.8; W.noteGlow = 1; rimNote.setRGB(1.0, 0.75, 0.3);
    if (p && Number.isFinite(p.x) && Math.hypot(p.x - head.x, p.z - head.z) < 14) { W.notePos.set(p.x, p.y || 0, p.z); W.hasNotePos = true; if (W.mode !== 'grab' && W.mode !== 'tour' && W.mode !== 'carry') setMode('note', 3.5); }
    if (p && Number.isFinite(p.x)) {
      for (let i = 0; i < NF; i++) { if (Math.hypot(fP[i * 3] - p.x, fP[i * 3 + 2] - p.z) < 30) fFlee[i] = Math.max(fFlee[i], 0.5 + rand() * 0.5); }
    }
  });
  ctx.on('lantern', (d) => {
    // a wish lantern drifting up: she escorts it a little way
    const obj = d && d.object;
    if (obj && obj.isObject3D && W.mode !== 'grab' && W.mode !== 'tour' && W.mode !== 'carry') { W.fetchBody = null; W.fetchObj = obj; setMode('fetch', 5); W.happy = 0.7; purr(lastT, 0.5); }
  });
  ctx.on('teleport', () => { W.burst = Math.max(W.burst, 0.5); });
  ctx.on('nightfall', () => { W.spinLeft = TAU; W.happy = 1; W.burst = 1; sfx('sparkle', W.pos, 0.5, 1); });
  ctx.on('daybreak', () => { W.spinLeft = -TAU; W.happy = 1; W.burst = 0.7; purr(lastT, 0.6); });
  ctx.on('xrstart', (session) => {
    // fly in to say hello
    W.pos.set(head.x + headFwd.x * 9 + 4, head.y + 5, head.z + headFwd.z * 9);
    W.vel.set(0, 0, 0); W.arrived = false;
    try {
      const bl = session?.renderState?.baseLayer;
      xrViewH = bl?.framebufferHeight || 0;
    } catch (e) { xrViewH = 0; }
  });
  ctx.on('xrend', () => { xrViewH = 0; });

  let lastT = 0;
  function angLerp(a, b, k) { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; else if (d < -Math.PI) d += TAU; return a + d * k; }
  function objWorld(obj, out) { const e = obj.matrixWorld.elements; return out.set(e[12], e[13], e[14]); }

  function updateWisp(dt, t) {
    const P = W.pos, V = W.vel, T = W.target, Lk = W.look;
    // ── timers ──
    W.dance = Math.max(0, W.dance - dt);
    W.happy = Math.max(0, W.happy - dt * 0.6);
    W.noteGlow = Math.max(0, W.noteGlow - dt * 0.7);
    W.burst = Math.max(0, W.burst - dt * 0.9);
    W.modeT -= dt;
    W.sideT -= dt;
    if (W.sideT <= 0) { W.sideT = rr(9, 22); W.side = -W.side; }
    if (W.modeT <= 0 && W.mode !== 'follow') {
      if (W.mode === 'fetch') { W.spinLeft = TAU; W.happy = 0.8; purr(t, 0.5); }
      if (W.mode === 'tour') W.tour = null;
      setMode('follow', 0); W.fetchObj = null; W.fetchBody = null;
    }
    // held-up object attracts everyone (works even if nobody calls attractTo)
    if (W.grabbed && W.grabbed.parent) {
      objWorld(W.grabbed, _a);
      if (_a.y > head.y + 0.08) attractTo(_a);
    } else if (W.grabbed) { W.grabbed = null; if (W.mode === 'grab') setMode('follow', 0); }
    let maxSp = 11;

    // ── where to be, what to look at ──
    Lk.copy(head);
    let ang = W.side * 0.55 + 0.3 * Math.sin(t * 0.23), dist = 1.85 + 0.3 * Math.sin(t * 0.17), dy = -0.22;
    let k = 7, damp = 4.6, useFollow = true;
    switch (W.mode) {
      case 'grab':
        ang = W.side * 0.38; dist = 0.95; dy = -0.3;
        if (W.grabbed) { objWorld(W.grabbed, _a); if (Math.sin(t * 0.9) > -0.5) Lk.copy(_a); }
        break;
      case 'note':
        if (W.hasNotePos) {
          _a.set(head.x - W.notePos.x, 0, head.z - W.notePos.z); const l = _a.length() || 1;
          T.set(W.notePos.x + (_a.x / l) * 0.5 + Math.sin(t * 1.3) * 0.5, Math.max(W.notePos.y + 0.75, head.y - 0.5), W.notePos.z + (_a.z / l) * 0.5 + Math.cos(t * 1.1) * 0.3);
          useFollow = false;
          if (Math.sin(t * 1.4) > 0.2) Lk.copy(W.notePos);
        } else { dist = 1.4; }
        break;
      case 'fetch':
        if (W.fetchObj && W.fetchObj.parent) {
          objWorld(W.fetchObj, _a);
          if (_a.distanceTo(head) < 28 && _a.y > groundY(_a.x, _a.z) - 3) {
            T.set(_a.x, _a.y + 0.45, _a.z); Lk.copy(_a); useFollow = false; k = 10; damp = 5;
            // an orb that has come to rest: pick it up and bring it back
            const b = W.fetchBody;
            if (b && b.pos && b.vel) {
              if (b.held) { W.fetchBody = null; setMode('follow', 0); }
              else if (!b.inWater && b.vel.lengthSq() < 0.5 && P.distanceToSquared(T) < 0.5 && _a.distanceTo(head) > 2.2) {
                setMode('carry', 10); W.happy = 0.8; W.burst = 0.8; W.lastPurr = -10; purr(t, 0.5);
              }
            }
          }
        }
        break;
      case 'carry': {
        const b = W.fetchBody;
        if (!b || b.held || !W.fetchObj || !W.fetchObj.parent) { W.fetchBody = null; W.fetchObj = null; setMode('follow', 0); W.happy = 1; break; }
        const c = Math.cos(0.3 * W.side), s = Math.sin(0.3 * W.side);
        T.set(head.x + (headFwd.x * c - headFwd.z * s) * 0.9, head.y - 0.2, head.z + (headFwd.x * s + headFwd.z * c) * 0.9);
        useFollow = false; k = 4; damp = 4; maxSp = 4.5;
        // she holds the orb in her paws (we simply pin the physics body under her each frame)
        try { b.pos.set(P.x, P.y - 0.3, P.z); b.vel.set(0, 0, 0); b.asleep = false; } catch (err) { W.fetchBody = null; }
        if (P.distanceToSquared(T) < 0.12 || W.modeT < 0.2) {
          try { b.vel.set(0, 0.6, 0); b.asleep = false; } catch (err) { /* ignore */ }
          W.fetchBody = null; W.fetchObj = null; setMode('follow', 0);
          W.spinLeft = TAU * W.side; W.happy = 1; W.burst = 1; W.lastPurr = -10; purr(t, 0.7);
        }
        break;
      }
      case 'tour': {
        const st = W.tour && W.tour[W.tourI];
        if (!st) { endTour(t, true); break; }
        useFollow = false; k = 3.2; damp = 3.6; maxSp = 3.6;
        T.copy(st.pos);
        const pd = Math.hypot(head.x - st.pos.x, head.z - st.pos.z);
        W.tourT += dt;
        if (W.tourPhase === 0) {                       // flying ahead
          if (P.distanceToSquared(st.pos) < 0.6) { W.tourPhase = 1; W.tourT = 0; W.tourBeckon = 0; }
        } else if (W.tourPhase === 1) {                // waiting for the player, beckoning now and then
          T.y += 0.12 * Math.sin(t * 2.2);
          if (pd < 4.2) { W.tourPhase = 2; W.tourT = 0; W.burst = 1; W.happy = 1; W.spinLeft = TAU * W.side; sfx('sparkle', P, 0.6, 1.1); if (st.kind === 'xylophone' || st.kind === 'home') { queueNote(t + 0.1, VOICE[0]); queueNote(t + 0.32, VOICE[2]); queueNote(t + 0.54, VOICE[3]); queueNote(t + 0.76, VOICE[5]); } else purr(t, 0.6); }
          else if (W.tourT - W.tourBeckon > 6) { W.tourBeckon = W.tourT; W.spinLeft = TAU * W.side; W.burst = 0.8; chirpTone(VOICE[4], 0.16, 0.5); queueNote(t + 0.16, VOICE[5]); }
          if (W.tourT > 45) { endTour(t, false); break; }
        } else {                                       // showing off the sight
          Lk.copy(Math.sin(t * 1.6) > -0.3 ? st.look : head);
          T.set(st.pos.x + Math.sin(t * 1.5) * 0.35, st.pos.y + 0.15 * Math.sin(t * 3), st.pos.z + Math.cos(t * 1.5) * 0.35);
          if (st.kind === 'lagoon' || st.kind === 'pier') attractTo(st.look);
          if (W.tourT > 4.2) { W.tourI++; W.tourPhase = 0; W.tourT = 0; if (W.tourI >= W.tour.length) { endTour(t, true); } }
        }
        break;
      }
      case 'explore':
        T.copy(W.explore); useFollow = false; k = 3; damp = 3.4;
        Lk.set(W.explore.x + Math.sin(t * 0.7) * 0.6, W.explore.y - 0.5, W.explore.z + Math.cos(t * 0.7) * 0.6);
        if (W.modeT < 1.2) Lk.copy(head);
        break;
      default:
        if (attractT > 0 && attract.distanceTo(head) < 12) {
          _a.set(head.x - attract.x, 0, head.z - attract.z); const l = _a.length() || 1;
          T.set(attract.x + (_a.x / l) * 0.7 + W.side * (_a.z / l) * 0.6, attract.y + 0.15, attract.z + (_a.z / l) * 0.7 - W.side * (_a.x / l) * 0.6);
          Lk.copy(attract); useFollow = false;
        }
    }
    if (useFollow) {
      const c = Math.cos(ang), s = Math.sin(ang);
      T.set(head.x + (headFwd.x * c - headFwd.z * s) * dist, head.y + dy + 0.1 * Math.sin(t * 1.1), head.z + (headFwd.x * s + headFwd.z * c) * dist);
    }
    // stay above ground and out of the player's face
    const gy = groundY(T.x, T.z) + 0.45;
    if (T.y < gy) T.y = gy;
    _a.set(T.x - head.x, 0, T.z - head.z);
    const hd = _a.length();
    if (hd < 0.6 && Math.abs(T.y - head.y) < 0.5) { const l = hd || 1; T.x = head.x + (_a.x / l || headFwd.x) * 0.6; T.z = head.z + (_a.z / l || headFwd.z) * 0.6; }

    // ── spring toward target ──
    const dx = T.x - P.x, dyy = T.y - P.y, dz = T.z - P.z;
    const far = Math.hypot(dx, dyy, dz);
    if (far > 60) { P.set(T.x + 6, T.y + 4, T.z + 6); V.set(0, 0, 0); }         // hopelessly lost: reappear nearby
    if (far > 6 && W.mode !== 'tour' && W.mode !== 'carry') { k = 9; damp = 5; if (W.arrived) { W.arrived = false; sfx('whoosh', P, 0.25, 1.6); } }
    V.x += (dx * k - V.x * damp) * dt; V.y += (dyy * k - V.y * damp) * dt; V.z += (dz * k - V.z * damp) * dt;
    const sp = V.length();
    if (sp > maxSp) V.multiplyScalar(maxSp / sp);
    P.x += V.x * dt; P.y += V.y * dt; P.z += V.z * dt;
    if (!W.arrived && far < 0.7) {
      W.arrived = true; W.happy = 1; W.burst = 1; W.spinLeft = TAU * W.side;
      purr(t, 0.6);
    }

    // ── idle life ──
    if (W.mode === 'follow' && t > W.nextIdle && attractT <= 0) {
      W.nextIdle = t + rr(13, 28);
      const r = rand();
      if (r < 0.4) {
        // go and inspect something a few metres off
        const a = Math.atan2(headFwd.z, headFwd.x) + rr(-1.1, 1.1), d = rr(3, 5.5);
        const ex = head.x + Math.cos(a) * d, ez = head.z + Math.sin(a) * d;
        W.explore.set(ex, Math.max(groundY(ex, ez), isWater(ex, ez) ? waterY() : -1e3) + rr(0.5, 0.9), ez);
        if (Math.abs(W.explore.y - head.y) < 4) setMode('explore', rr(3.5, 5.5));
      } else if (r < 0.7) {
        W.spinLeft = TAU * W.side; W.burst = 0.6;
        chirpTone(VOICE[(rand() * 5) | 0], 0.12, 0.6); W.singAt = t + 0.16; W.singF = VOICE[3 + ((rand() * 4) | 0)];
      } else {
        chirpTone(VOICE[2 + ((rand() * 4) | 0)], 0.1, 0.9);
        W.happy = 0.5;
      }
    }
    if (W.singAt > 0 && t >= W.singAt) { W.singAt = -1; chirpTone(W.singF, 0.13, 0.7); }
    for (let i = 0; i < 8; i += 2) { if (W.songs[i] >= 0 && t >= W.songs[i]) { W.songs[i] = -1; chirpTone(W.songs[i + 1], 0.15, 0.7); W.burst = Math.max(W.burst, 0.4); } }
    // sparkle breadcrumbs while she is leading, fetching or zooming
    W.trailT -= dt;
    if (W.trailT <= 0 && (W.mode === 'tour' || W.mode === 'carry' || W.mode === 'fetch' || sp > 4.5) && sp > 0.5) { W.trailT = W.mode === 'tour' ? 0.16 : 0.09; dropCrumb(t); }
    trailMat.uniforms.uTime.value = t;
    trailMat.uniforms.uScale.value = (renderer.xr.isPresenting ? (xrViewH || 2000) : renderer.domElement.height) * 0.5;

    // ── petting: a hand close to her head makes her very happy ──
    const pl = ctx.get('player');
    const ctrls = pl && pl.controllers;
    if (ctrls && ctx.isXR()) {
      for (let i = 0; i < ctrls.length; i++) {
        const g = ctrls[i] && (ctrls[i].grip || ctrls[i].ray);
        if (!g || !g.matrixWorld || g.visible === false) continue;
        const e = g.matrixWorld.elements;
        const d2 = (e[12] - P.x) ** 2 + (e[13] - P.y) ** 2 + (e[14] - P.z) ** 2;
        if (d2 < 0.075 && (e[12] !== 0 || e[13] !== 0 || e[14] !== 0)) {
          W.happy = 1; W.burst = Math.max(W.burst, 0.8);
          if (t - W.lastPet > 1.6) {
            W.lastPet = t; purr(t, 0.7);
            try { pl.haptic?.(ctrls[i].handedness, 0.35, 60); } catch (err) { /* ignore */ }
          }
        }
      }
    }

    // ── pose ──
    const dancing = W.dance > 0 ? Math.min(1, W.dance * 2) : 0;
    const beat = t * 9.5;
    const bounce = dancing * Math.abs(Math.sin(beat)) * 0.11 + W.happy * Math.abs(Math.sin(t * 13)) * 0.035;
    wisp.position.set(P.x, P.y + bounce + 0.03 * Math.sin(t * 2.1), P.z);
    const hs = Math.hypot(V.x, V.z);
    const yawT = hs > 1.4 ? Math.atan2(V.x, V.z) : Math.atan2(Lk.x - P.x, Lk.z - P.z);
    W.yaw = angLerp(W.yaw, yawT, Math.min(1, dt * 6));
    if (Math.abs(W.spinLeft) > 0.01) {
      const stp = Math.sign(W.spinLeft) * Math.min(Math.abs(W.spinLeft), dt * 13);
      W.spin += stp; W.spinLeft -= stp;
    } else if (W.spin !== 0) { W.spin = 0; }
    const yaw = W.yaw + W.spin;
    const pitch = clamp(hs * 0.07, 0, 0.55) - clamp(V.y * 0.05, -0.3, 0.3);
    const roll = dancing * Math.sin(beat) * 0.38 + W.happy * Math.sin(t * 13) * 0.12;
    wisp.rotation.set(pitch, yaw, roll, 'YXZ');
    // squash and stretch: breathing, speed stretch, dance squash
    const sq = 0.03 * Math.sin(t * 2.4) + dancing * 0.1 * Math.sin(beat * 2) - clamp(sp * 0.012, 0, 0.12);
    wisp.scale.set(1 - sq * 0.6, 1 + sq, 1 - sq * 0.6 + clamp(sp * 0.02, 0, 0.2));

    // head turns to look (yaw/pitch in body space) with a curious tilt
    const lx = Lk.x - P.x, ly = Lk.y - (P.y + 0.03), lz = Lk.z - P.z;
    const cy = Math.cos(-yaw), sy = Math.sin(-yaw);
    const bx = lx * cy + lz * sy, bz = -lx * sy + lz * cy;
    const hYaw = clamp(Math.atan2(bx, bz), -1.25, 1.25);
    const hPitch = clamp(-Math.atan2(ly, Math.hypot(bx, bz)) - pitch, -0.8, 0.8);
    const hk = Math.min(1, dt * 9);
    W.headYaw += (hYaw - W.headYaw) * hk; W.headPitch += (hPitch - W.headPitch) * hk;
    const tiltT = (W.mode === 'grab' || W.mode === 'explore' ? 0.3 * Math.sin(t * 0.8) : 0.08 * Math.sin(t * 0.6)) + dancing * Math.sin(beat + 1) * 0.25;
    W.headTilt += (tiltT - W.headTilt) * Math.min(1, dt * 5);
    headMesh.rotation.set(W.headPitch, W.headYaw, W.headTilt, 'YXZ');
    headMesh.position.y = 0.03 + dancing * 0.012 * Math.sin(beat * 2);

    // blink / happy squint
    if (t > W.nextBlink) { W.blink = 0.13; W.nextBlink = t + rr(2.2, 6); if (rand() < 0.2) W.nextBlink = t + 0.3; }
    W.blink = Math.max(0, W.blink - dt);
    const lid = W.blink > 0 ? 0.12 : (W.happy > 0.25 || dancing > 0.5 ? 0.42 : 1);
    eyes.scale.y += (lid - eyes.scale.y) * Math.min(1, dt * 30);
    eyes.position.y = 0.018 * (1 - eyes.scale.y);

    // tail: chain of beads trailing from the rump, wagging when happy
    wisp.updateMatrixWorld(true);
    _a.set(0, -0.15, -0.17).applyMatrix4(wisp.matrixWorld);
    const wagAmp = 0.02 + 0.06 * W.happy + 0.05 * dancing, wagF = 3 + 9 * Math.max(W.happy, dancing);
    const sideX = Math.cos(yaw), sideZ = -Math.sin(yaw);
    const tm = tailMesh.instanceMatrix.array;
    let px = _a.x, py = _a.y, pz = _a.z;
    for (let i = 0; i < TAILN; i++) {
      const o = i * 3;
      const gap = 0.062 - i * 0.004;
      let tx = tailP[o], ty = tailP[o + 1], tz = tailP[o + 2];
      if (i === 0) { tx = px; ty = py; tz = pz; }
      else {
        // follow the previous bead at a fixed gap, with a gentle upward curl
        ty += dt * 0.25;
        let ex = tx - px, ey = ty - py, ez = tz - pz;
        const el = Math.hypot(ex, ey, ez) || 1e-4;
        ex /= el; ey /= el; ez /= el;
        tx = px + ex * gap; ty = py + ey * gap; tz = pz + ez * gap;
      }
      tailP[o] = tx; tailP[o + 1] = ty; tailP[o + 2] = tz;
      const wag = Math.sin(t * wagF - i * 0.8) * wagAmp * (i / TAILN);
      const s = (i === TAILN - 1 ? 0.55 : 1.05 - i * 0.07) * (1 + 0.15 * Math.sin(t * 3 - i));
      setMat(tm, i * 16, 1, 0, 0, 0, 1, 0, 0, 0, 1, tx + sideX * wag, ty, tz + sideZ * wag, s);
      px = tx; py = ty; pz = tz;
    }
    tailMesh.instanceMatrix.needsUpdate = true;

    // glow: brighter at night, flushes with the colour of the note she heard
    const nightK = 1 - day;
    rimNow.copy(rimBase).lerp(rimNote, clamp(W.noteGlow, 0, 1) * 0.85);
    if (W.happy > 0.3) rimNow.lerp(_warm, (W.happy - 0.3) * 0.5);
    spiritMat.uniforms.uGlow.value = 0.35 + 0.45 * nightK + 0.5 * W.burst;
    halo.material.opacity = 0.22 + 0.4 * nightK + 0.35 * W.burst + 0.05 * Math.sin(t * 2.4);
    halo.material.color.copy(rimNow).lerp(_white, 0.45);
    halo.scale.setScalar(0.8 + 0.25 * nightK + 0.5 * W.burst);
    moteMat.uniforms.uTime.value = t; moteMat.uniforms.uBurst.value = W.burst;
    moteMat.uniforms.uScale.value = (renderer.xr.isPresenting ? (xrViewH || 2000) : renderer.domElement.height) * 0.5;

    // a faint shimmer you can locate her by
    if (!W.loop) {
      const a = audio();
      if (a && a.attach) { try { W.loop = a.attach(wisp, 'sparkle', { volume: 0.22, refDistance: 1.0 }); } catch (e) { W.loop = { stop() {} }; } }
    }
  }
  const _warm = new THREE.Color(1.0, 0.75, 0.85), _white = new THREE.Color(1, 1, 1);

  try { skyLife = createSkyLife(ctx, { setHeadingMat, groundY, sfx }); } catch (e) { console.warn('[life] skylife failed', e); skyLife = null; }

  // ═════════════════════════ main update ═════════════════════════
  ctx.onUpdate((dt, t) => {
    lastT = t; frameNo++;
    if (dt > 0.05) dt = 0.05;
    day = computeDay();
    readHead(dt);
    if (attractT > 0) attractT -= dt;
    updateBirds(dt, t);
    updateFish(dt, t);
    updateButterflies(dt, t);
    updateFireflies(dt, t);
    updateWisp(dt, t);
    if (skyLife) skyLife.update(dt, t, day);
  });

  ctx.provide('life', {
    attractTo,
    wisp,
    startTour: () => { if (W.mode !== 'tour') startTour(lastT); }, stopTour: () => { if (W.mode === 'tour') endTour(lastT, false); },
    counts: { birds: NB, fish: NF, butterflies: NBF, fireflies: NFF, whales: 2, jellies: 20 },
    // debugging aids
    _state: () => ({ day, attractT, wispMode: W.mode, tourI: W.tourI, tourPhase: W.tourPhase, whale: skyLife ? skyLife.whalePos.toArray().map((v) => Math.round(v)) : null, wisp: W.pos.toArray().map((v) => +v.toFixed(2)), lagoon: { ...LAG }, fish0: [fP[0], fP[1], fP[2]], bird0: [bP[0], bP[1], bP[2]] }),
    _wisp: W, _bf: bfHome,
  });
}
