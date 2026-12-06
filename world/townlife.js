// world/townlife.js — town life: the animals (a cat to pet, a dog that follows you, hens, the fountain pigeons),
// the golden-star hunt, shop-door bells, the fountain's splash, a crackling hearth, butterflies and lamp moths.
// OWNER: townlife agent (this file + world/townlife/*).
//
// Budget: 5 draw calls (animals, stars, bugs, the star counter, one pop-up sprite while it shows) and ~2.2k triangles.
// Everything is hidden and no AI runs when the player is more than ~70 m from town.
//
// Events : star-found {id, count, total} · pet {animal, hand}
// Debug  : window.__lumenTownLife { state(), pet('cat'|'dog'), collectAll(), resetStars(), stats, place(which, x, z, pose, yawDeg), release(),
//          catSpot(i), scare(), checkStars(), starSpots(), simulate(seconds, dt) }
// URL    : ?catat=x,z[,pose[,yawDeg]] (sit|nap|groom|walk|arch|stand)   ?dogat=x,z[,pose[,yawDeg]] (sit|sleep|sniff|walk|stand)
import * as THREE from 'three';
import { U } from './env/util.js';
import { V, SQUARE, SHOPS, HOUSES, SHOP_DOOR_X, toLocal, toWorld } from './village/layout.js';
import { createAnimals } from './townlife/animals.js';
import { createStars } from './townlife/stars.js';

const Y = V.y, DEG = Math.PI / 180;

// ---------------------------------------------------------------- butterflies (day) + moths round the lamps (night)
function createBugs(scene) {
  const F = SQUARE, items = [];
  const COLS = [0xff8fc8, 0xffe066, 0x8fd0ff, 0xffffff, 0xff9a4a, 0xc09bff];
  const tubs = [[39.6, 27.4], [42.6, 27.4], [66.2, 27.6], [66.2, 32.4], [57.1, -5.6], [57.1, 7.0], [48.1, 31.7], [49.1, 31.7], [42.7, 4.9]];
  for (const a of [20, 70, 110, 160, 200, 340]) tubs.push([F.x + Math.cos(a * DEG) * 4.75, F.z + Math.sin(a * DEG) * 4.75]);
  tubs.forEach(([x, z], i) => { items.push({ x, y: Y + 0.95, z, r: 0.45, night: 0, speed: 0.8, flap: 11, size: 0.11, col: COLS[i % COLS.length] }); if (i % 3 === 0) items.push({ x, y: Y + 0.7, z, r: 0.25, night: 0, speed: 2.2, flap: 60, size: 0.032, col: 0xffc21a }); });
  const lamps = [[35.3, 25.5, 0], [42.6, 28.0, 90], [44.5, 32.0, -90], [50.6, 32.0, -90], [50.5, 28.0, 90], [56.8, 33.6, -90], [57.2, 21.5, 0], [60.9, 6.5, 180], [57.2, 4.5, 0], [63.5, 27.8, 90], [63.5, 32.2, -90]];
  lamps.forEach(([x, z, yaw], i) => { const lx = x + 0.3 * Math.cos(yaw * DEG), lz = z - 0.3 * Math.sin(yaw * DEG); for (let k = 0; k < (i % 2 ? 1 : 2); k++) items.push({ x: lx, y: Y + 2.0, z: lz, r: 0.3, night: 1, speed: 2.6, flap: 30, size: 0.07, col: 0xfff6d8 }); });
  const n = items.length;
  const g = new THREE.InstancedBufferGeometry();
  // two wings, each a quad hinged on the body line (x = 0)
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.5, 1, 0, -0.7, 1, 0, 0.6, 0, 0, -0.5, 1, 0, 0.6, 0, 0, 0.5, 0, 0, -0.5, -1, 0, 0.6, -1, 0, -0.7, 0, 0, -0.5, 0, 0, 0.5, -1, 0, 0.6], 3));
  const aC = new Float32Array(n * 3), aS = new Float32Array(n * 4), aK = new Float32Array(n * 3), aCol = new Float32Array(n * 3), c = new THREE.Color();
  items.forEach((b, i) => {
    aC.set([b.x, b.y, b.z], i * 3); aS.set([Math.random() * 10, b.r, b.size, b.night], i * 4); aK.set([b.speed, b.flap, 0], i * 3);
    c.set(b.col); aCol.set([c.r, c.g, c.b], i * 3);
  });
  g.setAttribute('aC', new THREE.InstancedBufferAttribute(aC, 3)); g.setAttribute('aS', new THREE.InstancedBufferAttribute(aS, 4));
  g.setAttribute('aK', new THREE.InstancedBufferAttribute(aK, 3)); g.setAttribute('aCol', new THREE.InstancedBufferAttribute(aCol, 3));
  g.instanceCount = n;
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: U.time, uNight: U.night, uDay: U.dayLight },
    vertexShader: `
attribute vec3 aC; attribute vec4 aS; attribute vec3 aK; attribute vec3 aCol;
uniform float uTime, uNight, uDay;
varying vec3 vCol;
void main() {
  float sd = aS.x, r = aS.y, t = uTime * aK.x + sd * 37.0;
  float vis = aS.w > 0.5 ? smoothstep(0.45, 0.8, uNight) : 1.0 - smoothstep(0.2, 0.55, uNight);
  vec3 c = aC + vec3(sin(t * 0.9 + sd * 5.0) * r + sin(t * 2.3) * r * 0.3, sin(t * 1.7 + sd * 9.0) * r * 0.45 + sin(t * 0.31 + sd) * r * 0.3, cos(t * 0.7 + sd * 3.0) * r + cos(t * 1.9) * r * 0.3);
  vec2 d = vec2(cos(t * 0.9 + sd * 5.0) * 0.9 + cos(t * 2.3) * 0.69, -sin(t * 0.7 + sd * 3.0) * 0.7 - sin(t * 1.9) * 0.57);
  float yaw = atan(d.x, d.y), cy = cos(yaw), sy = sin(yaw);
  float fl = 0.55 + 0.75 * sin(uTime * aK.y + sd * 20.0);
  vec3 p = position * aS.z * vis;
  p.y = abs(p.x) * sin(fl); p.x *= cos(fl);
  p.xz = vec2(cy * p.x + sy * p.z, cy * p.z - sy * p.x);
  gl_Position = projectionMatrix * viewMatrix * vec4(c + p, 1.0);
  vCol = aCol * (aS.w > 0.5 ? 0.9 : 0.35 + 0.65 * uDay) * (0.8 + 0.2 * step(0.5, abs(position.x)));
}`,
    fragmentShader: 'varying vec3 vCol;\nvoid main() { gl_FragColor = vec4(vCol, 1.0);\n#include <colorspace_fragment>\n}',
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'townlife-bugs'; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; scene.add(mesh);
  return { mesh, tris: n * 4, count: n };
}

