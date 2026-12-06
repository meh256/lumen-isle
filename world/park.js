// world/park.js — Lumen Park: the fairground at the east end of Park Avenue.
// Rideable Ferris wheel + carousel (stand on a glowing star pad ~1 s to board; squeeze / trigger / E to hop off),
// a roller coaster to watch, a balloon-pop booth that pays coins, and lots of night lights.
// Draw calls (9): statics, signs, wheel, gondolas, carousel, coaster train, balloons+balls, light pools*, sparkles*  (* night only).
// Geometry lives in park/{kit,static,rides}.js, layout in park/plan.js. No per-frame allocations.
// Debug: window.__lumenPark { state(), ride('ferris'|'carousel'), exit(), popAll(), stats }; ?parkride=ferris|carousel auto-boards.
import * as THREE from 'three';
import { U } from './env/util.js';
import { PARK } from './village/layout.js';
import { P, BRIGHT } from './park/plan.js';
import { buildStatic } from './park/static.js';
import { buildWheel, buildGondola, buildCarousel, buildCar, buildBalloon, bobPhase } from './park/rides.js';

const TAU = Math.PI * 2;
const WRAP = Math.PI * 4 * 50;            // shader time wraps here (all shader frequencies are multiples of 0.5)
const wrapPi = (a) => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };

