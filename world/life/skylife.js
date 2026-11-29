// world/life/skylife.js — OWNER: audio+life agent. Imported by world/life.js.
// Far, slow, majestic things: a sky whale and her calf circling the island (1 draw call) and
// glowing jellyfish lanterns that rise into the night air (1 draw call, vertex-shader animated).

export function createSkyLife(ctx, h) {
  const { THREE, scene } = ctx;
  const { setHeadingMat, groundY, sfx } = h;
  const rand = Math.random;
  const rr = (a, b) => a + rand() * (b - a);
  const TAU = Math.PI * 2;

  // ═════════════════════════ SKY WHALES ═════════════════════════
  const NW = 2;
  let whales, whaleMat;
  const whalePos = new THREE.Vector3(0, 60, -100);
  {
    const P = [], C = [], Wg = [], G = [];
    const top = [0.08, 0.14, 0.42], side = [0.16, 0.3, 0.62], belly = [0.62, 0.78, 0.92], fin = [0.11, 0.2, 0.5];
    const v = (p, c, w, g) => { P.push(p[0], p[1], p[2]); C.push(c[0], c[1], c[2]); Wg.push(w); G.push(g); };
    const tri = (a, b, c, ca, cb, cc, wa = 0, wb = 0, wc = 0, ga = 0, gb = 0, gc = 0) => { v(a, ca, wa, ga); v(b, cb, wb, gb); v(c, cc, wc, gc); };
    // body: spindle of rings, nose at +Z (z in -1..1)
    const SEG = 8, RINGS = 10;
    const ring = [];
    for (let k = 0; k <= RINGS; k++) {
      const u = k / RINGS;                                     // 0 tail .. 1 nose
      const r = 0.27 * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.62)), 0.75) * (u > 0.8 ? 1.0 + (u - 0.8) * 0.6 : 1) + 0.006;
      const z = -1 + 2 * u;
      const row = [];
      for (let i = 0; i < SEG; i++) {
        const a = (i / SEG) * TAU;
        const cx = Math.cos(a), sy = Math.sin(a);
        row.push({ p: [cx * r * 1.05, sy * r * (sy > 0 ? 0.8 : 0.62), z], c: sy > 0.5 ? top : sy > -0.3 ? side : belly, g: (Math.abs(sy) < 0.2 && k % 2 === 1 && u > 0.15 && u < 0.9) ? 1 : 0 });
      }
      ring.push(row);
    }
    for (let k = 0; k < RINGS; k++) for (let i = 0; i < SEG; i++) {
      const a = ring[k][i], b = ring[k][(i + 1) % SEG], c = ring[k + 1][i], d = ring[k + 1][(i + 1) % SEG];
      tri(a.p, b.p, c.p, a.c, b.c, c.c, 0, 0, 0, a.g, b.g, c.g);
      tri(b.p, d.p, c.p, b.c, d.c, c.c, 0, 0, 0, b.g, d.g, c.g);
    }
    // long pectoral fins (aWing drives the slow flap), flukes, dorsal fin
    for (const s of [1, -1]) {
      const a = [0.2 * s, -0.06, 0.42], b = [0.2 * s, -0.06, 0.12], m = [0.55 * s, -0.07, 0.1], t = [0.95 * s, -0.06, -0.22];
      tri(a, m, b, fin, fin, fin, 0, 0.5, 0); tri(b, m, t, fin, fin, side, 0, 0.5, 1, 0, 0, 1);
      tri([0, 0, -0.9], [0.36 * s, 0.01, -1.24], [0, 0, -1.08], fin, side, fin, 0, 0, 0, 0, 1, 0);
    }
    tri([0, 0.14, -0.1], [0, 0.26, -0.36], [0, 0.11, -0.42], top, top, top);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('aCol', new THREE.Float32BufferAttribute(C, 3));
    g.setAttribute('aWing', new THREE.Float32BufferAttribute(Wg, 1));
    g.setAttribute('aGlow', new THREE.Float32BufferAttribute(G, 1));
    g.computeVertexNormals();
    g.setAttribute('aPhase', new THREE.InstancedBufferAttribute(new Float32Array([0, 2.1]), 1));
    whaleMat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
        uTime: { value: 0 }, uTint: { value: new THREE.Color(1, 1, 1) }, uNight: { value: 0 },
      }]),
      fog: true, side: THREE.DoubleSide,
      vertexShader: /* glsl */`
        attribute vec3 aCol; attribute float aWing; attribute float aGlow; attribute float aPhase;
        uniform float uTime; varying vec3 vCol; varying float vGlow; varying float vShade;
        #include <fog_pars_vertex>
        void main() {
          vec3 p = position;
          float th = uTime * 0.85 + aPhase;
          float tail = smoothstep(0.25, -1.1, p.z);
          p.y += sin(th - p.z * 1.7) * 0.13 * tail;               // slow vertical swimming wave
          p.y += sin(th + 0.9) * 0.2 * aWing * aWing;             // fins sweep
          p.y += sin(th + 2.4) * 0.02;
          mat4 mm = modelMatrix * instanceMatrix;
          vec4 wp = mm * vec4(p, 1.0);
          vec4 mvPosition = viewMatrix * wp;
          gl_Position = projectionMatrix * mvPosition;
          vec3 n = normalize(mat3(mm) * normal);
          vShade = 0.62 + 0.38 * n.y;
          vCol = aCol; vGlow = aGlow;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 uTint; uniform float uNight; uniform float uTime;
        varying vec3 vCol; varying float vGlow; varying float vShade;
        #include <common>
        #include <fog_pars_fragment>
        void main() {
          vec3 col = vCol * vShade * uTint;
          col += vec3(0.35, 0.95, 1.0) * vGlow * vGlow * (0.25 + 1.3 * uNight);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    whales = new THREE.InstancedMesh(g, whaleMat, NW);
    whales.name = 'life-whales'; whales.frustumCulled = false;
    whales.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(whales);
  }
  // A wide, slightly eccentric orbit: one lap takes ~4.5 minutes, so she drifts across the view now and then.
  const ORBIT_T = 270, ORBIT_R = 104;
  let orbit0 = Math.atan2(-78, -70);            // starts ahead-left of the spawn view, gliding across the lagoon side
  let nextSong = 14;
  function whaleAt(th, out, lag) {
    const a = th - lag;
    const r = ORBIT_R + 16 * Math.sin(a * 2 + 0.7);
    out.set(Math.cos(a) * r, 58 + 9 * Math.sin(a * 3 + 1.1), Math.sin(a) * r);
    return out;
  }
  const _p = new THREE.Vector3(), _q = new THREE.Vector3();
  function updateWhales(dt, t, day) {
    const m = whales.instanceMatrix.array;
    const th = orbit0 + (t / ORBIT_T) * TAU;
    for (let i = 0; i < NW; i++) {
      const lag = i ? 0.2 : 0;
      whaleAt(th, _p, lag); whaleAt(th + 0.01, _q, lag);
      if (i) { _p.y -= 7; _q.y -= 7; _p.x *= 0.93; _p.z *= 0.93; _q.x *= 0.93; _q.z *= 0.93; _p.y += 2 * Math.sin(t * 0.21); _q.y += 2 * Math.sin(t * 0.21); }
      const roll = 0.12 + 0.08 * Math.sin(t * 0.13 + i);            // banked gently into the turn
      setHeadingMat(m, i * 16, _q.x - _p.x, _q.y - _p.y, _q.z - _p.z, roll, _p.x, _p.y, _p.z, i ? 7 : 15);
      if (!i) whalePos.copy(_p);
    }
    whales.instanceMatrix.needsUpdate = true;
    whaleMat.uniforms.uTime.value = t;
    whaleMat.uniforms.uNight.value = 1 - day;
    whaleMat.uniforms.uTint.value.setRGB(0.3 + 0.7 * day, 0.34 + 0.66 * day, 0.48 + 0.52 * day);
    if (t > nextSong) {
      nextSong = t + rr(38, 75);
      sfx('whale', whalePos, 0.65, rr(0.85, 1.15), 70);
    }
  }

  // ═════════════════════════ JELLYFISH LANTERNS (night) ═════════════════════════
  const NJ = 20;
  let jellies, jellyMat;
  {
    const P = [], A = [];   // aInfo: x = rim factor (bell), y = tentacle fraction
    const v = (x, y, z, rim, tent) => { P.push(x, y, z); A.push(rim, tent); };
    const SEG = 7, R = 0.5;
    const prof = [[0.0, 0.42], [0.55, 0.33], [0.9, 0.14], [1.0, -0.05], [0.82, -0.1]];   // [radius, height] dome with tucked rim
    for (let k = 0; k < prof.length - 1; k++) for (let i = 0; i < SEG; i++) {
      const a0 = (i / SEG) * TAU, a1 = ((i + 1) / SEG) * TAU;
      const [r0, y0] = prof[k], [r1, y1] = prof[k + 1];
      const f0 = k / (prof.length - 1), f1 = (k + 1) / (prof.length - 1);
      const p00 = [Math.cos(a0) * r0 * R, y0, Math.sin(a0) * r0 * R], p01 = [Math.cos(a1) * r0 * R, y0, Math.sin(a1) * r0 * R];
      const p10 = [Math.cos(a0) * r1 * R, y1, Math.sin(a0) * r1 * R], p11 = [Math.cos(a1) * r1 * R, y1, Math.sin(a1) * r1 * R];
      if (k > 0) { v(...p00, f0, 0); v(...p10, f1, 0); v(...p01, f0, 0); }
      v(...p01, f0, 0); v(...p10, f1, 0); v(...p11, f1, 0);
    }
    // trailing ribbons
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + 0.3, rx = Math.cos(a) * 0.26, rz = Math.sin(a) * 0.26, w = 0.035, len = 1.5 + (i % 2) * 0.5;
      const tx = -Math.sin(a) * w, tz = Math.cos(a) * w;
      for (let s = 0; s < 3; s++) {
        const y0 = -0.08 - (s / 3) * len, y1 = -0.08 - ((s + 1) / 3) * len, f0 = s / 3, f1 = (s + 1) / 3;
        const k0 = 1 - f0 * 0.6, k1 = 1 - f1 * 0.6;
        v(rx - tx * k0, y0, rz - tz * k0, 2, f0); v(rx - tx * k1, y1, rz - tz * k1, 2, f1); v(rx + tx * k0, y0, rz + tz * k0, 2, f0);
        v(rx + tx * k0, y0, rz + tz * k0, 2, f0); v(rx - tx * k1, y1, rz - tz * k1, 2, f1); v(rx + tx * k1, y1, rz + tz * k1, 2, f1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('aInfo', new THREE.Float32BufferAttribute(A, 2));
    const seed = new Float32Array(NJ * 3), col = new Float32Array(NJ * 3);
    const palette = [[0.35, 0.95, 1.0], [1.0, 0.5, 0.85], [0.7, 0.55, 1.0], [0.45, 1.0, 0.7], [1.0, 0.8, 0.45]];
    for (let i = 0; i < NJ; i++) {
      seed[i * 3] = rand(); seed[i * 3 + 1] = rand(); seed[i * 3 + 2] = rand();
      const c = palette[i % palette.length];
      col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
    }
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 3));
    g.setAttribute('aColor', new THREE.InstancedBufferAttribute(col, 3));
    jellyMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uVis: { value: 0 } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
      vertexShader: /* glsl */`
        attribute vec2 aInfo; attribute vec3 aSeed; attribute vec3 aColor;
        uniform float uTime; uniform float uVis; varying vec3 vCol;
        void main() {
          vec3 p = position;
          float ph = uTime * (0.9 + 0.5 * aSeed.x) + aSeed.y * 6.2831;
          float pulse = sin(ph);
          float isTent = step(1.5, aInfo.x);
          float rim = min(aInfo.x, 1.0), tent = aInfo.y;
          // bell: the rim squeezes in and the dome lifts with each pulse
          float squeeze = 1.0 - 0.2 * pulse * rim * (1.0 - isTent);
          p.xz *= squeeze;
          p.y += 0.06 * pulse * (1.0 - rim) * (1.0 - isTent);
          // ribbons trail and sway, following the pulse a beat later
          p.x += sin(ph * 0.7 - tent * 3.0 + aSeed.z * 9.0) * 0.16 * tent;
          p.z += cos(ph * 0.6 - tent * 2.6 + aSeed.x * 7.0) * 0.16 * tent;
          p.y *= 1.0 + 0.1 * sin(ph - 1.2) * tent;
          p *= uVis;
          vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0);
          // slow drift and a rising bob in time with the pulse
          float a = aSeed.z * 6.2831;
          wp.x += sin(uTime * (0.03 + 0.03 * aSeed.x) + a) * 5.0;
          wp.z += cos(uTime * (0.03 + 0.03 * aSeed.y) + a * 1.7) * 5.0;
          wp.y += sin(uTime * 0.11 + a) * 1.6 + 0.12 * sin(ph - 0.9);
          vec4 mv = viewMatrix * wp;
          gl_Position = projectionMatrix * mv;
          float glow = mix(0.22 + 0.5 * rim, 0.42 * (1.0 - tent), isTent) * (0.8 + 0.25 * pulse);
          vCol = aColor * glow * uVis * smoothstep(150.0, 70.0, -mv.z);
        }`,
      fragmentShader: /* glsl */`
        varying vec3 vCol;
        void main() { gl_FragColor = vec4(vCol, 1.0); }`,
    });
    jellies = new THREE.InstancedMesh(g, jellyMat, NJ);
    jellies.name = 'life-jellies'; jellies.frustumCulled = false; jellies.visible = false; jellies.renderOrder = 4;
    scene.add(jellies);
  }
  function seedJellies() {
    const m = jellies.instanceMatrix.array;
    for (let i = 0; i < NJ; i++) {
      const a = rand() * TAU, r = i < 7 ? rr(9, 20) : rr(18, 52);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const y = Math.max(groundY(x, z), -0.3) + (i < 7 ? rr(4.5, 9) : rr(7, 22));
      const s = rr(0.8, 1.9);
      setHeadingMat(m, i * 16, Math.sin(a), 0, Math.cos(a), 0, x, y, z, s);
    }
    jellies.instanceMatrix.needsUpdate = true;
  }
  seedJellies();
  function updateJellies(dt, t, day) {
    const vis = Math.min(1, Math.max(0, (0.3 - day) / 0.28));
    jellies.visible = vis > 0.004;
    if (!jellies.visible) return;
    jellyMat.uniforms.uTime.value = t;
    jellyMat.uniforms.uVis.value = vis * vis * (3 - 2 * vis);
  }

  return {
    whalePos,
    reseed: seedJellies,
    update(dt, t, day) { updateWhales(dt, t, day); updateJellies(dt, t, day); },
  };
}