// ---------------------------------------------------------------- a little pop-up ("★ 3 / 12", "♥")
function createPop(scene) {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 96;
  const g = cv.getContext('2d'), tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false, fog: false }));
  sp.visible = false; sp.renderOrder = 61; sp.name = 'townlife-pop'; scene.add(sp);
  let T = 0, y0 = 0, size = 1;
  return {
    sprite: sp,
    show(text, pos, color, head) {
      g.clearRect(0, 0, 256, 96); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
      g.font = `700 ${text.length > 9 ? 40 : text.length < 3 ? 76 : 54}px Georgia, serif`;
      g.lineWidth = 9; g.strokeStyle = 'rgba(70,35,5,0.9)'; g.strokeText(text, 128, 50); g.fillStyle = color; g.fillText(text, 128, 50);
      tex.needsUpdate = true;
      const d = head ? Math.hypot(head.x - pos.x, head.z - pos.z) : 2;
      size = Math.min(1.6, Math.max(0.42, d * 0.2)); y0 = pos.y + 0.22; T = 1.7;
      sp.position.set(pos.x, y0, pos.z); sp.visible = true;
    },
    update(dt) {
      if (T <= 0) return;
      T -= dt; if (T <= 0) { sp.visible = false; return; }
      const k = 1 - T / 1.7, pop = Math.min(1, k * 8);
      sp.position.y = y0 + k * 0.45; sp.material.opacity = Math.min(1, T * 2.5);
      sp.scale.set(size * pop, size * pop * 0.375, 1);
    },
  };
}

