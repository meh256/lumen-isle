// world/townlife/animals.js — the town's animals: a cat, a dog, three hens + a chick, six pigeons (and a few
// props) as ONE merged mesh. Limbs / heads / tails / wings are posed in the vertex shader from per-animal uniform
// arrays, so the whole lot is a single draw call. OWNER: townlife agent.
import * as THREE from 'three';
import { merge } from '../env/util.js';
import { V, SQUARE, SHOPS, CONDOS, SHOP_DOOR_X, toWorld, inPark, flatFactor } from '../village/layout.js';
import { buildCat, buildDog, buildHen, buildPigeon, buildProps, CAT, DOG, PIGEON } from './models.js';

const TAU = Math.PI * 2, Y = V.y;
const wrap = (a) => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const rnd = (a, b) => a + (b - a) * Math.random();

export const SLOT = { cat: 0, dog: 1, hen: 2, pigeon: 6, props: 12 };
const NA = 13, NHEN = 4, NPIG = 6;

function makeMaterial(u) {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTA = { value: u.A }; sh.uniforms.uTB = { value: u.B }; sh.uniforms.uTC = { value: u.C }; sh.uniforms.uTD = { value: u.D }; sh.uniforms.uTE = { value: u.E };
    sh.vertexShader = `
attribute vec2 aid; attribute vec3 apiv; attribute vec3 aref;
uniform vec4 uTA[${NA}];   // x, y, z, yaw
uniform vec4 uTB[${NA}];   // leg swing, body pitch (about the shoulders), head pitch, head yaw
uniform vec4 uTC[${NA}];   // tail yaw, tail pitch, wing flap, hind-leg angle
uniform vec4 uTD[${NA}];   // spine curl (rad per metre), front-leg angle, back arch (m), roll
uniform vec4 uTE[${NA}];   // front-leg stretch, scale, head roll, wing fold
vec3 tlP; vec3 tlN;
void tlPitch(inout vec3 p, inout vec3 n, float a) { float c = cos(a), s = sin(a); p.yz = vec2(c * p.y + s * p.z, c * p.z - s * p.y); n.yz = vec2(c * n.y + s * n.z, c * n.z - s * n.y); }
void tlYaw(inout vec3 p, inout vec3 n, float a) { float c = cos(a), s = sin(a); p.xz = vec2(c * p.x + s * p.z, c * p.z - s * p.x); n.xz = vec2(c * n.x + s * n.z, c * n.z - s * n.x); }
void tlRoll(inout vec3 p, inout vec3 n, float a) { float c = cos(a), s = sin(a); p.xy = vec2(c * p.x - s * p.y, s * p.x + c * p.y); n.xy = vec2(c * n.x - s * n.y, s * n.x + c * n.y); }
void tlXf() {
  int i = int(aid.x + 0.5); float part = aid.y;
  vec4 A = uTA[i]; vec4 B = uTB[i]; vec4 Cc = uTC[i]; vec4 D = uTD[i]; vec4 E = uTE[i];
  vec3 p = position - apiv; vec3 n = normal;
  if (part > 0.5) {
    if (part < 1.5) { tlRoll(p, n, E.z); tlPitch(p, n, B.z); tlYaw(p, n, B.w); }
    else if (part < 2.5) { tlPitch(p, n, Cc.y); tlYaw(p, n, Cc.x); }
    else if (part < 4.5) { p.y *= 1.0 + E.x; tlPitch(p, n, (part < 3.5 ? B.x : -B.x) + D.y); }
    else if (part < 6.5) { tlPitch(p, n, (part < 5.5 ? -B.x : B.x) * (1.0 - smoothstep(0.2, 0.6, B.y)) + Cc.w); }
    else { float sd = apiv.x > 0.0 ? 1.0 : -1.0; tlRoll(p, n, Cc.z * sd); tlYaw(p, n, E.w * sd); }
  }
  p += apiv;
  if (part < 0.5) p.y += D.z * max(0.0, 1.0 - (p.z * p.z) / (aref.z * aref.z));
  if (part < 2.5 || part > 4.5) { p.y -= aref.x; p.z -= aref.y; tlPitch(p, n, B.y); p.y += aref.x; p.z += aref.y; }
  tlRoll(p, n, D.w);
  tlYaw(p, n, D.x * p.z);
  p *= E.y;
  tlYaw(p, n, A.w);
  tlP = p + A.xyz; tlN = n;
}
` + sh.vertexShader
      .replace('#include <beginnormal_vertex>', 'tlXf();\nvec3 objectNormal = tlN;')
      .replace('#include <begin_vertex>', 'vec3 transformed = tlP;');
  };
  mat.customProgramCacheKey = () => 'lumen-townlife-animals-' + NA;
  return mat;
}

