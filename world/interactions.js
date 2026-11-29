// world/interactions.js — OWNER: interactions agent. See CONTRACT.md.
// Hands-on things: grab/throw system (`interact` service), custom physics, glowing orbs, crystal
// xylophone + mallets, gong, skipping stones, stackable blocks, wish lanterns.
// Debug: window.__lumenInteract (simulateThrow, strikeBar, strikeGong, launchLantern, state) and ?demo.
import { createPhysics } from './interact/physics.js';
import { createFx } from './interact/fx.js';
import { createExtras } from './interact/extras.js';

export async function init(ctx) {
  const { THREE, scene, camera, params } = ctx;
  const V3 = THREE.Vector3, Q = THREE.Quaternion;
  const _v = new V3(), _v2 = new V3(), _v3 = new V3(), _q = new Q(), _q2 = new Q(), _m = new THREE.Matrix4(), _s = new V3(), _c = new THREE.Color();
  const UP = new V3(0, 1, 0);
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  let T = 0; // sim time

  // ───────────────────────── services (always fetched at use time) ─────────────────────────
  const terrainH = (x, z) => {
    const t = ctx.get('terrain');
    if (!t || !t.getHeight) return 0;
    const h = t.getHeight(x, z);
    return h === h && Math.abs(h) < 1e4 ? h + floorLift(x, z, t) : 0;
  };
  // The plaza is paved with ~5 cm thick stones that terrain.getHeight doesn't include: rest things on top of them.
  function floorLift(x, z, t) {
    const p = t.plaza;
    if (!p || !t.standingStones) return 0;
    const r = Math.hypot(x - p.x, z - p.z);
    return r < 1.8 ? 0.062 : r < 7.9 ? 0.052 : r < 8.2 ? 0.052 * (8.2 - r) / 0.3 : 0;
  }
  function haptic(hand, intensity, ms) {
    if (!hand) return;
    try {
      const p = ctx.get('player');
      if (p && p.haptic) p.haptic(hand.c || hand, intensity, ms);
      else { const a = hand.c && hand.c.gamepad && hand.c.gamepad.hapticActuators; if (a && a[0] && a[0].pulse) a[0].pulse(Math.min(1, intensity), ms); }
    } catch { /* best effort */ }
  }

  // Tiny fallback synth, used only when the audio service is missing.
  let fbAC = null, fbOut = null, fbNoise = null;
  function fallbackAC() {
    if (fbAC) return fbAC;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      fbAC = new AC(); fbOut = fbAC.createGain(); fbOut.gain.value = 0.3; fbOut.connect(fbAC.destination);
      fbNoise = fbAC.createBuffer(1, 4096, fbAC.sampleRate);
      const d = fbNoise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    } catch { fbAC = null; }
    return fbAC;
  }
  function fbBeep(freq, vol, dur, type = 'sine') {
    const ac = fallbackAC(); if (!ac) return;
    if (ac.state === 'suspended') ac.resume().catch(() => {});
    const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime;
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.001, vol), t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(fbOut); o.start(t); o.stop(t + dur + 0.05);
  }
  function fbNoiseHit(vol, dur, freq) {
    const ac = fallbackAC(); if (!ac) return;
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(), t = ac.currentTime;
    s.buffer = fbNoise; s.loop = true; f.type = 'bandpass'; f.frequency.value = freq;
    g.gain.setValueAtTime(Math.max(0.001, vol), t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(fbOut); s.start(t); s.stop(t + dur + 0.05);
  }
  const hasAudio = () => { const a = ctx.get('audio'); return a && typeof a.play === 'function' && a.ctx !== null ? a : null; };
  function sfx(name, pos, volume = 1, pitch = 1) {
    try {
      const a = hasAudio();
      if (a) { a.play(name, { position: pos ? pos.clone() : undefined, volume, pitch }); return; }
      if (name === 'gong') { for (const f of [82, 123.5, 167, 221, 310]) fbBeep(f * pitch, volume * 0.5, 4); }
      else if (name === 'splash') fbNoiseHit(volume * 0.6, 0.35, 1800 * pitch);
      else if (name === 'impact') fbNoiseHit(volume * 0.5, 0.08, 500 * pitch);
      else if (name === 'chime' || name === 'pickup') fbBeep(880 * pitch, volume * 0.3, 0.5);
      else fbNoiseHit(volume * 0.25, 0.06, 1200 * pitch);
    } catch { /* audio optional */ }
  }
  function tone(freq, pos, volume = 0.5, duration = 1.6, type = 'crystal') {
    try {
      const a = hasAudio();
      if (a && a.tone) { a.tone(freq, { position: pos ? pos.clone() : undefined, duration, type, volume }); return; }
      fbBeep(freq, volume * 0.6, duration); fbBeep(freq * 2, volume * 0.15, duration * 0.5, 'triangle');
    } catch { /* audio optional */ }
  }

  // ───────────────────────── fx + physics ─────────────────────────
  const fx = createFx(ctx);
  const WHITE = 0xffffff, WATERC = 0xbfefff;
  const QX = new Q().setFromAxisAngle(new V3(0, 1, 0), Math.PI / 2); // ring plane facing ±X

  let skipLabel = null;
  const physics = createPhysics(ctx, {
    impact(b, speed, n) {
      const vol = clamp(speed * 0.14, 0.08, 1);
      sfx('impact', b.pos, vol, b.user.pitch || 1);
      if (b.user.note && speed > 1.6) tone(b.user.note, b.pos, clamp(speed * 0.05, 0.08, 0.4), 0.7, 'soft');
      if (speed > 1.5) fx.burst(b.pos, b.user.color || 0xfff0c8, Math.min(10, 3 + (speed | 0)), 0.5 + speed * 0.25, 0.7, 0.5, 0.016);
      ctx.emit('impact', { object: b.mesh, position: b.pos.clone(), speed });
      if (b.kind === 'stone') endSkips(b);
    },
    hit(A, B, speed) {
      _v.copy(A.pos).add(B.pos).multiplyScalar(0.5);
      sfx('impact', _v, clamp(speed * 0.15, 0.08, 0.9), 1.25);
      fx.burst(_v, A.user.color || B.user.color || WHITE, 5, 0.6 + speed * 0.2, 0.3, 0.4, 0.014);
      if (A.held) haptic(A.held, clamp(0.25 + speed * 0.15, 0, 1), 25);
      if (B.held) haptic(B.held, clamp(0.25 + speed * 0.15, 0, 1), 25);
      ctx.emit('impact', { object: A.mesh, position: _v.clone(), speed });
    },
    stack(U, L, speed) {
      // a block landed on a block: chime rises with tower height
      const level = clamp(Math.round((U.pos.y - terrainH(U.pos.x, U.pos.z)) / (U.half * 2)), 1, 12);
      tone(PENTA[(level + 1) % PENTA.length] * (level > 8 ? 2 : 1), U.pos, 0.3, 0.9, 'glass');
      _v.copy(U.pos); _v.y -= U.half;
      fx.ring(_v, null, U.user.color || WHITE, 0.1, 0.32, 0.5);
    },
    skip(b, speed) {
      const t = ctx.get('terrain');
      _v.set(b.pos.x, (t ? t.waterLevel : b.pos.y) + 0.02, b.pos.z);
      fx.ring(_v, null, WATERC, 0.06, 0.55, 0.9);
      fx.ring(_v, null, WATERC, 0.04, 0.95, 1.3, 0.12);
      fx.burst(_v, WATERC, 7, 1.6, 0.9, 0.5, 0.014);
      sfx('splash', _v, 0.35, 1.25 + b.skips * 0.09);
      tone(PENTA[5 + Math.min(b.skips, 9) % 5] * (b.skips > 5 ? 2 : 1), _v, 0.16, 0.5, 'glass');
      ctx.emit('splash', { position: _v.clone(), skip: b.skips, object: b.mesh });
      b.user._skips = b.skips; b.user._skipPos = (b.user._skipPos || new V3()).copy(_v);
    },
    splash(b, speed) {
      const t = ctx.get('terrain');
      _v.set(b.pos.x, (t ? t.waterLevel : b.pos.y) + 0.02, b.pos.z);
      const k = clamp(speed / 6, 0.3, 1.2);
      fx.ring(_v, null, WATERC, 0.08, 0.7 * k + 0.3, 1.1);
      fx.ring(_v, null, WATERC, 0.05, 1.4 * k + 0.4, 1.7, 0.15);
      fx.ring(_v, null, WATERC, 0.05, 2.0 * k + 0.5, 2.3, 0.35);
      fx.burst(_v, WATERC, 8 + (k * 10 | 0), 1.5 + 2 * k, 0.95, 0.7, 0.018);
      sfx('splash', _v, clamp(0.3 + k * 0.6, 0, 1), b.kind === 'stone' ? 1.1 : 0.85);
      ctx.emit('splash', { position: _v.clone(), object: b.mesh });
      if (b.kind === 'stone') endSkips(b);
    },
    lost(b) { respawn(b); },
    floorLift,
  });

  function endSkips(b) {
    const n = b.user._skips || 0;
    b.user._skips = 0;
    if (n >= 2 && b.user._skipPos) showSkipLabel(n, b.user._skipPos);
  }
  function respawn(b) {
    if (b.held) return;
    if (b.pos.y > -60 && b.pos.y < 300) fx.burst(b.pos, b.user.color || WHITE, 8, 0.8, 0.5, 0.5);
    b.pos.copy(b.home); b.quat.copy(b.homeQuat); b.vel.set(0, 0, 0); b.angVel.set(0, 0, 0);
    b.asleep = true; b.inWater = false; b.awayT = 0; b.skips = 0; b.trailT = 0;
    fx.burst(b.pos, b.user.color || WHITE, 10, 0.9, 0.6, 0.6);
    fx.ring(b.pos, null, b.user.color || WHITE, 0.05, 0.4, 0.6);
    sfx('pop', b.pos, 0.35, 1.1);
  }

  // ───────────────────────── interact service ─────────────────────────
  function addGrabbable(mesh, opts = {}) {
    if (mesh.parent !== scene) { if (mesh.parent) scene.attach(mesh); else scene.add(mesh); }
    const b = physics.addBody(mesh, opts);
    b.awayT = 0; b.trailT = 0; b.groundY = terrainH(b.pos.x, b.pos.z);
    mesh.userData.body = b;
    return b;
  }
  const interact = {
    addGrabbable,
    addStatic: (o) => physics.addStatic(o),
    bodies: physics.bodies,
    isHeld: (mesh) => !!(mesh.userData.body && mesh.userData.body.held),
    heldBy: (hand) => { const h = hands.find((x) => x.key === hand); return h && h.held ? h.held.mesh : null; },
    burst: fx.burst, ring: fx.ring,
  };

  // ───────────────────────── geometry helper (merged, vertex-coloured) ─────────────────────────
  function builder() {
    const pos = [], col = [];
    const m = new THREE.Matrix4(), e = new THREE.Euler(), q = new Q(), c = new THREE.Color(), p = new V3(), s = new V3();
    return {
      add(geo, color, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, colorFn = null) {
        const g = geo.index ? geo.toNonIndexed() : geo.clone();
        m.compose(p.set(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), s.set(sx, sy, sz));
        g.applyMatrix4(m);
        const a = g.attributes.position.array;
        c.set(color);
        for (let i = 0; i < a.length; i += 3) {
          pos.push(a[i], a[i + 1], a[i + 2]);
          if (colorFn) { colorFn(a[i], a[i + 1], a[i + 2], c); }
          col.push(c.r, c.g, c.b);
        }
        g.dispose(); if (g !== geo) geo.dispose();
        return this;
      },
      build() {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        g.computeVertexNormals(); g.computeBoundingSphere();
        return g;
      },
    };
  }

  const PENTA = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66];

  // Everything static that I own goes into ONE merged mesh (xylophone frame, gong frame, pedestals).
  const props = builder();
  const STONE = 0x9a958c, STONE_D = 0x7d7a74, WOOD = 0x6b4628, WOOD_D = 0x4f331d;

  // ───────────────────────── orbs ─────────────────────────
  const ORB_R = 0.11;
  const ORB_COLORS = [0xff4f6d, 0xff9a3c, 0xffe04a, 0x62f58a, 0x45e0ff, 0x5f8bff, 0xb06bff, 0xff6bd9];
  const ORB_SPOTS = [[-1.3, 4.3], [1.2, 3.9], [1.9, 1.5], [-2.3, 1.7], [0.3, 2.6], [-0.7, 0.6], [4.2, 4.9], [-4.4, 4.6]];
  const orbGeo = new THREE.IcosahedronGeometry(ORB_R, 1);
  const orbs = [];
  ORB_COLORS.forEach((color, i) => {
    const mat = new THREE.MeshLambertMaterial({ color: new THREE.Color(color).multiplyScalar(0.5), emissive: color, emissiveIntensity: 0.7, flatShading: true });
    const mesh = new THREE.Mesh(orbGeo, mat);
    mesh.name = `orb-${i}`;
    const [x, z] = ORB_SPOTS[i];
    mesh.position.set(x, terrainH(x, z) + ORB_R, z);
    mesh.rotation.set(i, i * 2.1, 0);
    const b = addGrabbable(mesh, { kind: 'orb', radius: ORB_R, mass: 0.5, restitution: 0.62, rollDamp: 1.3, density: 0.45, color, note: PENTA[i + 3], trail: true, index: i, waterHome: 40, roam: 34 });
    orbs.push(b);
  });
  const orbLight = new THREE.PointLight(0xffffff, 0, 7, 2); // single shared light, follows the held orb
  orbLight.position.set(0, -50, 0);
  scene.add(orbLight);
  let orbLightTarget = null, orbLightI = 0;

  // ───────────────────────── xylophone ─────────────────────────
  const XS = new V3(5.0, terrainH(5.0, 0), 0); // where the player stands, facing +X
  const NB = 10, XR = 1.05, BAR_Y = 0.9;
  const barGeo = (() => {
    let g = new THREE.CylinderGeometry(1, 1, 1, 6, 3);
    g.rotateY(Math.PI / 6);
    const a = g.attributes.position;
    for (let i = 0; i < a.count; i++) {
      const y = a.getY(i);
      if (Math.abs(y) > 0.45) { a.setX(i, a.getX(i) * 0.6); a.setZ(i, a.getZ(i) * 0.6); }
      else a.setY(i, Math.sign(y) * 0.41);
    }
    g.rotateX(Math.PI / 2); g.scale(0.085, 0.036, 1);
    g = g.toNonIndexed(); g.computeVertexNormals();
    const n = g.attributes.normal, col = new Float32Array(n.count * 3);
    for (let i = 0; i < n.count; i++) {
      const s = 0.5 + 0.5 * Math.max(0, n.getY(i)) + 0.18 * Math.abs(n.getX(i)) + 0.3 * Math.abs(n.getZ(i));
      col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = Math.min(1.1, s);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  })();
  const barMesh = new THREE.InstancedMesh(barGeo, new THREE.MeshBasicMaterial({ vertexColors: true }), NB);
  barMesh.name = 'xylophone-bars';
  barMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  barMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(NB * 3), 3);
  barMesh.frustumCulled = false;
  scene.add(barMesh);
  const bars = [];
  for (let i = 0; i < NB; i++) {
    const th = (-58 + (116 * i) / (NB - 1)) * Math.PI / 180;
    const len = 0.6 - i * 0.026;
    const x = XS.x + Math.cos(th) * XR, z = XS.z + Math.sin(th) * XR, y = XS.y + BAR_Y;
    const yaw = Math.PI / 2 - th; // local +Z → radial
    const color = new THREE.Color().setHSL(0.98 - (i / NB) * 0.86, 0.95, 0.5);
    const bar = { i, x, y, z, yaw, len, th, freq: PENTA[i], color, hex: color.getHex(), glow: 0, wob: 0, wobT: 0, qYaw: new Q().setFromAxisAngle(UP, yaw), pos: new V3(x, y + 0.04, z), dirty: true };
    bar.col = physics.addStatic({
      x, y, z, yaw, hx: 0.074, hy: 0.031, hz: len / 2, restitution: 0.55,
      onHit: (b, speed) => strikeBar(i, speed * 0.8, null),
      onStrike: (speed, hand) => strikeBar(i, speed, hand),
    });
    bars.push(bar);
  }
  // frame: two rails under the bars + stone posts
  for (let i = 0; i < NB - 1; i++) {
    const a = bars[i], b = bars[i + 1];
    for (const off of [-0.13, 0.13]) {
      const ax = XS.x + Math.cos(a.th) * (XR + off), az = Math.sin(a.th) * (XR + off);
      const bx = XS.x + Math.cos(b.th) * (XR + off), bz = Math.sin(b.th) * (XR + off);
      const L = Math.hypot(bx - ax, bz - az) + 0.03;
      props.add(new THREE.BoxGeometry(0.045, 0.05, L), WOOD_D, (ax + bx) / 2, XS.y + BAR_Y - 0.058, (az + bz) / 2, 0, Math.atan2(bx - ax, bz - az), 0);
    }
  }
  for (const i of [0, 3, 6, 9]) {
    const b = bars[i];
    props.add(new THREE.CylinderGeometry(0.05, 0.085, BAR_Y - 0.08, 6), STONE, b.x, XS.y + (BAR_Y - 0.08) / 2, b.z, 0, b.yaw, 0, 1, 1, 2.6);
    props.add(new THREE.OctahedronGeometry(0.05, 0), 0xbfeaff, b.x + Math.cos(b.th) * 0.42, XS.y + BAR_Y + 0.02, b.z + Math.sin(b.th) * 0.42, 0, 0.5, 0, 1, 1.8, 1);
  }

  function writeBar(bar) {
    const w = bar.wob * Math.exp(-3.2 * bar.wobT);
    _q.setFromAxisAngle(_v.set(0, 0, 1), w * 0.14 * Math.sin(bar.wobT * 24));
    _q2.copy(bar.qYaw).multiply(_q);
    _v.set(bar.x, bar.y - w * 0.014 * Math.cos(bar.wobT * 31), bar.z);
    _m.compose(_v, _q2, _s.set(1, 1, bar.len));
    _m.toArray(barMesh.instanceMatrix.array, bar.i * 16);
    barMesh.instanceMatrix.needsUpdate = true;
    if (w < 0.01) { bar.wob = 0; bar.dirty = false; }
  }
  bars.forEach(writeBar);

  function strikeBar(i, speed = 1.5, hand = null) {
    const bar = bars[i]; if (!bar) return;
    if (T - (bar.last || -1) < 0.07) return;
    bar.last = T;
    const vol = clamp(0.22 + speed * 0.28, 0.2, 1);
    bar.glow = 1; bar.wob = clamp(0.35 + speed * 0.3, 0.3, 1.2); bar.wobT = 0; bar.dirty = true;
    tone(bar.freq, bar.pos, vol, 2.0, 'crystal');
    ctx.emit('note', { index: i, freq: bar.freq, position: bar.pos.clone() });
    fx.burst(bar.pos, bar.hex, 9, 1.3 + speed * 0.3, 0.85, 0.8, 0.018, 0.5);
    fx.ring(bar.pos, null, bar.hex, 0.06, 0.38, 0.7);
    if (hand) haptic(hand, clamp(0.3 + speed * 0.2, 0, 1), 30);
  }

  // mallets
  const malletGeo = builder()
    .add(new THREE.CylinderGeometry(0.011, 0.014, 0.38, 6), 0xc9a36b, 0, 0, -0.11, Math.PI / 2, 0, 0)
    .add(new THREE.IcosahedronGeometry(0.042, 1), 0xbff4ff, 0, 0, -0.32)
    .add(new THREE.CylinderGeometry(0.017, 0.017, 0.02, 6), 0x8a5a2b, 0, 0, 0.085, Math.PI / 2, 0, 0)
    .build();
  const malletMat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x3a4a52, flatShading: true });
  const mallets = [];
  for (const side of [-1, 1]) {
    const px = XS.x - 0.12, pz = XS.z + side * 1.14, ph = 0.8;
    props.add(new THREE.CylinderGeometry(0.13, 0.17, ph, 7), STONE, px, XS.y + ph / 2, pz);
    props.add(new THREE.CylinderGeometry(0.16, 0.13, 0.04, 7), STONE_D, px, XS.y + ph + 0.02, pz);
    const top = XS.y + ph + 0.04;
    physics.addStatic({ x: px, y: top / 2 + XS.y / 2, z: pz, hx: 0.15, hy: (top - XS.y) / 2, hz: 0.15 });
    const mesh = new THREE.Mesh(malletGeo, malletMat);
    mesh.name = `mallet-${side < 0 ? 'l' : 'r'}`;
    mesh.position.set(px - 0.1, top + 0.042, pz);
    mesh.rotation.y = -Math.PI / 2; // head toward +X (the bars)
    mallets.push(addGrabbable(mesh, {
      kind: 'mallet', radius: 0.042, grabRadius: 0.16, mass: 0.3, restitution: 0.3, rollDamp: 6, settle: 'flat', density: 0.6,
      snap: true, striker: new V3(0, 0, -0.32), strikeRadius: 0.045, homeAfter: 14, color: 0xbff4ff, throwBoost: 1.0,
    }));
  }

  // ───────────────────────── gong ─────────────────────────
  const GX = -6.4, GZ = 0, GY0 = terrainH(GX, GZ), G_PIVOT = 2.2, G_R = 0.56, G_DROP = 0.92;
  const gong = { swing: 0, swingVel: 0, shimmer: 0, glow: 0, last: -1, pos: new V3(GX + 0.08, GY0 + G_PIVOT - G_DROP, GZ), group: new THREE.Group() };
  {
    const BR = [0xd9a441, 0x9a6820, 0xd09a3a, 0x7a4f18];
    const pts = [[0, 0.1], [0.07, 0.085], [0.13, 0.035], [0.2, 0.02], [0.29, 0.032], [0.38, 0.018], [0.47, 0.032], [0.53, 0.03], [G_R, 0.065], [G_R, -0.02], [0, -0.02]]
      .reverse().map(([r, x]) => new THREE.Vector2(r, x));
    const g = builder()
      .add(new THREE.LatheGeometry(pts, 36), BR[0], 0, -G_DROP, 0, 0, 0, -Math.PI / 2, 1, 1, 1, (x, y, z, c) => {
        const r = Math.hypot(y + G_DROP, z);
        c.set(r < 0.14 ? 0xffd66b : r > 0.5 ? BR[3] : BR[1 + (Math.round(r * 11.5) % 2)]);
        if (x < 0) c.multiplyScalar(0.6);
      })
      .add(new THREE.BoxGeometry(0.015, 0.5, 0.015), 0xd8c9a0, 0, -0.22, -0.26, 0.1, 0, 0)
      .add(new THREE.BoxGeometry(0.015, 0.5, 0.015), 0xd8c9a0, 0, -0.22, 0.26, -0.1, 0, 0)
      .build();
    gong.mat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x7a4a10, emissiveIntensity: 0.22, flatShading: true });
    gong.mesh = new THREE.Mesh(g, gong.mat);
    gong.mesh.name = 'gong';
    gong.group.position.set(GX, GY0 + G_PIVOT, GZ);
    gong.group.add(gong.mesh);
    scene.add(gong.group);
    // frame
    for (const s of [-1, 1]) {
      props.add(new THREE.CylinderGeometry(0.055, 0.075, 2.45, 6), WOOD, GX, GY0 + 1.225, GZ + s * 0.86);
      props.add(new THREE.BoxGeometry(0.5, 0.09, 0.16), WOOD_D, GX, GY0 + 0.045, GZ + s * 0.86);
      props.add(new THREE.OctahedronGeometry(0.07, 0), 0xffd66b, GX, GY0 + 2.53, GZ + s * 0.86);
    }
    props.add(new THREE.BoxGeometry(0.1, 0.1, 2.1), WOOD_D, GX, GY0 + G_PIVOT + 0.03, GZ);
    physics.addStatic({
      x: GX, y: GY0 + G_PIVOT - G_DROP, z: GZ, hx: 0.04, hy: G_R, hz: G_R, round: true, restitution: 0.5,
      onHit: (b, speed) => strikeGong(speed, null, b.vel.x > 0 ? -1 : 1),
      onStrike: (speed, hand, vel) => strikeGong(speed, hand, vel.x >= 0 ? 1 : -1),
    });
  }
  function strikeGong(speed = 2, hand = null, dir = -1) {
    if (T - gong.last < 0.22) return;
    gong.last = T;
    const vol = clamp(0.3 + speed * 0.28, 0.3, 1.3);
    sfx('gong', gong.pos, vol, 1);
    gong.swingVel += dir * clamp(0.5 + speed * 0.45, 0.5, 2.6);
    gong.shimmer = 1; gong.glow = 1;
    for (let k = 0; k < 4; k++) fx.ring(gong.pos, QX, k % 2 ? 0xffb347 : 0xffe9a8, 0.35, 0.9 + k * 0.35 + vol * 0.4, 1.3 + k * 0.25, k * 0.13);
    fx.burst(gong.pos, 0xffd66b, 22, 2.2, 0.3, 1.1, 0.02, 0.35);
    if (hand) haptic(hand, 1, 140);
    const p = ctx.get('player');
    if (p && p.haptic && p.headPosition && p.headPosition(_v3).distanceTo(gong.pos) < 3.5) { try { p.haptic('both', 0.25, 220); } catch { /* */ } }
    ctx.emit('impact', { object: gong.mesh, position: gong.pos.clone(), speed });
    ctx.emit('gong', { position: gong.pos.clone(), volume: vol });
  }

  // ───────────────────────── skipping stones ─────────────────────────
  const stoneGeo = (() => {
    const g = new THREE.IcosahedronGeometry(1, 1);
    const a = g.attributes.position;
    for (let i = 0; i < a.count; i++) { // deterministic lumpiness (same result for duplicated vertices)
      const x = a.getX(i), y = a.getY(i), z = a.getZ(i);
      const k = 1 + 0.12 * Math.sin(x * 7.1 + z * 3.3) + 0.08 * Math.sin(y * 9 + x * 5);
      a.setXYZ(i, x * k, y, z * k);
    }
    g.scale(0.082, 0.022, 0.068);
    return g;
  })();
  const stoneMat = new THREE.MeshLambertMaterial({ color: 0x8f97a3, emissive: 0x1d3a4a, emissiveIntensity: 0.9, flatShading: true });
  const STONE_SPOTS = [[-0.6, -13.6], [0.55, -14.3], [-0.5, -16.0], [0.6, -17.4], [-0.15, -19.2], [0.3, -20.9], [1.9, -10.4]];
  const stones = STONE_SPOTS.map(([x, z], i) => {
    const mesh = new THREE.Mesh(stoneGeo, stoneMat);
    mesh.name = `skipstone-${i}`;
    const s = 0.9 + (i % 3) * 0.12;
    mesh.scale.set(s, 1, s);
    mesh.position.set(x, terrainH(x, z) + 0.024, z);
    mesh.rotation.y = i * 1.7;
    return addGrabbable(mesh, {
      kind: 'stone', radius: 0.06, foot: 0.023, grabRadius: 0.08, mass: 0.4, restitution: 0.3, rollDamp: 7, settle: 'flat', density: 2.4,
      skipper: true, homeAfter: 5, throwBoost: 1.45, color: 0x9fe8ff, pitch: 1.5,
    });
  });

  // floating "×N" label for skip counts (one sprite, redrawn on demand)
  {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128;
    const tex = new THREE.CanvasTexture(cv);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false }));
    sp.visible = false; sp.scale.set(1.2, 0.6, 1); sp.renderOrder = 6;
    scene.add(sp);
    skipLabel = { sp, cv, tex, t: 0, g: cv.getContext('2d') };
  }
  function showLabel(txt, pos, color = '#dff7ff') {
    const { g, cv, tex, sp } = skipLabel;
    g.clearRect(0, 0, cv.width, cv.height);
    g.font = '700 ' + (txt.length > 9 ? 44 : txt.length > 6 ? 58 : 84) + 'px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 10; g.strokeStyle = 'rgba(10,40,70,0.85)'; g.fillStyle = color;
    g.strokeText(txt, 128, 64); g.fillText(txt, 128, 64);
    tex.needsUpdate = true;
    sp.position.copy(pos); sp.position.y += 0.6;
    const d = camera.getWorldPosition(_v3).distanceTo(sp.position);
    const k = clamp(d * 0.12, 0.6, 2.4);
    sp.scale.set(1.2 * k, 0.6 * k, 1);
    sp.visible = true; skipLabel.t = 2.6;
  }
  function showSkipLabel(n, pos) {
    showLabel(`${n} skips${n >= 6 ? '!' : ''}`, pos, n >= 6 ? '#ffe27a' : '#dff7ff');
    if (n >= 4) { tone(PENTA[9], pos, 0.3, 1.2, 'bell'); tone(PENTA[11], pos, 0.25, 1.4, 'bell'); }
  }

  // ───────────────────────── stacking blocks ─────────────────────────
  const BH = 0.1;
  const blockGeo = new THREE.BoxGeometry(BH * 2, BH * 2, BH * 2);
  const BLOCK_COLORS = [0xff7a8a, 0xffb85c, 0xfff07a, 0x7dffa6, 0x6fe3ff, 0x8f9bff, 0xd18bff, 0xff8be6];
  const BXc = 3.3, BZc = 3.2, BY = terrainH(BXc, BZc);
  const BLOCK_SPOTS = [[-0.23, 0, 0], [0, 0, 0], [0.23, 0, 0], [-0.115, 1, 0], [0.115, 1, 0], [0, 2, 0], [0.55, 0, 0.3], [-0.5, 0, 0.42]];
  const blocks = BLOCK_SPOTS.map(([dx, lvl, dz], i) => {
    const color = BLOCK_COLORS[i];
    const mat = new THREE.MeshLambertMaterial({ color: new THREE.Color(color).multiplyScalar(0.6), emissive: color, emissiveIntensity: 0.3, flatShading: true });
    const mesh = new THREE.Mesh(blockGeo, mat);
    mesh.name = `block-${i}`;
    mesh.position.set(BXc + dx, BY + BH + lvl * BH * 2, BZc + dz);
    if (i >= 6) mesh.rotation.y = i * 0.5;
    return addGrabbable(mesh, { kind: 'block', shape: 'box', half: BH, radius: BH, mass: 0.7, restitution: 0.2, density: 0.55, color, pitch: 0.8, throwBoost: 1.0, waterHome: 50, roam: 30 });
  });

  // ───────────────────────── wish lanterns ─────────────────────────
  const LX = -3.4, LZ = 3.0, LH = 0.72, LY = terrainH(LX, LZ);
  props.add(new THREE.CylinderGeometry(0.2, 0.27, LH, 7), STONE, LX, LY + LH / 2, LZ);
  props.add(new THREE.CylinderGeometry(0.25, 0.2, 0.05, 7), STONE_D, LX, LY + LH + 0.025, LZ);
  physics.addStatic({ x: LX, y: LY + (LH + 0.05) / 2, z: LZ, hx: 0.22, hy: (LH + 0.05) / 2, hz: 0.22 });
  const lanternGeo = builder()
    .add(new THREE.CylinderGeometry(0.13, 0.085, 0.25, 8, 1, true), 0xffa040, 0, 0.005, 0, 0, 0, 0, 1, 1, 1, (x, y, z, c) => { const k = (y + 0.12) / 0.25; c.setRGB(1.0, 0.86 - 0.42 * k, 0.5 - 0.38 * k); })
    .add(new THREE.CylinderGeometry(0.05, 0.13, 0.03, 8), 0xff7a2a, 0, 0.145, 0)
    .add(new THREE.CylinderGeometry(0.088, 0.088, 0.012, 8), 0x5a3a1a, 0, -0.124, 0)
    .add(new THREE.OctahedronGeometry(0.03, 0), 0xfff6c8, 0, -0.07, 0, 0, 0, 0, 1, 1.6, 1)
    .build();
  const lanternMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const LANTERN_HOME = new V3(LX, LY + LH + 0.05 + 0.13, LZ);
  const lanterns = [];
  for (let i = 0; i < 3; i++) {
    const mesh = new THREE.Mesh(lanternGeo, lanternMat);
    mesh.name = `lantern-${i}`;
    mesh.position.copy(LANTERN_HOME);
    const b = addGrabbable(mesh, {
      kind: 'lantern', radius: 0.13, mass: 0.25, restitution: 0.15, rollDamp: 6, settle: 'flat', density: 0.3, color: 0xffb060, throwBoost: 0.6,
      onGrab(b) { b.gravity = 1; b.airDrag = 0; b.state = 'held'; },
      onRelease(b) { launchLantern(b); },
    });
    b.state = i === 0 ? 'home' : 'pool';
    if (i > 0) { b.frozen = true; mesh.visible = false; }
    b.phase = i * 1.9;
    lanterns.push(b);
  }
  let lanternSpawnT = 0;
  function launchLantern(b) {
    b = b || lanterns.find((l) => l.state === 'home'); if (!b) return;
    b.state = 'rising'; b.gravity = -0.13; b.airDrag = 1.3; b.asleep = false; b.frozen = false; b.riseT = 0;
    fx.burst(b.pos, 0xffc070, 12, 0.7, 0.8, 1.2, 0.016, -0.15);
    sfx('sparkle', b.pos, 0.5, 0.9);
    tone(PENTA[5], b.pos, 0.22, 2.5, 'soft'); tone(PENTA[7], b.pos, 0.18, 3, 'soft');
    ctx.emit('lantern', { object: b.mesh, position: b.pos.clone() });
    if (!lanterns.some((l) => l.state === 'home')) lanternSpawnT = 3.5;
  }
  function updateLanterns(dt) {
    if (lanternSpawnT > 0) {
      lanternSpawnT -= dt;
      if (lanternSpawnT <= 0 && !lanterns.some((l) => l.state === 'home')) {
        const b = lanterns.find((l) => l.state === 'pool');
        if (b) {
          b.state = 'home'; b.frozen = false; b.mesh.visible = true; b.gravity = 1; b.airDrag = 0;
          b.pos.copy(LANTERN_HOME); b.quat.identity(); b.vel.set(0, 0, 0); b.asleep = true; b.grabbable = true;
          fx.burst(b.pos, 0xffc070, 14, 0.9, 0.5, 0.7); fx.ring(b.pos, null, 0xffc070, 0.05, 0.5, 0.7);
          sfx('pickup', b.pos, 0.4, 1.3);
        } else lanternSpawnT = 2;
      }
    }
    for (let i = 0; i < lanterns.length; i++) {
      const b = lanterns[i];
      if (b.state === 'rising' && !b.held) {
        b.riseT += dt;
        b.vel.x += Math.sin(T * 0.55 + b.phase) * 0.22 * dt; b.vel.z += Math.cos(T * 0.43 + b.phase * 1.7) * 0.22 * dt;
        // stay upright while drifting
        _v.set(0, 1, 0).applyQuaternion(b.quat);
        _q.setFromUnitVectors(_v, UP); _q2.identity().slerp(_q, Math.min(1, 2.5 * dt)); b.quat.premultiply(_q2);
        b.angVel.set(0, 0.25, 0);
        if (Math.random() < dt * 5) fx.spark(b.pos.x, b.pos.y - 0.1, b.pos.z, (Math.random() - 0.5) * 0.1, -0.15, (Math.random() - 0.5) * 0.1, 0xffb347, 1.1, 0.012, 0.03);
        if (b.pos.y > LANTERN_HOME.y + 75 || b.riseT > 150) { b.state = 'pool'; b.frozen = true; b.mesh.visible = false; b.gravity = 1; b.airDrag = 0; if (!lanterns.some((l) => l.state === 'home') && lanternSpawnT <= 0) lanternSpawnT = 0.5; }
      } else if (b.state === 'home' && !b.asleep && !b.held && b.pos.distanceToSquared(LANTERN_HOME) > 0.3) {
        launchLantern(b); // knocked off its pedestal → off it goes
      }
    }
  }

  // round-2 toys: paint wand, ring toss, bubble wand, hand splashes (adds its pedestals to `props`)
  let extras = null;
  try { extras = createExtras({ ctx, fx, physics, props, builder, addGrabbable, sfx, tone, haptic, terrainH, showLabel, clamp, PENTA }); }
  catch (e) { console.error('[interact] extras failed', e); }

  // one merged static mesh for all my props
  const propsMesh = new THREE.Mesh(props.build(), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  propsMesh.name = 'interact-props';
  propsMesh.matrixAutoUpdate = false;
  scene.add(propsMesh);

  // ───────────────────────── hands / grabbing ─────────────────────────
  const HN = 10;
  const HAND_COL = [0xffb347, 0x6fe3ff];
  const mkHand = (i) => ({
    i, key: i === 0 ? 'left' : 'right', c: null, active: false,
    pos: new V3(), quat: new Q(), rayPos: new V3(), dir: new V3(),
    held: null, pulling: false, viaTrigger: false, sq: false, tr: false, hover: null, hoverNear: false,
    offPos: new V3(), offQuat: new Q(),
    hist: new Float32Array(HN * 4), hi: 0, hn: 0,
    strike: new V3(), strikePrev: new V3(), strikeVel: new V3(), strikeKey: null, strikeOk: false, strikeR: 0.045,
    attractT: 0, raised: false,
  });
  const hands = [mkHand(0), mkHand(1)];
  const SNAP_POS = new V3(0, 0, -0.02);

  function findCandidate(h, player) {
    const bodies = physics.bodies;
    let best = null, bestD = 0.12;
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      if (!b.grabbable || b.frozen || b.held === h) continue;
      const d = h.pos.distanceTo(b.pos) - (b.user.grabRadius ?? b.bound);
      if (d < bestD) { best = b; bestD = d; }
    }
    h.hoverNear = !!best;
    if (best) return best;
    if (player && (player.uiHover || player.menuOpen || (player.isTeleportAiming && player.isTeleportAiming()))) return null;
    let bestS = 1;
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      if (!b.grabbable || b.frozen || b.held) continue;
      _v.copy(b.pos).sub(h.rayPos);
      const along = _v.dot(h.dir);
      if (along < 0.25 || along > 16) continue;
      const perp = Math.sqrt(Math.max(0, _v.lengthSq() - along * along));
      const tol = b.bound + 0.05 + along * 0.05;
      const s = perp / tol + along * 0.012;
      if (perp < tol && s < bestS) { best = b; bestS = s; }
    }
    return best;
  }

  function grab(h, b, viaTrigger) {
    if (b.held && b.held !== h) drop(b.held, true);
    physics.wake(b); physics.wakeNear(b.pos, 0.7);
    b.held = h; h.held = b; h.viaTrigger = viaTrigger;
    b.vel.set(0, 0, 0); b.angVel.set(0, 0, 0); b.skips = 0; b.user._skips = 0; b.awayT = 0; b.trailT = 0; b.supported = false; b.support = null;
    h.hn = 0; h.hi = 0;
    const near = h.hoverNear && !b.user.snap;
    if (near) {
      _q.copy(h.quat).invert();
      h.offPos.copy(b.pos).sub(h.pos).applyQuaternion(_q);
      h.offQuat.copy(_q).multiply(b.quat);
      h.pulling = false;
    } else {
      h.pulling = true;
      h.offPos.copy(SNAP_POS);
      if (b.user.snap) h.offQuat.identity(); else { _q.copy(h.quat).invert(); h.offQuat.copy(_q).multiply(b.quat); }
    }
    sfx('grab', b.pos, 0.6, b.user.pitch || 1);
    haptic(h, 0.55, 35);
    if (b.user.onGrab) b.user.onGrab(b, h);
    ctx.emit('grab', { object: b.mesh, hand: h.key });
  }

  function throwVelocity(h, out) {
    out.set(0, 0, 0);
    if (h.hn < 2) return out;
    const a = h.hist, k = (h.hi - 1 + HN) % HN;
    let best = 0;
    for (const span of [3, 6]) {
      const n = Math.min(span, h.hn - 1), j = (k - n + HN * 2) % HN;
      const dt = a[k * 4 + 3] - a[j * 4 + 3];
      if (dt < 1e-4) continue;
      const vx = (a[k * 4] - a[j * 4]) / dt, vy = (a[k * 4 + 1] - a[j * 4 + 1]) / dt, vz = (a[k * 4 + 2] - a[j * 4 + 2]) / dt;
      const m = vx * vx + vy * vy + vz * vz;
      if (m > best) { best = m; out.set(vx, vy, vz); }
    }
    return out;
  }

  function drop(h, silent) {
    const b = h.held; if (!b) return;
    h.held = null; b.held = null; h.pulling = false;
    throwVelocity(h, _v);
    const boost = b.user.throwBoost ?? 1.2;
    let sp = _v.length();
    if (sp > 1.2) _v.multiplyScalar(boost);
    sp = _v.length();
    if (sp > 17) { _v.multiplyScalar(17 / sp); sp = 17; }
    b.vel.copy(_v);
    physics.wake(b);
    if (b.kind === 'stone') { // gyroscopic: spin about its own flat axis so it keeps its attitude
      _v2.set(0, 1, 0).applyQuaternion(b.quat);
      if (sp > 2 && Math.abs(_v2.y) > 0.35) { // roughly flat + fast: level it and spin it (skips!)
        if (_v2.y < 0) _v2.negate();
        _q.setFromUnitVectors(_v2, UP); b.quat.premultiply(_q); b.angVel.set(0, 22, 0);
      } else if (sp > 2) b.angVel.set(_v.z, 0, -_v.x).multiplyScalar(2); // edge-on: tumbles and plunges
      else b.angVel.set(0, 0, 0);
    } else if (b.shape === 'box' || b.kind === 'mallet') {
      b.angVel.set(_v.z, 0, -_v.x).multiplyScalar(1.2);
    }
    b.trailT = sp > 2.2 ? 2.5 : 0;
    if (!silent) {
      if (sp > 2.2) { sfx(sp > 5 ? 'whoosh' : 'throw', b.pos, clamp(sp * 0.09, 0.2, 0.9), 1); haptic(h, 0.3, 20); }
      if (b.user.onRelease) b.user.onRelease(b, h, _v);
      ctx.emit('release', { object: b.mesh, hand: h.key, velocity: b.vel.clone() });
    }
  }

  function updateHand(h, dt, player) {
    const c = player && player.controllers ? player.controllers[h.i] : null;
    const active = !!(c && c.grip && c.connected !== false && c.grip.visible !== false);
    h.c = c;
    if (!active) {
      if (h.held) drop(h, false);
      h.active = false; h.hover = null; h.strikeOk = false; h.sq = h.tr = false;
      return;
    }
    h.active = true;
    c.grip.updateWorldMatrix(true, false);
    h.pos.setFromMatrixPosition(c.grip.matrixWorld);
    const ray = c.ray || c.grip;
    if (ray !== c.grip) ray.updateWorldMatrix(true, false);
    ray.matrixWorld.decompose(h.rayPos, h.quat, _s);
    h.dir.set(0, 0, -1).applyQuaternion(h.quat);

    const B = c.buttons || {}, gb = c.gamepad && c.gamepad.buttons;
    const sq = B.squeeze ? !!B.squeeze.pressed : !!(gb && gb[1] && gb[1].pressed);
    const tr = B.trigger ? !!B.trigger.pressed : !!(gb && gb[0] && gb[0].pressed);
    const sqDown = sq && !h.sq, trDown = tr && !h.tr;
    h.sq = sq; h.tr = tr;

    if (h.held) {
      const b = h.held;
      if (h.viaTrigger ? !tr : !sq) { drop(h, false); }
      else {
        _v2.copy(b.pos);
        _v.copy(h.offPos).applyQuaternion(h.quat).add(h.pos); // target
        if (h.pulling) {
          const d = _v.distanceTo(b.pos), stepLen = Math.max(7, d * 9) * dt;
          if (d <= stepLen || d < 0.03) {
            b.pos.copy(_v); h.pulling = false; h.hn = 0; h.hi = 0;
            haptic(h, 0.5, 30); sfx('pickup', b.pos, 0.5, b.user.pitch || 1);
          } else {
            b.pos.lerp(_v, stepLen / d); b.pos.y += Math.sin(Math.min(1, d / 3) * Math.PI) * 0.6 * dt;
            if (b.user.trail && Math.random() < 0.6) fx.spark(b.pos.x, b.pos.y, b.pos.z, 0, 0, 0, b.user.color, 0.35, 0.02, 0);
          }
          if (b.user.snap) { b.quat.slerp(_q.copy(h.quat).multiply(h.offQuat), Math.min(1, 12 * dt)); }
        } else {
          b.pos.copy(_v);
          b.quat.copy(h.quat).multiply(h.offQuat);
          const o = h.hi * 4; h.hist[o] = b.pos.x; h.hist[o + 1] = b.pos.y; h.hist[o + 2] = b.pos.z; h.hist[o + 3] = T;
          h.hi = (h.hi + 1) % HN; if (h.hn < HN) h.hn++;
        }
        if (dt > 0) {
          _v.copy(b.pos).sub(_v2).multiplyScalar(1 / dt);
          if (_v.lengthSq() > 900) _v.set(0, 0, 0); // teleport / tracking jump
          b.vel.lerp(_v, 0.5);
        }
        b.groundY = terrainH(b.pos.x, b.pos.z);
        h.hover = null;
      }
    }
    if (!h.held) {
      const cand = findCandidate(h, player);
      if (cand !== h.hover) { h.hover = cand; if (cand) haptic(h, h.hoverNear ? 0.18 : 0.1, 8); }
      if (cand && (sqDown || (trDown && h.hoverNear && !(player && player.uiHover)))) grab(h, cand, !sqDown);
    }

    // striker (what this hand hits instruments with)
    const hb = h.held && !h.pulling ? h.held : null;
    if (hb && hb.user.striker) { h.strike.copy(hb.user.striker).applyQuaternion(hb.quat).add(hb.pos); h.strikeR = hb.user.strikeRadius || 0.045; }
    else if (hb) { h.strike.copy(hb.pos); h.strikeR = hb.shape === 'box' ? hb.half * 1.1 : hb.radius; }
    else { h.strike.copy(h.pos).addScaledVector(h.dir, 0.07); h.strikeR = 0.05; }
    if (h.strikeKey !== hb) { h.strikeKey = hb; h.strikeOk = false; }
    if (h.strikeOk && dt > 0) {
      _v.copy(h.strike).sub(h.strikePrev).multiplyScalar(1 / dt);
      if (_v.lengthSq() > 900) { _v.set(0, 0, 0); }
      h.strikeVel.lerp(_v, 0.6);
    } else h.strikeVel.set(0, 0, 0);
    h.strikePrev.copy(h.strike); h.strikeOk = true;
    if (!h.pulling) {
      const st = physics.statics, bit = 1 << h.i;
      for (let i = 0; i < st.length; i++) {
        const s = st[i]; if (!s.onStrike) continue;
        const dx = h.strike.x - s.x, dy = h.strike.y - s.y, dz = h.strike.z - s.z, rr = s.bound + h.strikeR;
        const inside = dx * dx + dy * dy + dz * dz < rr * rr && physics.sphereVsStatic(s, h.strike.x, h.strike.y, h.strike.z, h.strikeR) > 0;
        if (inside) {
          if (!(s.mask & bit)) { s.mask |= bit; const sp = h.strikeVel.length(); if (sp > 0.22) s.onStrike(sp, h, h.strikeVel); }
        } else s.mask &= ~bit;
      }
    }

    // bat loose things around with a bare hand or a mallet head
    if ((!hb || hb.user.striker) && !h.pulling) {
      const sp2 = h.strikeVel.lengthSq();
      if (sp2 > 0.8) {
        const bodies = physics.bodies;
        for (let i = 0; i < bodies.length; i++) {
          const b = bodies[i];
          if (b.held || b.frozen || b === hb || T - (b.batT || -1) < 0.18) continue;
          const rr = (b.shape === 'box' ? b.half * 1.15 : b.radius) + h.strikeR;
          _v.copy(b.pos).sub(h.strike);
          if (_v.lengthSq() > rr * rr || _v.dot(h.strikeVel) <= 0) continue;
          b.batT = T;
          physics.wake(b);
          const sp = Math.sqrt(sp2), k = Math.min(1.15, 9 / sp);
          b.vel.copy(h.strikeVel).multiplyScalar(k); b.vel.y += 0.6;
          if (b.shape === 'box') b.angVel.set(b.vel.z, 0, -b.vel.x).multiplyScalar(1.5);
          b.trailT = sp > 2.5 ? 2 : 0;
          haptic(h, clamp(0.3 + sp * 0.12, 0, 1), 22);
          sfx('impact', b.pos, clamp(sp * 0.15, 0.15, 0.9), (b.user.pitch || 1) * 1.2);
          if (b.user.note) tone(b.user.note, b.pos, clamp(sp * 0.06, 0.1, 0.4), 0.6, 'soft');
          fx.burst(b.pos, b.user.color || WHITE, 6, 0.8 + sp * 0.2, 0.3, 0.4, 0.015);
          if (b.kind === 'lantern' && b.state === 'home') launchLantern(b);
        }
      }
    }

    // raise an orb above your head → creatures gather
    h.raised = false;
    if (hb && hb.kind === 'orb') {
      const headY = player && player.headPosition ? player.headPosition(_v3).y : camera.getWorldPosition(_v3).y;
      if (hb.pos.y > headY + 0.12) {
        h.raised = true; h.attractT -= dt;
        if (h.attractT <= 0) {
          h.attractT = 0.45;
          try { const life = ctx.get('life'); if (life && life.attractTo) life.attractTo(hb.pos.clone()); } catch { /* life optional */ }
          haptic(h, 0.12, 40);
          fx.ring(hb.pos, null, hb.user.color, 0.12, 0.7, 0.9);
        }
        if (Math.random() < dt * 14) fx.spark(hb.pos.x + (Math.random() - 0.5) * 0.2, hb.pos.y, hb.pos.z + (Math.random() - 0.5) * 0.2, 0, 0.6 + Math.random() * 0.6, 0, hb.user.color, 0.9, 0.014, -0.1);
      } else h.attractT = 0;
    }
  }

  // ───────────────────────── per-frame update ─────────────────────────
  let night = 0;
  function nightFactor() {
    const sky = ctx.get('sky');
    if (!sky) return 0.3;
    try {
      if (sky.timeOfDay) { const t = sky.timeOfDay(); const d = Math.abs(t - 0.5); return clamp((d - 0.24) / 0.08, 0, 1); } // 0 at day, 1 at night
      if (sky.isNight) return sky.isNight() ? 1 : 0;
    } catch { /* */ }
    return 0.3;
  }

  ctx.onUpdate((dt, t) => {
    if (dt <= 0) return;
    T += dt;
    const player = ctx.get('player') || null;
    night += (nightFactor() - night) * Math.min(1, dt * 2);

    updateHand(hands[0], dt, player);
    updateHand(hands[1], dt, player);
    if (demo) demo(dt);
    physics.step(dt);
    updateLanterns(dt);

    // bodies: trails, homing, ground cache
    const bodies = physics.bodies;
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      if (b.frozen) continue;
      if (!b.asleep && !b.held) {
        b.groundY = terrainH(b.pos.x, b.pos.z);
        if (b.trailT > 0 && b.user.trail) {
          b.trailT -= dt;
          const sp2 = b.vel.lengthSq();
          if (sp2 > 3) {
            fx.spark(b.pos.x - b.vel.x * dt * 0.5, b.pos.y - b.vel.y * dt * 0.5, b.pos.z - b.vel.z * dt * 0.5, (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.3, b.user.color, 0.6, b.radius * 0.45, 0.05);
          } else if (b.grounded) b.trailT = 0;
        }
      }
      if (!b.held) {
        const u = b.user;
        if (u.homeAfter && (b.asleep || b.inWater) && b.pos.distanceToSquared(b.home) > 1) { b.awayT += dt; if (b.awayT > u.homeAfter) respawn(b); }
        else if (u.waterHome && b.inWater) { b.awayT += dt; if (b.awayT > u.waterHome) respawn(b); }
        else if (u.roam && b.asleep && b.pos.distanceToSquared(b.home) > u.roam * u.roam) { b.awayT += dt; if (b.awayT > 40) respawn(b); }
        else b.awayT = 0;
      }
    }

    // orbs: pulse + glow (+ the one real light on a held orb)
    fx.glowBegin();
    orbLightTarget = null;
    for (let i = 0; i < orbs.length; i++) {
      const b = orbs[i], u = b.user;
      const held = b.held, raised = held && held.raised;
      const pulse = 0.5 + 0.5 * Math.sin(t * (raised ? 9 : 2.1) + i * 1.3);
      b.mesh.material.emissiveIntensity = 0.55 + 0.22 * pulse + (held ? 0.25 : 0) + (raised ? 0.5 : 0) + night * 0.35;
      const k = 0.14 + 0.45 * night + (held ? 0.15 : 0) + (raised ? 0.35 : 0);
      fx.glow(b.pos.x, b.pos.y, b.pos.z, 0.55 + 0.08 * pulse + (raised ? 0.35 : 0), u.color, k);
      const hgt = b.pos.y - b.groundY;
      if (hgt < 1.6 && hgt > -0.3 && !b.inWater) fx.glow(b.pos.x, b.groundY + 0.025, b.pos.z, 1.1 + hgt * 0.9, u.color, (0.1 + 0.55 * night) * (1 - hgt / 1.6), true);
      if (held && !orbLightTarget) orbLightTarget = b;
    }
    if (orbLightTarget) { orbLight.position.copy(orbLightTarget.pos); orbLight.color.set(orbLightTarget.user.color); }
    orbLightI += ((orbLightTarget ? 2.5 + 9 * night : 0) - orbLightI) * Math.min(1, dt * 6);
    orbLight.intensity = orbLightI;

    // hover highlights
    for (let i = 0; i < 2; i++) {
      const h = hands[i], b = h.hover;
      if (h.active && b && !h.held) fx.glow(b.pos.x, b.pos.y, b.pos.z, (b.bound * 2 + 0.22) * (1 + 0.08 * Math.sin(t * 10)), HAND_COL[i], h.hoverNear ? 0.55 : 0.4);
    }
    // stones + blocks faint beacons, lantern halos
    for (let i = 0; i < stones.length; i++) { const b = stones[i]; if (b.asleep) fx.glow(b.pos.x, b.pos.y + 0.03, b.pos.z, 0.3, 0x7fdfff, 0.1 + 0.1 * Math.sin(t * 1.7 + i) + 0.15 * night); }
    const flick = 0.85 + 0.15 * Math.sin(t * 13) * Math.sin(t * 7.3);
    for (let i = 0; i < lanterns.length; i++) { const b = lanterns[i]; if (!b.frozen) fx.glow(b.pos.x, b.pos.y, b.pos.z, 0.75, 0xffa040, (0.3 + 0.55 * night) * flick); }
    for (let i = 0; i < mallets.length; i++) { const b = mallets[i]; if (b.asleep) fx.glow(b.pos.x + 0.32, b.pos.y, b.pos.z, 0.2, 0xbff4ff, 0.2 + 0.2 * night); }

    // xylophone bars
    const bc = barMesh.instanceColor.array;
    for (let i = 0; i < NB; i++) {
      const bar = bars[i];
      if (bar.wob > 0 || bar.dirty) { bar.wobT += dt; writeBar(bar); }
      bar.glow = Math.max(0, bar.glow - dt * 1.8);
      const g = bar.glow * bar.glow, base = 0.72 + 0.1 * Math.sin(t * 1.4 - i * 0.55) + 0.12 * night;
      bc[i * 3] = bar.color.r * (base + g * 1.4) + g * 0.7;
      bc[i * 3 + 1] = bar.color.g * (base + g * 1.4) + g * 0.7;
      bc[i * 3 + 2] = bar.color.b * (base + g * 1.4) + g * 0.7;
      if (g > 0.02) fx.glow(bar.x, bar.y + 0.05, bar.z, 0.5 + g * 0.5, bar.hex, g * 0.8);
    }
    barMesh.instanceColor.needsUpdate = true;

    // gong swing + shimmer
    if (gong.swingVel !== 0 || gong.swing !== 0 || gong.shimmer > 0) {
      gong.swingVel += (-gong.swing * 14 - gong.swingVel * 0.9) * dt;
      gong.swing += gong.swingVel * dt;
      gong.swing = clamp(gong.swing, -0.5, 0.5);
      if (Math.abs(gong.swing) < 0.0005 && Math.abs(gong.swingVel) < 0.002) { gong.swing = 0; gong.swingVel = 0; }
      gong.shimmer = Math.max(0, gong.shimmer - dt * 0.45);
      gong.glow = Math.max(0, gong.glow - dt * 0.8);
      gong.group.rotation.z = gong.swing * 0.22;
      const sh = gong.shimmer * gong.shimmer * 0.02 * Math.sin(t * 70);
      gong.mesh.scale.set(1, 1 + sh, 1 - sh);
      gong.mat.emissiveIntensity = 0.22 + gong.glow * 0.7 + night * 0.25;
      if (gong.glow > 0.02) fx.glow(gong.pos.x, gong.pos.y, gong.pos.z, 1.6 + gong.glow, 0xffc860, gong.glow * 0.5);
    }

    if (skipLabel.t > 0) {
      skipLabel.t -= dt;
      skipLabel.sp.position.y += dt * 0.35;
      skipLabel.sp.material.opacity = clamp(skipLabel.t / 0.6, 0, 1);
      if (skipLabel.t <= 0) skipLabel.sp.visible = false;
    }

    if (extras) extras.update(dt, t, hands);
    fx.glowEnd();
    fx.update(dt);
  });

  ctx.on('xrend', () => { for (const h of hands) if (h.held) drop(h, true); });
  ctx.on('teleport', () => { for (const h of hands) { h.hn = 0; h.hi = 0; h.strikeOk = false; } });

  // ───────────────────────── desktop mouse (click to play / poke) ─────────────────────────
  const raycaster = new THREE.Raycaster(), ndc = new THREE.Vector2();
  ctx.renderer.domElement.addEventListener('pointerdown', (e) => {
    if (ctx.isXR()) return;
    const r = ctx.renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    camera.updateWorldMatrix(true, false);
    raycaster.setFromCamera(ndc, camera);
    const targets = [barMesh, gong.mesh];
    for (const b of physics.bodies) if (!b.frozen) targets.push(b.mesh);
    const hit = raycaster.intersectObjects(targets, false)[0];
    if (!hit) return;
    if (hit.object === barMesh) strikeBar(hit.instanceId, 1.8, null);
    else if (hit.object === gong.mesh) strikeGong(2.5, null, -1);
    else {
      const b = hit.object.userData.body;
      if (b.kind === 'lantern') { launchLantern(b); return; }
      physics.wake(b); physics.wakeNear(b.pos, 0.7);
      b.vel.copy(raycaster.ray.direction).multiplyScalar(b.kind === 'stone' ? 9 : 5); b.vel.y = b.kind === 'stone' ? 1.2 : 3.5;
      if (b.kind === 'stone') { b.quat.identity(); b.angVel.set(0, 22, 0); }
      b.trailT = 2.5; sfx('throw', b.pos, 0.5);
    }
  });

  // ───────────────────────── debug hooks + demo ─────────────────────────
  function simulateThrow(which = 0, vel = [0, 4, -5], from = null) {
    const b = typeof which === 'number' ? physics.bodies[which] : (typeof which === 'string' ? physics.bodies.find((x) => x.mesh.name === which || x.kind === which) : which);
    if (!b) return null;
    physics.wake(b); physics.wakeNear(b.pos, 0.7);
    if (from) b.pos.set(from[0], from[1], from[2]);
    b.vel.set(vel[0], vel[1], vel[2]);
    if (b.kind === 'stone') { b.quat.identity(); b.angVel.set(0, 22, 0); }
    b.trailT = 2.5; b.skips = 0; b.inWater = false;
    return b;
  }
  const api = {
    extras, physics, fx, hands, orbs, stones, blocks, lanterns, mallets, bars, gong,
    simulateThrow, strikeBar, strikeGong, launchLantern: () => launchLantern(),
    showSkipLabel,
    state: () => ({
      T, bodies: physics.bodies.map((b) => ({ n: b.mesh.name, p: b.pos.toArray().map((v) => +v.toFixed(2)), asleep: b.asleep, held: !!b.held, water: b.inWater, skips: b.user._skips || 0 })),
      fx: fx.counts(), hands: hands.map((h) => ({ active: h.active, held: h.held && h.held.mesh.name, hover: h.hover && h.hover.mesh.name })),
    }),
  };
  window.__lumenInteract = api;

  let demo = null;
  if (params.has('demo')) {
    const which = params.get('demo') || 'all';
    let dT = 0, step = 0, arp = 0, arpT = 0;
    const seq = [
      [0.4, () => simulateThrow(orbs[0], [0.6, 5, -4.5], [-0.4, 1.4, 5])],
      [0.5, () => simulateThrow(orbs[4], [3.2, 4.2, 0.4], [0.3, 1.3, 2.6])],
      [0.6, () => strikeGong(3, null, -1)],
      [0.7, () => launchLantern()],
      [0.8, () => simulateThrow(stones[0], [5.5, 1.2, -6.5], [0.4, 1.0, -21.5])],
      [0.9, () => simulateThrow(orbs[2], [1.6, 2.5, 2.0], [1.9, 1.2, 1.5])],
      [1.4, () => simulateThrow(orbs[5], [-9, 3.5, -0.2], [-1, 1.3, 0.3])],
      [2.2, () => simulateThrow(stones[1], [-6, 1.0, -7], [-0.4, 1.0, -21.5])],
      [0.3, () => { if (!extras) return; const pts = []; for (let i = 0; i < 160; i++) { const a = i * 0.11; pts.push([1.2 + Math.cos(a) * (0.35 + i * 0.004), 1.0 + i * 0.008 + Math.sin(a * 3) * 0.05, 4.6 + Math.sin(a) * (0.35 + i * 0.004)]); } extras.paintStroke(pts); }],
      [0.35, () => { if (!extras) return; const p = new V3(); for (let i = 0; i < 40; i++) { p.set(-1.6 + Math.random() * 1.6, 0.9 + Math.random() * 1.2, 3.6 + Math.random() * 1.4); extras.spawnBubble(p, 0, 0, 0); } }],
      [1.0, () => { if (!extras) return; const tg = extras.targets[1], s = extras.stand; const tt = 0.9; simulateThrow(extras.tossOrbs[0], [(tg.pos.x - s.x) / tt, (tg.pos.y - s.y - 1.4) / tt + 4.905 * tt, (tg.pos.z - s.z) / tt], [s.x, s.y + 1.4, s.z]); }],
    ];
    seq.sort((a, b) => a[0] - b[0]);
    demo = (dt) => {
      dT += dt; arpT -= dt;
      while (step < seq.length && dT >= seq[step][0]) { try { seq[step][1](); } catch (e) { console.error('[interact demo]', e); } step++; }
      if (arpT <= 0 && (which === 'all' || which === 'xylo')) { arpT = 0.22; strikeBar(arp % NB, 1.5 + (arp % 3)); arp++; }
      if (dT > 9) { dT = 0; step = 0; }
    };
  }

  ctx.provide('interact', interact);
  ctx.log && ctx.log('interactions ready:', physics.bodies.length, 'bodies,', physics.statics.length, 'statics');
}