export async function init(ctx) {
  const { scene, params } = ctx;
  const colliders = ctx.get('colliders') || { hits: () => false, resolve: () => false };
  const terrain = ctx.get('terrain'), getHeight = (x, z) => (terrain?.getHeight ? terrain.getHeight(x, z) : Y);
  const head = new THREE.Vector3(), _v = new THREE.Vector3();
  const svc = (n) => ctx.get(n);

  // ---- effects shared by the animals and the stars (all null-safe: audio / interact / build may be missing)
  const pop = createPop(scene);
  const fx = {
    sfx(name, pos, volume = 0.5, pitch = 1) { try { svc('audio')?.play?.(name, { position: pos, volume, pitch }); } catch { /* optional */ } },
    tone(freq, pos, duration = 0.4, type = 'crystal', volume = 0.5) { try { svc('audio')?.tone?.(freq, { position: pos, duration, type, volume }); } catch { /* optional */ } },
    sparkle(pos, color, n, speed) { try { svc('interact')?.burst?.(pos, color, n, speed, 0.6, 0.9, 0.022, 0.25); } catch { /* optional */ } },
    haptic(hand, k, ms) { try { svc('player')?.haptic?.(hand, k, ms); } catch { /* optional */ } },
    coins(n) { try { svc('build')?.addCoins?.(n); } catch { /* optional */ } },
    pop(text, pos, color) { pop.show(text, pos, color, head); },
    purr(pos) { fx.sfx('purr', pos, 0.85, 1); },
    heart(pos, hand) {
      fx.haptic(hand || 'right', 0.3, 40);
      try { svc('interact')?.burst?.(pos, 0xff7fa8, 3, 0.4, 0.95, 1.0, 0.024, -0.15); svc('interact')?.burst?.(pos, 0xfff0c8, 2, 0.5, 0.8, 0.7, 0.016, 0); } catch { /* optional */ }
      _v.copy(pos); _v.y += 0.12; pop.show('♥', _v, '#ff6f9c', head);
    },
  };

  const animals = createAnimals(ctx, { colliders, getHeight, fx });
  const stars = createStars(ctx, { colliders, fx, uTime: U.time, signAt: animals.sign });
  const bugs = createBugs(scene);
  const petEvt = (which, hand) => { animals.pet(which, hand); ctx.emit('pet', { animal: which, hand }); };

  for (const [key, which] of [['catat', 'cat'], ['dogat', 'dog']]) {
    if (!params?.has?.(key)) continue;
    const a = params.get(key).split(','), x = parseFloat(a[0]), z = parseFloat(a[1]);
    if (Number.isFinite(x) && Number.isFinite(z)) animals.place(which, x, z, a[2], a[3] !== undefined ? parseFloat(a[3]) * DEG : undefined);
  }

  // ---- sounds: shop-door bells, the fountain, one hearth
  const shopIn = SHOPS.map(() => false), _l = [0, 0], bellPos = new THREE.Vector3();
  let bells = 0;
  function doorBells() {
    for (let i = 0; i < SHOPS.length; i++) {
      const b = SHOPS[i]; toLocal(b, head.x, head.z, _l);
      const inside = Math.abs(_l[0]) < b.w / 2 && Math.abs(_l[1]) < b.d / 2 && head.y - Y < 3;
      if (inside && !shopIn[i] && Math.abs(_l[0] - SHOP_DOOR_X) < 0.9 && _l[1] > b.d / 2 - 1.3) {
        const p = toWorld(b, SHOP_DOOR_X, b.d / 2 - 0.1); bellPos.set(p[0], Y + 2.1, p[1]); bells++;
        fx.tone(1318.5, bellPos, 0.5, 'bell', 0.5); setTimeout(() => fx.tone(1760, bellPos, 0.8, 'bell', 0.45), 130);
      }
      shopIn[i] = inside;
    }
  }
  const fountainPos = { x: SQUARE.x, y: Y + 1.3, z: SQUARE.z }, hearth = new THREE.Object3D();
  const hearths = HOUSES.map((h) => toWorld(h, 0, -h.d / 2 + 0.6));
  let water = null, fire = null, soundT = 0;
  function loops(dt) {
    soundT -= dt; if (soundT > 0) return; soundT = 0.5;
    const audio = svc('audio'); if (!audio?.attach) return;
    const df = Math.hypot(head.x - SQUARE.x, head.z - SQUARE.z), dv = Math.hypot(head.x - V.x, head.z - V.z);
    try {
      if (!water && df < 34) water = audio.attach(fountainPos, 'water', { volume: 0.55, refDistance: 3 });
      else if (water && df > 46) { water.stop(); water = null; }
      if (dv < 24) {
        let best = 0, bd = 1e9;
        for (let i = 0; i < hearths.length; i++) { const d = (hearths[i][0] - head.x) ** 2 + (hearths[i][1] - head.z) ** 2; if (d < bd) { bd = d; best = i; } }
        hearth.position.set(hearths[best][0], Y + 0.5, hearths[best][1]);
        if (!fire) fire = audio.attach(hearth, 'fire', { volume: 0.4, refDistance: 1.6 });
      } else if (fire && dv > 30) { fire.stop(); fire = null; }
    } catch { water = water || null; }
  }

  // ---- per-frame
  const E = { sleepy: false, xr: false, moving: false, crouch: false, handLow: false, hands: null, calm: !!params?.has?.('lifecalm') };   // ?lifecalm: birds do not startle (for screenshots)
  let active = true, snapped = false, snapWindow = 0, lastSleepy = null, lx = 0, lz = 0, still = 0;
  const isSleepy = () => { const tod = svc('sky')?.timeOfDay?.() ?? 0.5; return tod > 0.775 || tod < 0.235; };
  ctx.on('set-time', () => { snapped = false; snapWindow = 4; });   // a time jump (menu / ?time=): put everyone where they belong
  function setActive(on) {
    if (on === active) return; active = on;
    animals.mesh.visible = on; bugs.mesh.visible = on; stars.setVisible(on);
    if (!on) { if (water) { water.stop(); water = null; } if (fire) { fire.stop(); fire = null; } }
  }
  const frame = (dt, t) => {
    dt = Math.min(dt, 0.1);
    const player = svc('player');
    if (player?.headPosition) player.headPosition(head); else ctx.camera.getWorldPosition(head);
    const dT = Math.min((head.x - 52) ** 2 + (head.z - 14) ** 2, (head.x - V.x) ** 2 + (head.z - V.z) ** 2);
    setActive(dT < 72 * 72);
    pop.update(dt);
    if (!active) return;
    E.sleepy = isSleepy(); E.xr = !!ctx.isXR?.(); E.hands = player?.controllers || null;
    // moving? (own estimate: player.isMoving() only knows about stick / keys, not room-scale steps)
    const mv = Math.hypot(head.x - lx, head.z - lz) / Math.max(dt, 1e-3); lx = head.x; lz = head.z;
    still = mv > 0.25 ? 0 : still + dt; E.moving = still < 0.3;
    E.crouch = false; E.handLow = false;
    if (E.xr) {
      const g = getHeight(head.x, head.z);
      E.crouch = head.y - g < 1.0;
      const hs = E.hands;
      if (hs) for (let k = 0; k < hs.length; k++) { const h = hs[k]; if (h?.connected && h.grip) { h.grip.getWorldPosition(_v); if (_v.y - g < 0.6) E.handLow = true; } }
    }
    snapWindow -= dt;
    if (!snapped || (lastSleepy !== null && lastSleepy !== E.sleepy && (snapWindow > 0 || dT > 45 * 45))) { animals.snap(E.sleepy); snapped = true; }
    lastSleepy = E.sleepy;
    animals.update(dt, t, head, E);
    stars.update(dt, head, E.hands);
    doorBells(); loops(dt);
  };
  ctx.onUpdate(frame);

  // desktop: P pets whichever of the cat / dog is next to you
  addEventListener('keydown', (e) => {
    if (e.code !== 'KeyP' || e.repeat) return;
    const which = animals.nearest(head, 2.4); if (which) petEvt(which, 'right');
  });

  const stats = { drawCalls: 5, triangles: { animals: animals.tris.total, cat: animals.tris.cat, dog: animals.tris.dog, hen: animals.tris.hen, pigeon: animals.tris.pigeon, props: animals.tris.props, stars: stars.tris, bugs: bugs.tris, sign: 4, pop: 2 } };
  stats.triangles.total = stats.triangles.animals + stats.triangles.stars + stats.triangles.bugs + 6;
  const api = {
    stats,
    state: () => ({ active, sleepy: E.sleepy, stars: stars.state(), ...animals.state(), sounds: { water: !!water, fire: !!fire, bells } }),
    pet: (which = 'cat') => { petEvt(which === 'dog' ? 'dog' : 'cat', 'right'); return api.state()[which === 'dog' ? 'dog' : 'cat']; },
    collectAll: () => stars.collectAll(), resetStars: () => { stars.reset(false); return stars.state(); }, checkStars: () => stars.check(),
    place: (which, x, z, pose, yawDeg) => animals.place(which, x, z, pose, Number.isFinite(yawDeg) ? yawDeg * DEG : undefined),
    catSpot: (i) => animals.catSpot(i), release: () => { animals.cat.frozen = null; animals.dog.frozen = null; }, scare: () => animals.scare(null),
    simulate(seconds = 10, dt = 1 / 30) { let t = performance.now() / 1000; for (let k = 0, n = Math.round(seconds / dt); k < n; k++) frame(dt, t += dt); return api.state(); },   // fast-forward the town (tests)
    starSpots: () => stars.spots.map((s) => ({ id: s.id, where: s.where, pos: [+s.x.toFixed(2), s.h, +s.z.toFixed(2)] })),
  };
  window.__lumenTownLife = api;
  ctx.provide('townlife', api);
}