// Lambert + vertex colours + emissive from the `glow` attribute. `tint` is an fx code: 0 steady night glow,
// (0..1] twinkle phase, 2 = always-on pulse (boarding pads). Optional `bob` attribute bobs carousel animals.
function parkMat(uGlow, uPT, bob = false) {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uGlow = uGlow; sh.uniforms.uPT = uPT;
    sh.vertexShader = 'attribute float glow;\nattribute float tint;\nvarying float vGlow;\nvarying float vFx;\n' + (bob ? 'attribute float bob;\nuniform float uPT;\n' : '')
      + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow; vFx = tint;\n'
        + (bob ? `if (bob > 0.5) transformed.y += ${P.carousel.bobAmp.toFixed(3)} * sin(uPT * ${P.carousel.bobW.toFixed(2)} + bob);\n` : ''));
    sh.fragmentShader = 'uniform float uGlow;\nuniform float uPT;\nvarying float vGlow;\nvarying float vFx;\n'
      + sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float pk = uGlow;
        if (vFx > 1.5) pk = 0.5 + 0.3 * sin(uPT * 3.5);
        else if (vFx > 0.0) pk *= 0.55 + 0.45 * sin(uPT * 3.0 + vFx * 6.2832);
        totalEmissiveRadiance += vColor.rgb * (pk * vGlow);`);
  };
  mat.customProgramCacheKey = () => 'lumen-park-' + (bob ? 1 : 0);
  return mat;
}

export async function init(ctx) {
  const { scene, params, rig } = ctx;
  const OX = PARK.x, OY = PARK.y, OZ = PARK.z;
  const W = P.wheel, CA = P.carousel;
  const uGlow = { value: 0.15 }, uPT = { value: 0 };
  const tris = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3;
  const stats = {};

  // ---------------------------------------------------------------- static mesh + signs
  const B = buildStatic();
  const fixed = (m, name) => { m.name = name; m.position.set(OX, OY, OZ); m.matrixAutoUpdate = false; m.updateMatrix(); scene.add(m); m.updateMatrixWorld(true); return m; };
  const mat = parkMat(uGlow, uPT);
  fixed(new THREE.Mesh(B.geo, mat), 'park-statics'); stats.statics = tris(B.geo);
  const signMat = new THREE.MeshLambertMaterial({ map: B.signTex, emissive: 0xffffff, emissiveMap: B.signTex, emissiveIntensity: 0.05 });
  B.signGeo.computeBoundingSphere();
  fixed(new THREE.Mesh(B.signGeo, signMat), 'park-signs'); stats.signs = tris(B.signGeo);

  const colliders = ctx.get('colliders');
  if (colliders) for (const c of B.colliders) { if (c.t === 'box') colliders.addBox(OX + c.x, OZ + c.z, c.hx, c.hz, c.yaw, c.tag); else colliders.addCircle(OX + c.x, OZ + c.z, c.r, c.tag); }

  // ---------------------------------------------------------------- Ferris wheel
  const wheelGeo = buildWheel();
  const wheel = new THREE.Mesh(wheelGeo, mat); wheel.name = 'park-wheel';
  wheel.position.set(OX + W.x, OY + W.hubY, OZ + W.z); scene.add(wheel); stats.wheel = tris(wheelGeo);
  const gondGeo = buildGondola();
  const gondolas = fixed(new THREE.InstancedMesh(gondGeo, mat, W.n), 'park-gondolas');
  gondolas.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  gondolas.boundingSphere = new THREE.Sphere(new THREE.Vector3(W.x, W.hubY - 1, W.z), W.R + 3);
  const _col = new THREE.Color(), _m = new THREE.Matrix4();
  for (let i = 0; i < W.n; i++) { gondolas.setMatrixAt(i, _m.identity()); gondolas.setColorAt(i, _col.set(BRIGHT[i % 8])); }
  stats.gondolas = tris(gondGeo) * W.n;
  const W_OMEGA = TAU / W.period;
  let wheelA = 0;
  function placeGondolas() {
    const a = gondolas.instanceMatrix.array;
    for (let i = 0; i < W.n; i++) {
      const ph = (i / W.n) * TAU - wheelA, o = i * 16;
      a[o + 12] = W.x; a[o + 13] = W.hubY + W.R * Math.sin(ph); a[o + 14] = W.z + W.R * Math.cos(ph);
    }
    gondolas.instanceMatrix.needsUpdate = true;
  }

  // ---------------------------------------------------------------- carousel
  const carGeo = buildCarousel();
  const carousel = new THREE.Mesh(carGeo, parkMat(uGlow, uPT, true)); carousel.name = 'park-carousel';
  carousel.position.set(OX + CA.x, OY, OZ + CA.z); scene.add(carousel); stats.carousel = tris(carGeo);
  carGeo.boundingSphere.radius += 0.3;
  const C_OMEGA = TAU / CA.period;
  let carA = 0;

  // ---------------------------------------------------------------- coaster train
  const TB = B.coaster.table, CARS = 3, CAR_GAP = 1.32;
  const trainGeo = buildCar();
  const train = fixed(new THREE.InstancedMesh(trainGeo, mat, CARS), 'park-train');
  train.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  train.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 5, 0), 16.5);
  stats.train = tris(trainGeo) * CARS;
  let trainS = 0, trainV = 2, whooshArmed = true;
  function placeTrain() {
    const a = train.instanceMatrix.array, n = TB.n;
    for (let c = 0; c < CARS; c++) {
      let s = (trainS - c * CAR_GAP) / TB.ds; s = ((s % n) + n) % n;
      const i0 = Math.floor(s) % n, i1 = (i0 + 1) % n, f = s - Math.floor(s), g = 1 - f, o = c * 16;
      let tx = TB.tx[i0] * g + TB.tx[i1] * f, ty = TB.ty[i0] * g + TB.ty[i1] * f, tz = TB.tz[i0] * g + TB.tz[i1] * f;
      let ux = TB.ux[i0] * g + TB.ux[i1] * f, uy = TB.uy[i0] * g + TB.uy[i1] * f, uz = TB.uz[i0] * g + TB.uz[i1] * f;
      let l = 1 / Math.hypot(tx, ty, tz); tx *= l; ty *= l; tz *= l;
      l = 1 / Math.hypot(ux, uy, uz); ux *= l; uy *= l; uz *= l;
      const sx = ty * uz - tz * uy, sy = tz * ux - tx * uz, sz = tx * uy - ty * ux;
      a[o] = tx; a[o + 1] = ty; a[o + 2] = tz; a[o + 3] = 0;
      a[o + 4] = ux; a[o + 5] = uy; a[o + 6] = uz; a[o + 7] = 0;
      a[o + 8] = sx; a[o + 9] = sy; a[o + 10] = sz; a[o + 11] = 0;
      a[o + 12] = TB.px[i0] * g + TB.px[i1] * f + ux * 0.05; a[o + 13] = TB.py[i0] * g + TB.py[i1] * f + uy * 0.05; a[o + 14] = TB.pz[i0] * g + TB.pz[i1] * f + uz * 0.05; a[o + 15] = 1;
    }
    train.instanceMatrix.needsUpdate = true;
  }
  const trainY = () => { const n = TB.n; let s = trainS / TB.ds; s = ((s % n) + n) % n; return TB.py[Math.floor(s) % n]; };

  // ---------------------------------------------------------------- balloons (game wall + decoration) and throwing balls: one InstancedMesh
  const NB = B.balloons.length, ND = B.deco.length, NBALL = B.ballHomes.length, BALL_R = 0.07, BR = 0.19, BRY = 0.23;
  const balloonGeo = buildBalloon();
  const balloons = fixed(new THREE.InstancedMesh(balloonGeo, mat, NB + ND + NBALL), 'park-balloons');
  balloons.instanceMatrix.setUsage(THREE.DynamicDrawUsage); balloons.frustumCulled = false;
  stats.balloons = tris(balloonGeo) * (NB + ND + NBALL);
  const bScale = new Float32Array(NB).fill(1), bTarget = new Float32Array(NB).fill(1), bDelay = new Float32Array(NB);
  const bWorld = B.balloons.map((b) => new THREE.Vector3(OX + b.x, OY + b.y, OZ + b.z));
  const boothPos = new THREE.Vector3(OX + P.booth.x, OY + 1.8, OZ + P.booth.z);
  const BALL_COLS = [0xff5a5a, 0xffd23a, 0x5ad0ff, 0x7be07a, 0xff8ad0];
  function setInst(i, x, y, z, sx, sy) {
    const a = balloons.instanceMatrix.array, o = i * 16;
    a[o] = sx; a[o + 1] = 0; a[o + 2] = 0; a[o + 3] = 0; a[o + 4] = 0; a[o + 5] = sy; a[o + 6] = 0; a[o + 7] = 0;
    a[o + 8] = 0; a[o + 9] = 0; a[o + 10] = sx; a[o + 11] = 0; a[o + 12] = x; a[o + 13] = y; a[o + 14] = z; a[o + 15] = 1;
  }
  for (let i = 0; i < NB; i++) { const b = B.balloons[i]; setInst(i, b.x, b.y, b.z, BR, BRY); balloons.setColorAt(i, _col.set(b.c)); }
  for (let i = 0; i < ND; i++) { const d = B.deco[i]; setInst(NB + i, d.x, d.y, d.z, 0.2, 0.25); balloons.setColorAt(NB + i, _col.set(d.c)); }
  for (let i = 0; i < NBALL; i++) { const h = B.ballHomes[i]; setInst(NB + ND + i, h.x, h.y, h.z, BALL_R, BALL_R); balloons.setColorAt(NB + ND + i, _col.set(BALL_COLS[i % 5])); }
  balloons.instanceColor.needsUpdate = true;

  // balls are empty Object3Ds driven by the interactions physics; we only mirror them into the InstancedMesh
  const balls = [];
  let interact = ctx.get('interact');
  function setupBalls() {
    if (balls.length || !interact?.addGrabbable) return;
    for (let i = 0; i < NBALL; i++) {
      const h = B.ballHomes[i], o = new THREE.Object3D(); o.name = 'park-ball-' + i;
      o.position.set(OX + h.x, OY + h.y, OZ + h.z);
      let body = null;
      try { body = interact.addGrabbable(o, { kind: 'ball', radius: BALL_R, mass: 0.3, restitution: 0.6, homeAfter: 6, color: BALL_COLS[i % 5] }); } catch (e) { console.warn('[park] ball', e); }
      if (!body) return;
      balls.push({ body, prev: o.position.clone(), last: new THREE.Vector3(1e9, 0, 0), away: 0 });
    }
    try { for (const s of B.physStatics) interact.addStatic?.({ x: OX + s.x, y: OY + s.y, z: OZ + s.z, yaw: 0, hx: s.hx, hy: s.hy, hz: s.hz, restitution: 0.45 }); } catch (e) { console.warn('[park] statics', e); }
  }
  setupBalls();
  ctx.on('service', (name) => { if (name === 'interact') { interact = ctx.get('interact'); setupBalls(); } });

  let popped = 0, lastPopT = -99, refillAt = -1, gameT = 0, totalPops = 0, coinsPaid = 0;
  function pay(n, pos) {
    coinsPaid += n;
    const build = ctx.get('build'), audio = ctx.get('audio');
    let ok = false;
    try { if (build?.addCoins) { build.addCoins(n, pos); ok = true; } } catch (e) { console.warn('[park] coins', e); }
    if (!ok || build.addCoins.length < 2) { try { audio?.tone?.(1568, { position: pos, duration: 0.3, type: 'glass', volume: 0.5 }); } catch (e) { /* no audio */ } }
    ctx.emit('park-coins', { coins: n, position: pos });
  }
  function pop(i, quiet = false) {
    if (bTarget[i] === 0) return;
    bTarget[i] = 0; bScale[i] = 0; popped++; totalPops++; lastPopT = gameT;
    const b = B.balloons[i], pos = bWorld[i];
    setInst(i, b.x, b.y, b.z, 0, 0); balloons.instanceMatrix.needsUpdate = true;
    try { interact?.burst?.(pos, b.c, 16, 2.4, 0.25, 0.6, 0.022, 0.8); } catch (e) { /* fx optional */ }
    if (!quiet) { try { ctx.get('audio')?.play?.('pop', { position: pos, volume: 1.1, pitch: 0.9 + Math.random() * 0.4 }); } catch (e) { /* */ } }
    pay(5, pos);
    if (popped >= NB) {
      refillAt = gameT + 8;
      pay(20, boothPos);
      try { ctx.get('audio')?.play?.('chime', { position: boothPos, volume: 0.9 }); for (let k = 0; k < 4; k++) interact?.burst?.(boothPos, BRIGHT[(k * 3) % 8], 14, 3.2, 0.6, 1.1, 0.026, 0.6); } catch (e) { /* */ }
    }
  }
  function refill() {
    for (let i = 0; i < NB; i++) if (bTarget[i] === 0) { bTarget[i] = 1; bDelay[i] = (i % 5) * 0.07 + Math.floor(i / 5) * 0.05; }
    popped = 0; refillAt = -1;
  }
  function updateGame(dt) {
    gameT += dt;
    if (refillAt > 0 && gameT >= refillAt) refill();
    else if (popped > 0 && popped < NB && gameT - lastPopT > 30) refill();
    let dirty = false;
    for (let i = 0; i < NB; i++) {            // inflate
      if (bTarget[i] === 1 && bScale[i] < 1) {
        if (bDelay[i] > 0) { bDelay[i] -= dt; continue; }
        bScale[i] = Math.min(1, bScale[i] + dt * 2.6);
        const b = B.balloons[i], s = bScale[i], k = s < 1 ? s * (1.25 - 0.25 * s) : 1;
        setInst(i, b.x, b.y, b.z, BR * k, BRY * k); dirty = true;
      }
    }
    for (let j = 0; j < balls.length; j++) {
      const bl = balls[j], body = bl.body, p = body.pos;
      if (!body.held && !body.asleep && body.vel.lengthSq() > 0.3) {
        // swept test: segment prev → p against each live balloon
        const ax = bl.prev.x, ay = bl.prev.y, az = bl.prev.z, dx = p.x - ax, dy = p.y - ay, dz = p.z - az, l2 = dx * dx + dy * dy + dz * dz;
        if (Math.abs(p.x - boothPos.x) < 3.5 && Math.abs(p.z - boothPos.z) < 3.5) {
          for (let i = 0; i < NB; i++) {
            if (bTarget[i] === 0 || bScale[i] < 0.8) continue;
            const c = bWorld[i];
            let t = l2 > 1e-8 ? ((c.x - ax) * dx + (c.y - ay) * dy + (c.z - az) * dz) / l2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
            const ex = ax + dx * t - c.x, ey = ay + dy * t - c.y, ez = az + dz * t - c.z, rr = BR + BALL_R + 0.02;
            if (ex * ex + ey * ey * 0.75 + ez * ez < rr * rr) { pop(i); body.vel.multiplyScalar(0.7); break; }
          }
        }
      }
      bl.prev.copy(p);
      // strays that came to rest near (but not at) home never trip the interactions module's 1 m rule → bring them back ourselves
      if (!body.held && body.asleep && p.distanceToSquared(body.home) > 0.01) {
        bl.away += dt;
        if (bl.away > 7) { p.copy(body.home); body.vel.set(0, 0, 0); body.angVel?.set(0, 0, 0); bl.away = 0; }
      } else bl.away = 0;
      if (bl.last.x !== p.x || bl.last.y !== p.y || bl.last.z !== p.z) {
        bl.last.copy(p); setInst(NB + ND + j, p.x - OX, p.y - OY, p.z - OZ, BALL_R, BALL_R); dirty = true;
      }
    }
    if (dirty) balloons.instanceMatrix.needsUpdate = true;
  }

  // ---------------------------------------------------------------- night: light pools on the ground + firework sparkles
  let pools;
  {
    const g = new THREE.CircleGeometry(1, 16); g.rotateX(-Math.PI / 2);
    const n = g.attributes.position.count, col = new Float32Array(n * 3);
    col[0] = col[1] = col[2] = 1;
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const pm = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    pools = new THREE.InstancedMesh(g, pm, B.pools.length);
    const q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    B.pools.forEach((l, i) => { pools.setMatrixAt(i, _m.compose(p.set(l.x, 0.09, l.z), q, s.set(l.r, 1, l.r))); pools.setColorAt(i, _col.set(l.color)); });
    fixed(pools, 'park-light-pools'); pools.computeBoundingSphere(); pools.renderOrder = 4; pools.visible = false;
    stats.pools = 16 * B.pools.length;
  }
  let sparks; const uNight = { value: 0 };
  {
    const BURSTS = 6, PER = 40, n = BURSTS * PER, dir = new Float32Array(n * 3), seed = new Float32Array(n * 2), pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1, a = Math.random() * TAU, s = Math.sqrt(1 - u * u);
      dir[i * 3] = Math.cos(a) * s; dir[i * 3 + 1] = u; dir[i * 3 + 2] = Math.sin(a) * s;
      seed[i * 2] = Math.floor(i / PER); seed[i * 2 + 1] = Math.random();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('dir', new THREE.BufferAttribute(dir, 3)); g.setAttribute('seed', new THREE.BufferAttribute(seed, 2));
    const sm = new THREE.ShaderMaterial({
      uniforms: { uPT, uNight }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      vertexShader: `
        attribute vec3 dir; attribute vec2 seed; uniform float uPT; uniform float uNight;
        varying vec3 vCol; varying float vA;
        float hash(float n) { return fract(sin(n) * 43758.5453); }
        void main() {
          float b = seed.x, per = 3.4 + b * 0.53, tt = uPT / per + b * 0.37, cyc = floor(tt), ph = fract(tt);
          float h1 = hash(cyc * 12.9898 + b * 78.233), h2 = hash(cyc * 39.346 + b * 11.135), h3 = hash(cyc * 7.77 + b * 3.1);
          vec3 c = vec3((h1 - 0.5) * 24.0, 17.0 + h2 * 7.0, (h3 - 0.5) * 24.0);
          float e = 1.0 - exp(-4.5 * ph);
          vec3 p = c + dir * (3.4 * e * (0.55 + 0.45 * seed.y)) - vec3(0.0, 2.4 * ph * ph, 0.0);
          float on = step(0.45, hash(cyc * 1.7 + b * 5.3));
          vA = (1.0 - ph) * (1.0 - ph) * uNight * on * (0.6 + 0.4 * sin(uPT * 20.0 + seed.y * 40.0));
          vCol = 0.55 + 0.45 * cos(6.2832 * (h1 + h3 + vec3(0.0, 0.33, 0.67)));
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(260.0 * (0.5 + seed.y) / -mv.z, 2.0, 14.0);
        }`,
      fragmentShader: `
        varying vec3 vCol; varying float vA;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.08, d) * vA;
          if (a < 0.004) discard;
          gl_FragColor = vec4(vCol * a * 1.6, 1.0);
        }`,
    });
    sparks = new THREE.Points(g, sm); sparks.frustumCulled = false; sparks.visible = false; sparks.renderOrder = 5;
    fixed(sparks, 'park-sparkles'); stats.sparkles = n;
  }
  stats.total = stats.statics + stats.signs + stats.wheel + stats.gondolas + stats.carousel + stats.train + stats.balloons + stats.pools;
  stats.drawCalls = 9;

  // ---------------------------------------------------------------- rides
  const _h = new THREE.Vector3(), _v = new THREE.Vector3(), _tp = new THREE.Vector3();
  const wheelPos = new THREE.Vector3(OX + W.x, OY + 2, OZ + W.z), carPos = new THREE.Vector3(OX + CA.x, OY + 2, OZ + CA.z);
  const CO = P.coaster, _e = new THREE.Euler();
  const PADS = {
    coaster: { x: OX + CO.pad.x, z: OZ + CO.pad.z, r: CO.pad.r, dwell: 0, armed: true },
    ferris: { x: OX + W.pad.x, z: OZ + W.pad.z, r: W.pad.r, dwell: 0, armed: true },
    carousel: { x: OX + CA.pad.x, z: OZ + CA.pad.z, r: CA.pad.r, dwell: 0, armed: true },
  };
  const PAD_ANGLE = Math.atan2(CA.pad.x - CA.x, CA.pad.z - CA.z);       // carousel angle (sin→x, cos→z) of the pad
  const ride = { kind: null, T: 0, idx: 0, travelled: 0, total: 0, lx: 0, lz: 0, ox: 0, oz: 0, yaw0: 0, a0: 0, cooldown: 0 };
  const sfx = (name, pos, volume = 1, pitch = 1) => { try { ctx.get('audio')?.play?.(name, { position: pos, volume, pitch }); } catch (e) { /* */ } };

  const rideObj = {
    // called by the player module every frame while seated (before our own update → look one dt ahead)
    update(dt, r) {
      if (ride.kind === 'ferris') {
        const ph = (ride.idx / W.n) * TAU - (wheelA + W_OMEGA * dt);
        r.position.set(OX + W.x - ride.ox, OY + W.hubY + W.R * Math.sin(ph) - W.drop + 0.05, OZ + W.z + W.R * Math.cos(ph) - ride.oz);
      } else if (ride.kind === 'carousel') {
        const th = carA + C_OMEGA * dt, phi = (ride.idx / CA.n) * TAU + th, yaw = ride.yaw0 + (th - ride.a0), c = Math.cos(yaw), s = Math.sin(yaw);
        const bob = CA.bobAmp * Math.sin(((T + dt) % WRAP) * CA.bobW + bobPhase(ride.idx));
        r.rotation.y = yaw;
        r.position.set(
          OX + CA.x - CA.seatBack * Math.cos(phi) + CA.seatR * Math.sin(phi) - (ride.lx * c + ride.lz * s),
          OY + CA.deckY + CA.seatY + bob - 0.35,
          OZ + CA.z + CA.seatBack * Math.sin(phi) + CA.seatR * Math.cos(phi) - (-ride.lx * s + ride.lz * c));
      } else if (ride.kind === 'coaster') {
        // front car, one dt ahead. The rig only turns (yaw follows the track heading): no pitch or roll, which keeps it comfortable.
        const n = TB.n; let q = (trainS + trainV * dt) / TB.ds; q = ((q % n) + n) % n;
        const i0 = Math.floor(q) % n, i1 = (i0 + 1) % n, f = q - Math.floor(q), g = 1 - f;
        const tx = TB.tx[i0] * g + TB.tx[i1] * f, tz = TB.tz[i0] * g + TB.tz[i1] * f;
        let want = Math.atan2(-tx, -tz) + ride.yaw0, d = wrapPi(want - r.rotation.y);
        r.rotation.y += d * Math.min(1, dt * 6);                       // eased, so the kinks in the track don't snap the view
        const c = Math.cos(r.rotation.y), s = Math.sin(r.rotation.y);
        r.position.set(OX + TB.px[i0] * g + TB.px[i1] * f - (ride.lx * c + ride.lz * s), OY + TB.py[i0] * g + TB.py[i1] * f + CO.seat, OZ + TB.pz[i0] * g + TB.pz[i1] * f - (-ride.lx * s + ride.lz * c));
      }
    },
  };
  function board(kind, force = false) {
    const player = ctx.get('player');
    if (!player || (player.ride && !force) || ride.kind) return false;
    // where the head sits inside the play space (so the head, not the room centre, lands on the seat)
    try { player.headPosition(_h); rig.updateMatrixWorld(true); rig.worldToLocal(_h); } catch (e) { _h.set(0, 0, 0); }
    ride.lx = Number.isFinite(_h.x) ? _h.x : 0; ride.lz = Number.isFinite(_h.z) ? _h.z : 0;
    ride.kind = kind; ride.T = 0; ride.travelled = 0;
    if (kind === 'ferris') {
      let best = 0, bd = 9;
      for (let i = 0; i < W.n; i++) { const d = Math.abs(wrapPi((i / W.n) * TAU - wheelA + Math.PI / 2)); if (d < bd) { bd = d; best = i; } }
      ride.idx = best;
      let d0 = ((best / W.n) * TAU - wheelA + Math.PI / 2) % TAU; if (d0 < 0) d0 += TAU;     // angle until that gondola is at the bottom
      ride.total = d0 < Math.PI ? d0 + TAU : d0;
      const c = Math.cos(rig.rotation.y), s = Math.sin(rig.rotation.y);
      ride.ox = ride.lx * c + ride.lz * s; ride.oz = -ride.lx * s + ride.lz * c;
    } else if (kind === 'coaster') {
      // sit in the front car wherever the train is; the hop happens inside a quick fade-to-black
      ride.total = TB.length; ride.idx = 0;
      let hy = 0; try { hy = _e.setFromQuaternion(ctx.camera.quaternion, 'YXZ').y; } catch (e) { hy = 0; }
      ride.yaw0 = ctx.isXR?.() ? -hy : 0;                                // so "forward on the track" is where you were already looking
      try { player.teleportTo(_tp.set(rig.position.x, OY, rig.position.z), { fade: true }); } catch (e) { /* */ }
      setTimeout(() => { if (ride.kind === 'coaster') { const n = TB.n, i0 = Math.floor(((trainS / TB.ds) % n + n) % n); rig.rotation.y = Math.atan2(-TB.tx[i0], -TB.tz[i0]) + ride.yaw0; player.ride = rideObj; } }, 120);
      sfx('chime', _tp, 0.8, 0.8);
      try { player.haptic?.('both', 0.5, 60); } catch (e) { /* */ }
      ctx.emit('park-ride', { kind, on: true });
      return true;
    } else {
      let best = 0, bd = 9;
      for (let i = 0; i < CA.n; i++) { const d = Math.abs(wrapPi((i / CA.n) * TAU + carA - PAD_ANGLE)); if (d < bd) { bd = d; best = i; } }
      ride.idx = best; ride.total = TAU * 2; ride.a0 = carA;
      if (!ctx.isXR?.()) rig.rotation.y = (best / CA.n) * TAU + carA - Math.PI / 2;           // desktop: face the way we travel
      ride.yaw0 = rig.rotation.y;
    }
    player.ride = rideObj;
    sfx('chime', kind === 'ferris' ? wheelPos : carPos, 0.8, kind === 'ferris' ? 1 : 1.25);
    try { player.haptic?.('both', 0.5, 60); } catch (e) { /* */ }
    ctx.emit('park-ride', { kind, on: true });
    return true;
  }
  function exit() {
    if (!ride.kind) return false;
    const kind = ride.kind, pad = PADS[kind], player = ctx.get('player');
    ride.kind = null; ride.cooldown = 1.5; pad.armed = false; pad.dwell = 0;
    if (player) {
      if (player.ride === rideObj) player.ride = null;
      _tp.set(pad.x, OY, pad.z);
      try { player.teleportTo(_tp); } catch (e) { rig.position.set(pad.x, OY, pad.z); }
      try { player.haptic?.('both', 0.3, 40); } catch (e) { /* */ }
    }
    sfx('whoosh', _tp, 0.4, 1.2);
    ctx.emit('park-ride', { kind, on: false });
    return true;
  }
  const wantOut = () => { if (ride.kind && ride.T > 1.0) exit(); };
  ctx.on('squeezedown', wantOut); ctx.on('triggerdown', wantOut);
  addEventListener('keydown', (e) => { if (e.code === 'KeyE') wantOut(); });

  function updateRides(dt) {
    const player = ctx.get('player');
    if (ride.kind) {
      if (!player || (player.ride !== rideObj && !(ride.kind === 'coaster' && ride.T < 0.5))) { ride.kind = null; return; }   // someone else released the player
      ride.T += dt; ride.travelled += (ride.kind === 'ferris' ? W_OMEGA : ride.kind === 'coaster' ? trainV : C_OMEGA) * dt;
      if (ride.kind === 'coaster' && player.haptic && trainV > 4.5 && ((ride.T * 12) | 0) % 3 === 0) { try { player.haptic('both', Math.min(0.5, (trainV - 4) * 0.12), 20); } catch (e) { /* */ } }   // rumble on the drops
      if (ride.travelled >= ride.total) exit();
      return;
    }
    if (ride.cooldown > 0) ride.cooldown -= dt;
    if (!player?.headPosition) return;
    player.headPosition(_h);
    for (const k in PADS) {
      const pad = PADS[k], dx = _h.x - pad.x, dz = _h.z - pad.z, d2 = dx * dx + dz * dz;
      const inside = d2 < pad.r * pad.r && _h.y > OY - 0.5 && _h.y < OY + 2.6;
      if (!inside) { pad.dwell = 0; if (d2 > (pad.r + 0.35) * (pad.r + 0.35)) pad.armed = true; continue; }
      if (!pad.armed || ride.cooldown > 0 || player.ride) continue;
      pad.dwell += dt;
      if (pad.dwell >= 1.0) { pad.dwell = 0; board(k); break; }
    }
  }

  // ---------------------------------------------------------------- carousel organ (quiet, only when you are close)
  const E5 = 659.25, G5 = 783.99, C6 = 1046.5, D5 = 587.33, F5 = 698.46, A5 = 880, B5 = 987.77, C5 = 523.25, D6 = 1174.66, E6 = 1318.5;
  const TUNE = [C5, E5, G5, C6, G5, E5, D5, F5, A5, G5, F5, D5, E5, G5, C6, E6, C6, G5, F5, A5, D6, C6, B5, G5, C5, E5, G5, C6, G5, E5, A5, F5, D5, G5, B5, D6, E6, C6, G5, E5, G5, C6, D6, B5, G5, C6, 0, 0];
  const BASS = [130.81, 146.83, 130.81, 174.61, 130.81, 174.61, 196.0, 130.81, 130.81, 146.83, 196.0, 130.81, 130.81, 196.0, 130.81, 130.81];
  let tuneT = 0, tuneI = 0;
  const noteOpt = { position: carPos, duration: 0.5, type: 'pluck', volume: 0.16, refDistance: 4, reverb: 0.2 }, bassOpt = { position: carPos, duration: 0.8, type: 'soft', volume: 0.14, refDistance: 4, reverb: 0.2 };
  function updateMusic(dt) {
    const audio = ctx.get('audio'), player = ctx.get('player');
    if (!audio?.tone || audio.ctx?.state !== 'running' || !player?.headPosition) return;
    tuneT -= dt; if (tuneT > 0) return;
    tuneT += 0.27; if (tuneT < -1) tuneT = 0;
    player.headPosition(_v);
    const d2 = (_v.x - carPos.x) * (_v.x - carPos.x) + (_v.z - carPos.z) * (_v.z - carPos.z);
    if (d2 > 15 * 15) return;
    const riding = ride.kind === 'carousel', vol = riding ? 0.2 : 0.16, f = TUNE[tuneI % TUNE.length];
    try {
      noteOpt.volume = vol; bassOpt.volume = vol * 0.9;
      if (f) audio.tone(f, noteOpt);
      if (tuneI % 3 === 0) audio.tone(BASS[(tuneI / 3) % BASS.length], bassOpt);
    } catch (e) { /* */ }
    tuneI++;
  }

  // ---------------------------------------------------------------- frame update
  let T = 0, wantRide = params.get('parkride');
  function update(dt) {
    T += dt; uPT.value = T % WRAP;
    const night = U.night.value;
    uGlow.value = 0.16 + 1.3 * night; uNight.value = night;
    signMat.emissiveIntensity = 0.04 + 0.62 * night;
    pools.visible = night > 0.03; pools.material.opacity = 0.5 * night;
    sparks.visible = night > 0.3;

    wheelA += W_OMEGA * dt; if (wheelA > TAU) wheelA -= TAU;
    wheel.rotation.x = wheelA; placeGondolas();
    carA += C_OMEGA * dt; if (carA > TAU) { carA -= TAU; if (ride.kind === 'carousel') { ride.a0 -= TAU; } }
    carousel.rotation.y = carA;

    // coaster: chain-lift speed at the top, gravity does the rest
    const y = trainY();
    const target = Math.sqrt(1.9 * 1.9 + 2 * 3.4 * Math.max(0, TB.yMax - y)) * (ride.kind === 'coaster' ? 0.85 : 1);   // a touch gentler with a passenger
    trainV += (target - trainV) * Math.min(1, dt * 3);
    trainS += trainV * dt; if (trainS > TB.length) trainS -= TB.length;
    placeTrain();
    if (trainV > 5.2 && whooshArmed) {
      whooshArmed = false;
      const a = train.instanceMatrix.array; _v.set(OX + a[12], OY + a[13], OZ + a[14]);
      const pl = ctx.get('player');
      if (pl?.headPosition && pl.headPosition(_h).distanceToSquared(_v) < 22 * 22) sfx('whoosh', _v, 0.55, 0.8);
    } else if (trainV < 3) whooshArmed = true;

    updateGame(dt);
    updateRides(dt);
    updateMusic(dt);
    if (wantRide && T > 0.4 && ctx.get('player')) { const k = wantRide === 'carousel' || wantRide === 'coaster' ? wantRide : 'ferris'; wantRide = null; board(k, true); }
  }
  placeGondolas(); placeTrain();
  ctx.onUpdate(update);

  // ---------------------------------------------------------------- debug hooks
  const r2 = (n) => +n.toFixed(2);
  const api = {
    stats,
    state: () => ({
      ride: ride.kind, rideT: r2(ride.T), seat: ride.idx, turn: r2(ride.travelled / TAU), of: r2(ride.total / TAU),
      rig: rig.position.toArray().map(r2), rigYaw: r2(rig.rotation.y),
      wheelAngle: r2(wheelA), carouselAngle: r2(carA), train: { s: r2(trainS), v: r2(trainV), lap: r2(TB.length) },
      balloons: { up: NB - popped, popped, totalPops, coinsPaid, refillIn: refillAt > 0 ? r2(refillAt - gameT) : null },
      balls: balls.map((b) => ({ p: b.body.pos.toArray().map(r2), held: !!b.body.held, asleep: b.body.asleep })),
      night: r2(U.night.value), colliders: B.colliders.length, tris: stats.total, drawCalls: stats.drawCalls,
    }),
    ride: (kind = 'ferris') => { if (ride.kind) exit(); ride.cooldown = 0; return board(kind === 'carousel' || kind === 'coaster' ? kind : 'ferris', true); },
    exit,
    popAll: () => { for (let i = 0; i < NB; i++) pop(i, i > 2); return popped; },
    pop: (i) => pop(i),
    tick: (sec = 1) => { for (let k = 0, n = Math.round(sec * 30); k < n; k++) { if (ride.kind) rideObj.update(1 / 30, rig); update(1 / 30); } rig.updateMatrixWorld(true); return api.state(); },   // fast-forward (tests)
    refill,
  };
  window.__lumenPark = api;
  ctx.provide?.('park', { center: new THREE.Vector3(OX, OY, OZ), radius: PARK.r, gate: new THREE.Vector3(PARK.gate.x, OY, PARK.gate.z), ride: api.ride, exit, isRiding: () => !!ride.kind });
  ctx.log?.('park ready', JSON.stringify(stats));
}