export function createAnimals(ctx, { colliders, getHeight, fx }) {
  const { scene } = ctx;
  const u = { A: [], B: [], C: [], D: [], E: [] };
  for (let i = 0; i < NA; i++) { u.A.push(new THREE.Vector4(0, -80, 0, 0)); u.B.push(new THREE.Vector4(0, 0, 0, 0)); u.C.push(new THREE.Vector4(0, 0, 0, 0)); u.D.push(new THREE.Vector4(0, 0, 0, 0)); u.E.push(new THREE.Vector4(0, 1, 0, 0)); }
  u.A[SLOT.props].set(0, 0, 0, 0);
  const gy = (x, z) => (flatFactor(x, z) >= 0.999 ? Y : getHeight(x, z));
  const _p = { x: 0, z: 0 }, _v = new THREE.Vector3(), _q = new THREE.Vector3();
  const free = (x, z, r) => !colliders.hits(x, z, r);
  const warn = [];

  // ------------------------------------------------------------------ places
  const F = SQUARE;
  const bakery = SHOPS.find((b) => b.id === 'shop-bakery') || SHOPS[0], toys = SHOPS.find((b) => b.id === 'shop-toys') || SHOPS[0];
  // cat spots: where it sits / naps. (ax, az) is where it walks to first; h > 0 means a hop up from there.
  const spots = [];
  const spot = (name, kind, x, z, yaw, h = 0, ax = x, az = z) => {
    if (!free(ax, az, 0.13) || (h === 0 && !free(x, z, 0.13))) { warn.push('cat spot blocked: ' + name); return; }
    spots.push({ name, kind, x, z, yaw, h, ax, az });
  };
  { const p = toWorld(bakery, SHOP_DOOR_X + 0.95, bakery.d / 2 + 0.42); spot('bakery doorstep', 'nap', p[0], p[1], bakery.yaw + 0.5); }
  { const a = 135 * Math.PI / 180, bx = F.x + Math.cos(a) * 3.6, bz = F.z + Math.sin(a) * 3.6, fx_ = -Math.cos(a), fz_ = -Math.sin(a);
    spot('fountain bench', 'nap', bx - fz_ * 0.3 + fx_ * 0.02, bz + fx_ * 0.3 + fz_ * 0.02, Math.atan2(fx_, fz_) + 0.9, 0.5, bx + fx_ * 0.62, bz + fz_ * 0.62); }
  { const p = toWorld(toys, SHOP_DOOR_X + 0.95, toys.d / 2 + 0.42); spot('toy shop doorstep', 'sit', p[0], p[1], toys.yaw - 0.3); }
  spot('under the arch', 'sit', 39.9, 30.75, Math.PI / 2);
  spot('watching the pigeons', 'sit', F.x - 3.3, F.z + 0.5, Math.PI / 2);
  spot('by the flower tubs', 'sit', 47.3, 32.0, -0.4);
  spot('by the barrels', 'sit', 45.7, 28.4, 0.3);
  if (!spots.length) spots.push({ name: 'street', kind: 'sit', x: 48, z: 30, yaw: 0, h: 0, ax: 48, az: 30 });
  const NIGHT_SPOT = 0;

  // dog beat: Condo Row + the playground. HOME is the porch of Sunrise Court (its bowl is there).
  const condoA = CONDOS[0];
  const homeP = condoA ? toWorld(condoA, 0.35, condoA.d / 2 + 0.5) : [60.9, 14.3], bowlP = condoA ? toWorld(condoA, 1.05, condoA.d / 2 + 0.32) : [61, 15];
  const nodes = [
    { x: 59, z: 23.2, nb: [1] }, { x: 59.2, z: 15.2, nb: [0, 2, 4, 7] }, { x: 57.4, z: 17.5, nb: [1, 3] }, { x: 55.7, z: 14.6, nb: [2] },
    { x: 59, z: 6.5, nb: [1, 5] }, { x: 59, z: -1.5, nb: [4, 6] }, { x: 59, z: -7.6, nb: [5] }, { x: homeP[0], z: homeP[1], nb: [1] },
  ];
  const HOME = 7, toHome = [1, 7, 1, 2, 1, 4, 5, 7];
  for (const n of nodes) { colliders.resolve(n, 0.28); }

  // hens: a patch of the village green beside the player's house, with a little coop
  const HP = { x: V.x + Math.cos(-25 * Math.PI / 180) * 6.2, z: V.z + Math.sin(-25 * Math.PI / 180) * 6.2, r: 1.5 };
  const COOP = { x: V.x + Math.cos(-12 * Math.PI / 180) * 6.5, z: V.z + Math.sin(-12 * Math.PI / 180) * 6.5, yaw: -2.0 };
  COOP.dx = COOP.x + Math.sin(COOP.yaw) * 0.85; COOP.dz = COOP.z + Math.cos(COOP.yaw) * 0.85;
  if (free(COOP.x, COOP.z, 0.5)) colliders.addCircle?.(COOP.x, COOP.z, 0.46, 'coop'); else warn.push('coop overlaps something');

  // ------------------------------------------------------------------ the mesh
  const models = [buildCat(SLOT.cat), buildDog(SLOT.dog),
    buildHen(SLOT.hen, 0xfff6e8), buildHen(SLOT.hen + 1, 0xb8743c), buildHen(SLOT.hen + 2, 0x4a4248), buildHen(SLOT.hen + 3, 0xffd84a, 0.5, false)];
  const PT = [0x8f9aa8, 0x7c8798, 0xa9b0ba, 0x8f9aa8, 0xc9c2b8, 0x6f7a8c];
  for (let k = 0; k < NPIG; k++) models.push(buildPigeon(SLOT.pigeon + k, PT[k]));
  const SIGN = { x: 39.6, z: 28.45, yaw: Math.PI / 2 };   // the star-hunt counter board (stars.js draws its face)
  colliders.addCircle?.(SIGN.x, SIGN.z, 0.08, 'post');
  models.push(buildProps(SLOT.props, [{ kind: 'coop', x: COOP.x, y: Y, z: COOP.z, yaw: COOP.yaw }, { kind: 'bowl', x: bowlP[0], y: Y, z: bowlP[1], yaw: 0 }, { kind: 'post', x: SIGN.x, y: Y, z: SIGN.z, yaw: SIGN.yaw }]));
  const tris = { cat: models[0].tris, dog: models[1].tris, hen: models[2].tris, pigeon: models[6].tris, props: models[models.length - 1].tris, total: models.reduce((s, m) => s + m.tris, 0) };
  const mesh = new THREE.Mesh(merge(models.flatMap((m) => m.geos)), makeMaterial(u));
  mesh.name = 'townlife-animals'; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; scene.add(mesh);

  // ------------------------------------------------------------------ shared movement
  function stepTo(a, tx, tz, sp, dt, rad, turn) {
    const dx = tx - a.x, dz = tz - a.z, dl = Math.sqrt(dx * dx + dz * dz), st = sp * dt;
    if (dl < 1e-4) return 0;
    const k = Math.min(1, st / dl), ox = a.x, oz = a.z;
    _p.x = a.x + dx * k; _p.z = a.z + dz * k;
    if (rad > 0) colliders.resolve(_p, rad);
    a.x = _p.x; a.z = _p.z;
    const mx = a.x - ox, mz = a.z - oz;
    if (mx * mx + mz * mz < st * st * 0.09) a.stuck += dt; else a.stuck = Math.max(0, a.stuck - dt * 0.5);
    a.yaw += wrap(Math.atan2(dx, dz) - a.yaw) * Math.min(1, dt * turn);
    a.moving = true;
    return dl - st;
  }
  const face = (a, tx, tz, dt, rate) => { a.yaw += wrap(Math.atan2(tx - a.x, tz - a.z) - a.yaw) * Math.min(1, dt * rate); };
  // is a hand resting on the animal? returns the hand ('left' | 'right') once per stroke
  function petCheck(a, bx, by, bz, r, dt, E) {
    let near = null;
    const hs = E.hands;
    if (hs) for (let k = 0; k < hs.length; k++) {
      const h = hs[k]; if (!h || !h.connected || !h.grip) continue;
      h.grip.getWorldPosition(_v);
      const dx = _v.x - bx, dy = _v.y - by, dz = _v.z - bz;
      if (dx * dx + dy * dy + dz * dz < r * r) near = h.handedness || 'right';
    }
    if (!near) { a.petT = 0; return null; }
    a.petT += dt;
    if (a.petT > 0.18 && a.petCd <= 0) { a.petCd = 1.15; return near; }
    return null;
  }

  // ================================================================== the cat
  const CS = CAT.scale;
  const cat = {
    x: 0, z: 0, h: 0, yaw: 0, state: 'sit', t: 5, spot: 0, ax: 0, az: 0,
    px: new Float32Array(6), pz: new Float32Array(6), ph: new Float32Array(6), pn: 0, pi: 0, hop: -1, hx: 0, hz: 0, hh: 0, after: '',
    wSit: 1, wLie: 0, wGroom: 0, sit: 1, lie: 0, groom: 0, arch: 0, walk: 0, phase: 0, hy: 0, hp: 0, groomT: 4,
    petT: 0, petCd: 0, happy: 0, callCd: 0, stillT: 0, comeT: 0, near: false, stuck: 0, moving: false, speed: 0.95, frozen: null, pets: 0,
  };
  function catPlace(i, asleep) {
    const S = spots[i]; cat.spot = i; cat.x = S.x; cat.z = S.z; cat.h = S.h; cat.yaw = S.yaw; cat.ax = S.ax; cat.az = S.az; cat.hop = -1; cat.after = '';
    cat.state = asleep || S.kind === 'nap' ? 'nap' : 'sit'; cat.t = cat.state === 'nap' ? rnd(14, 28) : rnd(6, 14); cat.groomT = rnd(2, 5);
  }
  function catGo(i) {
    const c = cat, S = spots[i]; let n = 0;
    if (c.h > 0.05) { c.px[n] = c.ax; c.pz[n] = c.az; c.ph[n] = 0; n++; }
    const sx = n ? c.ax : c.x;
    if (Math.abs(sx - S.ax) > 2.5) {
      const lane = 30 + rnd(-0.85, 0.85);
      c.px[n] = clamp(sx, 39.8, 55.4); c.pz[n] = lane; c.ph[n] = 0; n++;
      c.px[n] = clamp(S.ax, 39.8, 55.4); c.pz[n] = lane; c.ph[n] = 0; n++;
    }
    c.px[n] = S.ax; c.pz[n] = S.az; c.ph[n] = 0; n++;
    if (S.h > 0 || S.x !== S.ax || S.z !== S.az) { c.px[n] = S.x; c.pz[n] = S.z; c.ph[n] = S.h; n++; }
    c.pn = n; c.pi = 0; c.spot = i; c.state = 'walk'; c.after = ''; c.stuck = 0; c.hop = -1;
  }
  function catNext(sleepy) {
    if (sleepy) return NIGHT_SPOT;
    let i = (Math.random() * spots.length) | 0;
    if (i === cat.spot) i = (i + 1) % spots.length;
    return i;
  }
  function catHopDown(after) { const c = cat; c.px[0] = c.ax; c.pz[0] = c.az; c.ph[0] = 0; c.pn = 1; c.pi = 0; c.state = 'walk'; c.after = after; c.hop = -1; }
  function catPos(out) { return out.set(cat.x, Y + cat.h + (0.24 - 0.1 * cat.lie) * CS, cat.z); }
  function petCat(hand) {
    const c = cat; c.happy = 2; c.pets++;
    catPos(_q); fx.purr(_q); fx.heart(_q, hand);
    if (c.state === 'walk' && c.h < 0.05 && c.hop < 0) { c.state = 'come'; c.comeT = 0; }
    if (c.state === 'come') c.comeT = Math.min(c.comeT, 8);
  }

  function catUpdate(dt, t, head, E) {
    const c = cat; c.moving = false; c.petCd -= dt; c.callCd -= dt; c.happy = Math.max(0, c.happy - dt);
    const dxp = head.x - c.x, dzp = head.z - c.z, dp = Math.sqrt(dxp * dxp + dzp * dzp) || 1e-3;
    if (c.frozen) { c.wSit = c.frozen === 'sit' || c.frozen === 'groom' ? 1 : 0; c.wLie = c.frozen === 'nap' ? 1 : 0; c.wGroom = c.frozen === 'groom' ? 1 : 0; c.moving = c.frozen === 'walk'; if (c.frozen === 'arch') c.happy = 1; }
    else {
      let calling = false;
      if (dp < 5 && c.callCd <= 0 && !E.sleepy) {
        if (E.crouch || E.handLow) calling = true;
        else if (!E.xr) { if (!E.moving && dp < 3.2) c.stillT += dt; else c.stillT = 0; calling = c.stillT > 1.6; }
      } else c.stillT = 0;
      c.t -= dt;
      if (c.state === 'walk') {
        c.wSit = 0; c.wLie = 0; c.wGroom = 0;
        if (calling && c.h < 0.05 && c.hop < 0) { c.state = 'come'; c.comeT = 0; }
        else {
          const i = c.pi, tx = c.px[i], tz = c.pz[i], th = c.ph[i]; let done = false;
          if (c.hop >= 0 || Math.abs(th - c.h) > 0.05) {          // a hop up onto (or down off) the bench
            if (c.hop < 0) { c.hop = 0; c.hx = c.x; c.hz = c.z; c.hh = c.h; }
            c.hop = Math.min(1, c.hop + dt / 0.5);
            const f = c.hop, e = f * f * (3 - 2 * f);
            c.x = c.hx + (tx - c.hx) * e; c.z = c.hz + (tz - c.hz) * e; c.h = c.hh + (th - c.hh) * e + 0.16 * Math.sin(Math.PI * f);
            c.yaw += wrap(Math.atan2(tx - c.hx, tz - c.hz) - c.yaw) * Math.min(1, dt * 10); c.moving = true;
            if (f >= 1) { c.hop = -1; c.h = th; done = true; }
          } else if (stepTo(c, tx, tz, c.speed, dt, 0.13, 7) < 0.06 || c.stuck > 1.5) done = true;
          if (done) {
            c.stuck = 0; c.pi++;
            if (c.pi >= c.pn) { if (c.after === 'come') { c.after = ''; c.state = 'come'; c.comeT = 0; } else catPlace(c.spot, E.sleepy); }
          }
        }
      } else if (c.state === 'come') {
        c.comeT += dt; c.wLie = 0; c.wGroom = 0;
        if (dp > 7 || c.comeT > 30 || E.sleepy) { c.callCd = 12; c.stillT = 0; c.near = false; catGo(catNext(E.sleepy)); }
        else {
          if (c.near ? dp > 1.35 : dp < 0.8 || c.stuck > 1.2) { c.near = !c.near; c.stuck = 0; }
          if (c.near) { c.wSit = 1; face(c, head.x, head.z, dt, 5); }
          else { c.wSit = 0; stepTo(c, head.x - (dxp / dp) * 0.62, head.z - (dzp / dp) * 0.62, 1.35, dt, 0.13, 8); }
        }
      } else {   // sit / nap at a spot
        const nap = c.state === 'nap';
        c.wSit = nap ? 0 : 1; c.wLie = nap ? 1 : 0;
        if (nap) c.wGroom = 0;
        else { c.groomT -= dt; if (c.groomT <= 0) { c.wGroom = c.wGroom ? 0 : 1; c.groomT = c.wGroom ? rnd(2.5, 4.5) : rnd(4, 9); } }
        if (calling && c.happy <= 0) { c.near = false; if (c.h > 0.05) catHopDown('come'); else { c.state = 'come'; c.comeT = 0; } }
        else if (E.sleepy) { if (c.spot !== NIGHT_SPOT) catGo(NIGHT_SPOT); else { c.state = 'nap'; c.t = 5; } }
        else if (c.t <= 0 && c.happy <= 0 && dp > 1.2) catGo(catNext(false));
      }
      catPos(_q);
      const hand = petCheck(c, _q.x, _q.y, _q.z, 0.27, dt, E);
      if (hand) petCat(hand);
    }
    // ---- pose → uniforms
    const k = Math.min(1, dt * 4.5);
    c.sit += (c.wSit - c.sit) * k; c.lie += (c.wLie - c.lie) * k; c.groom += (c.wGroom * c.wSit - c.groom) * k;
    c.arch += ((c.happy > 0.25 ? 1 : 0) - c.arch) * Math.min(1, dt * 6);
    c.walk += ((c.moving ? 1 : 0) - c.walk) * Math.min(1, dt * 8);
    if (c.moving) c.phase += dt * (c.state === 'come' ? 13 : 9.5);
    const awake = 1 - c.lie, look = dp < 3.2 && c.groom < 0.3 ? awake : 0;
    c.hy += (clamp(wrap(Math.atan2(dxp, dzp) - c.yaw), -1.1, 1.1) * look - c.hy) * Math.min(1, dt * 5);
    c.hp += ((look ? clamp((head.y - Y - c.h - 0.4) / dp, 0, 0.7) : 0) - c.hp) * Math.min(1, dt * 5);
    const th = 0.77 * c.sit, rub = c.arch * Math.sin(t * 5.2);
    u.A[SLOT.cat].set(c.x, Y + c.h + (0.0525 * c.sit - 0.115 * c.lie) * CS, c.z, c.yaw + rub * 0.12);
    u.B[SLOT.cat].set(Math.sin(c.phase) * 0.55 * c.walk + 0.45 * c.groom, th,
      -th * 0.82 - 0.42 * c.lie + c.hp * (1 - c.groom) + c.groom * (-0.5 + 0.16 * Math.sin(t * 9)) + c.arch * 0.25,
      c.hy + rub * 0.35 + c.groom * 0.3);
    const idle = (1 - c.sit) * (1 - c.lie);
    u.C[SLOT.cat].set(c.sit * (1.25 + 0.12 * Math.sin(t * 1.7)) + c.lie * 1.5 + idle * Math.sin(t * 1.5) * 0.3 + c.arch * Math.sin(t * 7) * 0.2,
      idle * (-0.75 - 0.5 * c.arch) - c.sit * 0.5 + c.lie * 0.6, 0, c.sit * (1.5 - th) + c.lie * 1.45);
    u.D[SLOT.cat].set(c.lie * 3.3, c.lie * 1.45 + c.groom * 0.5, c.arch * 0.04 * (1 - c.lie * 0.5) + c.lie * 0.006 * Math.sin(t * 1.6), 0);
    u.E[SLOT.cat].set(0.35 * c.sit, 1, rub * 0.2 + c.lie * 0.25, 0);
  }

  // ================================================================== the dog
  const dog = {
    x: nodes[1].x, z: nodes[1].z, y: Y, yaw: 0, state: 'idle', t: 2, node: 1, prev: 1, tgt: 1,
    wSit: 0, wLie: 0, wSniff: 0, sit: 0, lie: 0, sniff: 0, walk: 0, phase: 0, wagPh: 0, wag: 0, hy: 0, hp: 0, hop: 0,
    petT: 0, petCd: 0, happy: 0, followT: 0, greetT: 0, greetCd: 0, stillT: 0, stuck: 0, moving: false, warp: 0, scale: 1, yipCd: 0, frozen: null, pets: 0,
  };
  function dogNearestNode() { let b = 0, bd = 1e9; for (let i = 0; i < nodes.length; i++) { const dx = nodes[i].x - dog.x, dz = nodes[i].z - dog.z, d = dx * dx + dz * dz; if (d < bd) { bd = d; b = i; } } return b; }
  function dogPos(out) { return out.set(dog.x, dog.y + 0.46 - 0.22 * dog.lie, dog.z); }
  function yip(vol) { if (dog.yipCd > 0) return; dog.yipCd = 2.5; dogPos(_q); fx.sfx('chirp', _q, vol, 0.33); }
  function petDog(hand) {
    const d = dog; d.happy = 2.2; d.pets++; d.hop = 1;
    dogPos(_q); fx.heart(_q, hand); d.yipCd = 0; yip(0.6);
    if (d.state !== 'sleep') { d.state = 'follow'; d.followT = 24; d.stuck = 0; d.stillT = 0; }
  }
  function dogUpdate(dt, t, head, E) {
    const d = dog; d.moving = false; d.petCd -= dt; d.greetCd -= dt; d.yipCd -= dt; d.happy = Math.max(0, d.happy - dt); d.hop = Math.max(0, d.hop - dt * 1.6);
    const dxp = head.x - d.x, dzp = head.z - d.z, dp = Math.sqrt(dxp * dxp + dzp * dzp) || 1e-3;
    let wag = 0.3, wagHz = 7;
    if (d.frozen) { d.wSit = d.frozen === 'sit' ? 1 : 0; d.wLie = d.frozen === 'sleep' ? 1 : 0; d.wSniff = d.frozen === 'sniff' ? 1 : 0; d.moving = d.frozen === 'walk'; wag = 0.6; wagHz = 15; }
    else {
      if (d.warp > 0) {   // a last-resort hop home if it ever gets properly stuck
        const w0 = d.warp; d.warp = Math.max(0, d.warp - dt * 2.5);
        if (w0 > 0.5 && d.warp <= 0.5) { d.x = nodes[d.tgt].x; d.z = nodes[d.tgt].z; d.node = d.tgt; d.state = 'idle'; d.t = 2; d.stuck = 0; }
        d.scale = Math.abs(d.warp * 2 - 1);
      } else d.scale = 1;
      if (d.state === 'idle') {
        d.wSit = 0; d.wLie = 0; d.t -= dt;
        if (d.t <= 0) {
          d.wSniff = 0;
          if (E.sleepy) { if (d.node === HOME) { d.state = 'sleep'; } else { d.tgt = toHome[d.node]; d.state = 'trot'; } }
          else {
            const nb = nodes[d.node].nb; let n = nb[(Math.random() * nb.length) | 0];
            if ((n === d.prev || (n === HOME && Math.random() < 0.7)) && nb.length > 1) n = nb[(nb.indexOf(n) + 1) % nb.length];
            d.tgt = n; d.state = 'trot'; d.stuck = 0;
          }
        }
      } else if (d.state === 'trot') {
        d.wSit = 0; d.wLie = 0; d.wSniff = 0;
        if (stepTo(d, nodes[d.tgt].x, nodes[d.tgt].z, 1.7, dt, 0.2, 6) < 0.12 || d.stuck > 2) {
          d.prev = d.node; d.node = d.tgt; d.stuck = 0;
          if (E.sleepy && d.node !== HOME) d.tgt = toHome[d.node];
          else if (E.sleepy) d.state = 'sleep';
          else { d.state = 'idle'; d.t = rnd(1.5, 6); d.wSniff = Math.random() < 0.55 ? 1 : 0; }
        }
      } else if (d.state === 'greet') {
        d.greetT += dt; d.wSniff = 0; wag = 0.75; wagHz = 17;
        face(d, head.x, head.z, dt, 6);
        if (!E.moving && dp < 2.6) d.stillT += dt; else d.stillT = 0;
        d.wSit = d.stillT > 0.8 ? 1 : 0;
        if (dp > 4.6 || (d.greetT > 9 && !d.wSit) || d.greetT > 45 || E.sleepy) { d.greetCd = 10; d.wSit = 0; d.state = 'trot'; d.stuck = 0; }
      } else if (d.state === 'follow') {
        d.followT -= dt; d.wSniff = 0; d.wLie = 0; wag = 0.75; wagHz = 17;
        if (d.followT <= 0 || dp > 24 || E.sleepy || inPark(head.x, head.z, 1) || d.stuck > 2.5) { d.state = 'return'; d.tgt = dogNearestNode(); d.stuck = 0; d.wSit = 0; d.greetCd = 12; }
        else if (dp > 1.5) { d.wSit = 0; d.stillT = 0; stepTo(d, head.x - (dxp / dp) * 1.05, head.z - (dzp / dp) * 1.05, dp > 4 ? 3.4 : 2.1, dt, 0.2, 7); }
        else { face(d, head.x, head.z, dt, 6); if (!E.moving) d.stillT += dt; else d.stillT = 0; d.wSit = d.stillT > 0.8 ? 1 : 0; }
      } else if (d.state === 'return') {
        d.wSit = 0;
        if (stepTo(d, nodes[d.tgt].x, nodes[d.tgt].z, 2.1, dt, 0.2, 6) < 0.15) { d.prev = d.node = d.tgt; d.state = 'idle'; d.t = 1.5; d.stuck = 0; }
        else if (d.stuck > 2.5 && d.warp <= 0) d.warp = 1;
      } else if (d.state === 'sleep') {
        d.wLie = 1; d.wSit = 0; d.wSniff = 0; wag = d.happy > 0 ? 0.5 : 0.03; wagHz = d.happy > 0 ? 12 : 2;
        if (!E.sleepy) { d.wLie = 0; d.state = 'idle'; d.t = 1.5; }
      }
      if ((d.state === 'idle' || d.state === 'trot') && dp < 3.2 && d.greetCd <= 0 && !E.sleepy && Math.abs(head.y - d.y) < 3) { d.state = 'greet'; d.greetT = 0; d.stillT = 0; yip(0.45); }
      if (dp < 3.5 && d.state !== 'sleep') { wag = 0.75; wagHz = 17; }
      d.y = d.state === 'follow' || d.state === 'return' ? gy(d.x, d.z) : Y;
      dogPos(_q);
      const hand = petCheck(d, _q.x, _q.y, _q.z, 0.3, dt, E);
      if (hand) petDog(hand);
    }
    const k = Math.min(1, dt * 5);
    d.sit += (d.wSit - d.sit) * k; d.lie += (d.wLie - d.lie) * k; d.sniff += (d.wSniff - d.sniff) * k;
    d.walk += ((d.moving ? 1 : 0) - d.walk) * Math.min(1, dt * 8);
    if (d.moving) d.phase += dt * 12;
    d.wag += (wag - d.wag) * Math.min(1, dt * 4); d.wagPh += dt * wagHz;
    const look = dp < 4 && d.sniff < 0.3 && d.lie < 0.5 ? 1 : 0;
    d.hy += (clamp(wrap(Math.atan2(dxp, dzp) - d.yaw), -1.0, 1.0) * look - d.hy) * Math.min(1, dt * 5);
    d.hp += ((look ? clamp((head.y - d.y - 0.55) / dp, 0, 0.6) : 0) - d.hp) * Math.min(1, dt * 5);
    const th = 0.83 * d.sit, hopY = Math.abs(Math.sin(d.hop * 9.4)) * 0.09 * d.hop;
    u.A[SLOT.dog].set(d.x, d.y + (0.0675 * d.sit - 0.25 * d.lie) * DOG.scale + hopY + Math.abs(Math.sin(d.phase)) * 0.015 * d.walk, d.z, d.yaw);
    u.B[SLOT.dog].set(Math.sin(d.phase) * 0.62 * d.walk, th - d.sniff * 0.2,
      -th * 0.85 - d.sniff * (0.42 + 0.07 * Math.sin(t * 11)) - d.lie * 0.35 + d.hp + Math.sin(t * 6) * 0.02, d.hy);
    u.C[SLOT.dog].set(Math.sin(d.wagPh) * d.wag, -0.2 + d.lie * 0.5, 0, d.sit * (1.5 - th) + d.lie * 1.45);
    u.D[SLOT.dog].set(d.lie * 1.0, d.lie * 1.45, 0, 0);
    u.E[SLOT.dog].set(0.25 * d.sit, d.scale, d.happy > 0 ? Math.sin(t * 4) * 0.18 : d.sit * 0.12 * Math.sin(t * 0.7), 0);
  }

  // ================================================================== the hens
  const hens = [];
  for (let k = 0; k < NHEN; k++) {
    const a = k * 1.7 + 0.4, r = 0.4 + 0.3 * k;
    hens.push({ k, x: HP.x + Math.cos(a) * r, z: HP.z + Math.sin(a) * r, yaw: a, state: 'peck', t: rnd(1, 4), tx: HP.x, tz: HP.z, fx: 0, fz: 1,
      walk: 0, phase: 0, peck: 0, flee: 0, scale: 1, hidden: false, stuck: 0, moving: false, S: k === 3 ? 0.5 : 1 });
  }
  let cluckCd = 0;
  function henTarget(h) { const a = Math.random() * TAU, r = Math.sqrt(Math.random()) * HP.r; h.tx = HP.x + Math.cos(a) * r; h.tz = HP.z + Math.sin(a) * r; }
  function hensUpdate(dt, t, head, E) {
    cluckCd -= dt;
    for (let k = 0; k < NHEN; k++) {
      const h = hens[k]; h.moving = false; h.t -= dt;
      const dxp = head.x - h.x, dzp = head.z - h.z, dp2 = dxp * dxp + dzp * dzp;
      let wPeck = 0;
      if (h.state === 'in') {
        h.scale = Math.max(0, h.scale - dt * 3); h.hidden = h.scale <= 0;
        if (!E.sleepy && h.t <= 0) { h.state = 'walk'; h.hidden = false; h.x = COOP.dx; h.z = COOP.dz; henTarget(h); h.t = 6; }
      } else {
        h.scale = Math.min(1, h.scale + dt * 3);
        if (dp2 < 1.75 * 1.75 && h.state !== 'flee' && Math.abs(head.y - Y) < 3 && !E.calm) {   // someone is walking at us: scurry!
          const dp = Math.sqrt(dp2) || 1e-3, j = rnd(-0.6, 0.6), cx = -dxp / dp, cz = -dzp / dp;
          h.fx = cx * Math.cos(j) - cz * Math.sin(j); h.fz = cx * Math.sin(j) + cz * Math.cos(j);
          const ox = h.x + h.fx * 2.5 - HP.x, oz = h.z + h.fz * 2.5 - HP.z;   // do not get herded off across the village
          if (ox * ox + oz * oz > 30) { const hd = Math.sqrt((HP.x - h.x) ** 2 + (HP.z - h.z) ** 2) || 1, sx = cz * (j > 0 ? 1 : -1), sz = -cx * (j > 0 ? 1 : -1); h.fx = (HP.x - h.x) / hd * 0.7 + sx * 0.7; h.fz = (HP.z - h.z) / hd * 0.7 + sz * 0.7; }
          h.state = 'flee'; h.t = rnd(0.7, 1.15); h.stuck = 0;
          if (cluckCd <= 0) { cluckCd = 0.7; _q.set(h.x, Y + 0.25, h.z); fx.sfx('chirp', _q, 0.3, h.S < 1 ? 1.5 : 0.85); }
        }
        if (h.state === 'flee') {
          stepTo(h, h.x + h.fx, h.z + h.fz, 2.7, dt, 0.1, 14);
          if (h.t <= 0) { h.state = 'idle'; h.t = rnd(0.6, 1.5); }
        } else if (E.sleepy) {
          if (stepTo(h, COOP.dx, COOP.dz, 1.0, dt, 0.08, 7) < 0.12 || h.stuck > 2) { h.state = 'in'; h.t = rnd(0.5, 3) + k; }
        } else if (h.S < 1 && h.state !== 'flee') {       // the chick trails after the first hen
          const m = hens[0], tx = m.x - Math.sin(m.yaw) * 0.38, tz = m.z - Math.cos(m.yaw) * 0.38, ex = tx - h.x, ez = tz - h.z, e2 = ex * ex + ez * ez;
          if (m.hidden) { if (stepTo(h, COOP.dx, COOP.dz, 1.0, dt, 0.05, 8) < 0.1) { h.state = 'in'; h.t = 1; } }
          else if (e2 > 0.2 * 0.2) stepTo(h, tx, tz, e2 > 1 ? 1.6 : 0.8, dt, 0.05, 10); else wPeck = 1;
        } else if (h.state === 'walk') {
          if (stepTo(h, h.tx, h.tz, 0.55, dt, 0.1, 6) < 0.08 || h.stuck > 1 || h.t <= 0) { h.state = Math.random() < 0.7 ? 'peck' : 'idle'; h.t = rnd(1.5, 5); h.stuck = 0; }
        } else {
          wPeck = h.state === 'peck' ? 1 : 0;
          if (h.t <= 0) { h.state = 'walk'; h.t = 7; henTarget(h); }
        }
      }
      h.peck += (wPeck - h.peck) * Math.min(1, dt * 6);
      h.flee += ((h.state === 'flee' ? 1 : 0) - h.flee) * Math.min(1, dt * 9);
      h.walk += ((h.moving ? 1 : 0) - h.walk) * Math.min(1, dt * 10);
      if (h.moving) h.phase += dt * (h.state === 'flee' ? 30 : 14) / Math.sqrt(h.S);
      const pk = h.peck * Math.max(0, Math.sin(t * 6.5 + k * 2.1)), s = SLOT.hen + k;
      u.A[s].set(h.x, h.hidden ? -80 : Y, h.z, h.yaw);
      u.B[s].set(Math.sin(h.phase) * 0.75 * h.walk, -0.75 * pk + h.flee * 0.15, -0.45 * pk + Math.sin(h.phase * 2) * 0.22 * h.walk * (1 - h.flee), Math.sin(t * 0.9 + k * 3) * 0.5 * (1 - h.peck) * (1 - h.walk));
      u.C[s].set(0, -0.15 * pk, h.flee * (0.5 + 0.5 * Math.sin(t * 34 + k)), 0);
      u.E[s].set(0, h.scale, 0, 0);
    }
  }

  // ================================================================== the pigeons
  const PS = PIGEON.scale, PERCH_Y = Y + 1.66, PERCH_R = 0.84;
  const pigs = [];
  for (let k = 0; k < NPIG; k++) {
    const a = 0.6 + k * (TAU / NPIG) + rnd(-0.3, 0.3), r = rnd(2.5, 3.1);
    pigs.push({ k, x: F.x + Math.cos(a) * r, y: Y, z: F.z + Math.sin(a) * r, yaw: rnd(0, TAU), state: 'ground', sub: 'peck', t: rnd(1, 5), tx: 0, ty: 0, tz: 0, dest: 'ground',
      ang: a, r, dir: k % 2 ? 1 : -1, hT: rnd(3.2, 4.6), rT: rnd(2.4, 3.3), flyT: 0, delay: 0, clearT: 0, walk: 0, phase: 0, peck: 0, fly: 0, tuck: 0, stuck: 0, moving: false });
  }
  function pigGroundTarget(p, a) { const r = rnd(2.5, 3.1); p.tx = F.x + Math.cos(a) * r; p.tz = F.z + Math.sin(a) * r; p.ty = Y; }
  function pigPerch(p) { const a = 0.5 + p.k * (TAU / NPIG); p.tx = F.x + Math.cos(a) * PERCH_R; p.tz = F.z + Math.sin(a) * PERCH_R; p.ty = PERCH_Y; p.dest = 'perch'; p.state = 'goto'; }
  let flutterCd = 0, flights = 0;
  function scare(head) {
    let any = false;
    for (let k = 0; k < NPIG; k++) {
      const p = pigs[k]; if (p.state !== 'ground') continue;
      const dx = head ? head.x - p.x : 0, dz = head ? head.z - p.z : 0;
      if (head && dx * dx + dz * dz > 36) continue;
      p.state = 'up'; p.flyT = 0; p.delay = rnd(0, 0.35); p.ang = Math.atan2(p.z - F.z, p.x - F.x); p.r = Math.sqrt((p.x - F.x) ** 2 + (p.z - F.z) ** 2);
      p.hT = rnd(3.2, 4.6); p.rT = rnd(2.4, 3.3); any = true;
    }
    if (any) { flights++; if (flutterCd <= 0) { flutterCd = 1.5; _q.set(F.x, Y + 1.5, F.z); if (head) { _q.x += (head.x - F.x) * 0.5; _q.z += (head.z - F.z) * 0.5; } fx.sfx('whoosh', _q, 0.4, 1.7); } }
    return any;
  }
  function pigeonsUpdate(dt, t, head, E) {
    flutterCd -= dt;
    const pfx = head.x - F.x, pfz = head.z - F.z, pF = Math.sqrt(pfx * pfx + pfz * pfz), low = Math.abs(head.y - Y) < 3.5;
    let startle = false;
    for (let k = 0; k < NPIG; k++) {
      const p = pigs[k]; p.moving = false; p.t -= dt;
      let wPeck = 0, wTuck = 0;
      if (p.state === 'ground') {
        const dx = head.x - p.x, dz = head.z - p.z;
        if (low && !E.calm && dx * dx + dz * dz < 2.5 * 2.5) startle = true;
        if (E.sleepy) pigPerch(p);
        else if (p.sub === 'walk') { if (stepTo(p, p.tx, p.tz, 0.4, dt, 0.08, 6) < 0.05 || p.stuck > 1 || p.t <= 0) { p.sub = 'peck'; p.t = rnd(1.5, 5); p.stuck = 0; } }
        else { wPeck = p.sub === 'peck' ? 1 : 0; if (p.t <= 0) { p.sub = Math.random() < 0.75 ? 'walk' : 'look'; p.t = p.sub === 'walk' ? 5 : rnd(1, 2.5); pigGroundTarget(p, Math.atan2(p.z - F.z, p.x - F.x) + rnd(-0.7, 0.7)); } }
        p.y = Y;
      } else if (p.state === 'up') {       // circling the fountain
        if (p.delay > 0) p.delay -= dt;
        else {
          p.flyT += dt; p.ang += p.dir * 1.15 * dt;
          p.r += (p.rT - p.r) * Math.min(1, dt * 1.2); p.y += clamp(Y + p.hT - p.y, -2 * dt, 2.4 * dt);
          p.x = F.x + Math.cos(p.ang) * p.r; p.z = F.z + Math.sin(p.ang) * p.r;
          p.yaw += wrap(Math.atan2(-Math.sin(p.ang) * p.dir, Math.cos(p.ang) * p.dir) - p.yaw) * Math.min(1, dt * 6);
          if (p.flyT > 3.6 + p.k * 0.25) {
            // land on the far side of the fountain from the player if that is far enough away; otherwise on the fountain itself
            const a = pF > 0.5 ? Math.atan2(-pfz, -pfx) + (p.k - 2.5) * 0.42 : p.ang, lx = F.x + Math.cos(a) * 2.8, lz = F.z + Math.sin(a) * 2.8;
            const ddx = head.x - lx, ddz = head.z - lz;
            if (!E.sleepy && (ddx * ddx + ddz * ddz > 4.6 * 4.6 || !low)) { pigGroundTarget(p, a); p.dest = 'ground'; p.state = 'goto'; }
            else if (p.flyT > 6.2 + p.k * 0.3 || E.sleepy) pigPerch(p);
          }
        }
      } else if (p.state === 'goto') {     // gliding down to a landing spot
        const dx = p.tx - p.x, dy = p.ty - p.y, dz = p.tz - p.z, dl = Math.sqrt(dx * dx + dy * dy + dz * dz), st = Math.min(dl, (dl < 0.8 ? 1.6 : 3.4) * dt);
        if (dl < 0.06) { p.x = p.tx; p.y = p.ty; p.z = p.tz; p.state = p.dest; p.sub = 'look'; p.t = rnd(0.8, 2); p.clearT = 0; if (p.dest === 'perch') p.yaw = Math.atan2(p.x - F.x, p.z - F.z); }
        else { p.x += dx / dl * st; p.y += dy / dl * st; p.z += dz / dl * st; if (dx * dx + dz * dz > 0.01) p.yaw += wrap(Math.atan2(dx, dz) - p.yaw) * Math.min(1, dt * 7); }
      } else {                             // perched on the fountain's middle bowl
        wTuck = E.sleepy ? 1 : 0;
        if (!E.sleepy) {
          const a = Math.atan2(-pfz, -pfx) + (p.k - 2.5) * 0.42, lx = F.x + Math.cos(a) * 2.8, lz = F.z + Math.sin(a) * 2.8, ddx = head.x - lx, ddz = head.z - lz;
          if (ddx * ddx + ddz * ddz > 5 * 5 || !low) p.clearT += dt; else p.clearT = 0;
          if (p.clearT > 2 + p.k * 0.45) { pigGroundTarget(p, a); p.dest = 'ground'; p.state = 'goto'; }
        }
      }
      const flying = p.state === 'up' ? (p.delay > 0 ? 0 : 1) : p.state === 'goto' ? 1 : 0;
      p.fly += (flying - p.fly) * Math.min(1, dt * 9); p.peck += (wPeck - p.peck) * Math.min(1, dt * 6); p.tuck += (wTuck - p.tuck) * Math.min(1, dt * 2);
      p.walk += ((p.moving ? 1 : 0) - p.walk) * Math.min(1, dt * 10);
      if (p.moving) p.phase += dt * 22;
      const pk = p.peck * Math.max(0, Math.sin(t * 7.3 + k * 1.9)), s = SLOT.pigeon + k, bank = p.state === 'up' ? -p.dir * 0.42 * p.fly : 0;
      u.A[s].set(p.x, p.y, p.z, p.yaw);
      u.B[s].set(Math.sin(p.phase) * 0.7 * p.walk, -0.65 * pk + p.fly * 0.1, -0.4 * pk + Math.sin(p.phase * 2) * 0.3 * p.walk - p.tuck * 0.55, Math.sin(t * 1.1 + k * 2.3) * 0.6 * (1 - p.peck) * (1 - p.fly) * (1 - p.tuck));
      u.C[s].set(0, -0.1 * pk + p.fly * 0.1, p.fly * Math.sin(t * 26 + k * 1.3) * 0.95 - (1 - p.fly) * 0.1, 0);
      u.D[s].set(0, -1.1 * p.fly, 0, bank);
      u.E[s].set(0, 1 + 0.1 * p.tuck, 0, (1 - p.fly) * 1.42);
    }
    if (startle) scare(head);
  }

  // ------------------------------------------------------------------ jump to the right places after a time jump / at start
  function snap(sleepy) {
    if (!cat.frozen) {
      if (sleepy) catPlace(NIGHT_SPOT, true); else if (cat.state === 'nap' && cat.spot === NIGHT_SPOT) { catPlace(catNext(false), false); }
      cat.sit = cat.wSit = cat.state === 'sit' ? 1 : 0; cat.lie = cat.wLie = cat.state === 'nap' ? 1 : 0;
    }
    if (!dog.frozen) {
      if (sleepy) { dog.x = nodes[HOME].x; dog.z = nodes[HOME].z; dog.y = Y; dog.node = HOME; dog.state = 'sleep'; dog.lie = 1; dog.sit = 0; dog.yaw = (condoA ? condoA.yaw : 0) + 0.6; }
      else if (dog.state === 'sleep') { dog.state = 'idle'; dog.t = 1; dog.lie = 0; }
    }
    for (const h of hens) { if (sleepy) { h.state = 'in'; h.scale = 0; h.hidden = true; h.t = 1 + h.k; } else if (h.state === 'in') { h.state = 'peck'; h.hidden = false; h.scale = 1; h.t = rnd(1, 4); const a = h.k * 1.7, r = 0.4 + 0.3 * h.k; h.x = HP.x + Math.cos(a) * r; h.z = HP.z + Math.sin(a) * r; } }
    for (const p of pigs) {
      if (sleepy) { pigPerch(p); p.x = p.tx; p.y = p.ty; p.z = p.tz; p.state = 'perch'; p.yaw = Math.atan2(p.x - F.x, p.z - F.z); p.fly = 0; p.tuck = 1; }
      else if (p.state === 'perch') { pigGroundTarget(p, 0.6 + p.k * (TAU / NPIG)); p.x = p.tx; p.y = Y; p.z = p.tz; p.state = 'ground'; p.sub = 'peck'; p.t = rnd(1, 4); p.tuck = 0; }
    }
  }
  catPlace(Math.min(3, spots.length - 1), false);

  function update(dt, t, head, E) {
    catUpdate(dt, t, head, E); dogUpdate(dt, t, head, E); hensUpdate(dt, t, head, E); pigeonsUpdate(dt, t, head, E);
  }
  // debug / desktop helpers
  function place(which, x, z, pose, yaw) {
    const a = which === 'cat' ? cat : dog;
    a.x = x; a.z = z; if (which === 'cat') { cat.h = 0; cat.hop = -1; } else dog.y = gy(x, z);
    if (Number.isFinite(yaw)) a.yaw = yaw;
    a.frozen = pose || (which === 'cat' ? 'sit' : 'stand');
    return true;
  }
  function pet(which, hand = 'right') { if (which === 'dog') petDog(hand); else petCat(hand); return true; }
  function nearest(head, maxD) {   // which of cat / dog is within reach (desktop "P")
    const dc = Math.hypot(head.x - cat.x, head.z - cat.z), dd = Math.hypot(head.x - dog.x, head.z - dog.z);
    if (Math.min(dc, dd) > maxD) return null;
    return dc < dd ? 'cat' : 'dog';
  }
  const r2 = (n) => +n.toFixed(2);
  const state = () => ({
    cat: { state: cat.state, spot: spots[cat.spot]?.name, pos: [r2(cat.x), r2(cat.h), r2(cat.z)], pets: cat.pets, happy: r2(cat.happy), frozen: cat.frozen },
    dog: { state: dog.state, node: dog.node, pos: [r2(dog.x), r2(dog.z)], followT: r2(dog.followT), pets: dog.pets, frozen: dog.frozen },
    hens: hens.map((h) => ({ state: h.state, pos: [r2(h.x), r2(h.z)], hidden: h.hidden })),
    pigeons: pigs.map((p) => ({ state: p.state, pos: [r2(p.x), r2(p.y - Y), r2(p.z)] })),
    flights, catSpots: spots.map((s) => s.name), dogNodes: nodes.map((n) => [r2(n.x), r2(n.z)]), warnings: warn,
  });
  const catSpot = (i) => { if (!spots[i]) return false; cat.frozen = null; catPlace(i, false); cat.sit = cat.wSit = cat.state === 'sit' ? 1 : 0; cat.lie = cat.wLie = cat.state === 'nap' ? 1 : 0; cat.t = 60; return spots[i].name; };
  return { mesh, tris, update, snap, place, pet, nearest, scare, state, catSpot, cat, dog, hens, pigeons: pigs, sign: SIGN, coop: COOP, henPatch: HP };
}
