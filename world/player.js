// world/player.js — OWNER: core agent. Provides the `player` service (see CONTRACT.md).
//
// player = {
//   controllers: [left, right]            // STABLE objects, index 0 is always left, 1 always right
//     { handedness, connected, grip, ray, gamepad, buttons, velocity (world m/s, Vector3) }
//     buttons: { trigger, squeeze, stick, primary, secondary, a, b, x, y, stickX, stickY }
//       each button: { pressed, justPressed, justReleased, touched, value }
//       (a/x alias `primary`, b/y alias `secondary`; stickX/stickY are dead-zoned -1..1, forward = -1)
//   left, right                           // same objects by name
//   headPosition(target?) -> Vector3 (world), headForward(target?) -> flat unit Vector3
//   teleportTo(v3, {fade}) , haptic(hand, intensity, ms), isMoving(), uiHover (bool), menuOpen (bool)
// }
// Events emitted: triggerdown/triggerup/squeezedown/squeezeup {hand, controller},
//   buttondown/buttonup {hand, button, controller}, teleport {position}, snapturn {angle},
//   music-toggle {on}, set-time (number), menu {open}.
// `grip` / `ray` are Groups parented to the rig that mirror the XR controller poses every frame
// (before other modules' update callbacks run) — attach things to them freely.

export async function init(ctx) {
  const { THREE, scene, camera, rig, renderer, params } = ctx;

  const FAKE = params.has('fakexr');            // headless test hook: pretend XR is presenting
  const CAM_LOCKED = params.has('cam');         // screenshot camera: never move the rig on desktop
  const xrOn = () => renderer.xr.isPresenting || FAKE;

  const MOVE_SPEED = 2.5, SNAP_ANGLE = Math.PI / 6, SMOOTH_TURN = 1.6;
  const WADE_DEPTH = 0.45, EDGE_MARGIN = 1.5, DEAD = 0.15;
  const SPAWN = new THREE.Vector3(0, 0, 6);
  const UP = new THREE.Vector3(0, 1, 0);
  const COLORS = { left: 0xffb347, right: 0x6fe3ff };

  const settings = { turn: 'snap', vignette: true, music: true, time: 'sunset' };

  const hyp = (x, z) => Math.sqrt(x * x + z * z); // Math.hypot allocates in V8
  // scratch (no per-frame allocations)
  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), v4 = new THREE.Vector3();
  const q1 = new THREE.Quaternion();
  const m1 = new THREE.Matrix4();
  const headOut = new THREE.Vector3(), fwdOut = new THREE.Vector3();

  // ───────────────────────────── terrain helpers ─────────────────────────────
  const terrain = () => ctx.get('terrain');
  function groundAt(x, z) {
    const t = terrain();
    if (!t || !t.getHeight) return 0;
    let h = 0;
    try { h = t.getHeight(x, z); } catch { h = 0; }
    return Number.isFinite(h) ? h : 0;
  }
  function waterLevel() { const w = terrain()?.waterLevel; return Number.isFinite(w) ? w : -Infinity; }
  // where the feet go: terrain, but you can only wade knee-deep into water
  // (ctx.floorFallback: session only gave us a 'local' space whose origin is at head height → stand the rig up)
  function floorAt(x, z) { return Math.max(groundAt(x, z), waterLevel() - WADE_DEPTH) + (ctx.floorFallback && renderer.xr.isPresenting ? 1.6 : 0); }
  function isWater(x, z) { try { return !!terrain()?.isWater?.(x, z); } catch { return false; } }
  function boundsR(x, z) {   // the island is not round (east lobe): ask the terrain for the walkable radius in this direction
    const bd = terrain()?.bounds; let r = bd?.radius;
    if (bd?.radiusAt && Number.isFinite(x)) { try { r = bd.radiusAt(x, z); } catch { /* keep the round fallback */ } }
    return (Number.isFinite(r) && r > 4 ? r : 60) - EDGE_MARGIN;
  }

  // optional solid props published by the environment (standing stones): keep the head out of them
  const STONE_R = 0.85;
  function insideSolid(x, z, r) {
    const st = terrain()?.standingStones;
    if (!Array.isArray(st)) return null;
    for (let i = 0; i < st.length; i++) { const s = st[i]; if (s && hyp(x - s.x, z - s.z) < r) return s; }
    return null;
  }

  // ───────────────────────────── head / rig maths ─────────────────────────────
  // The rig only ever has a yaw rotation, so head world position is cheap to compute without matrices.
  function headPosition(target) {
    const out = target || headOut;
    const c = Math.cos(rig.rotation.y), s = Math.sin(rig.rotation.y);
    const ox = camera.position.x, oz = camera.position.z;
    return out.set(rig.position.x + ox * c + oz * s, rig.position.y + camera.position.y, rig.position.z - ox * s + oz * c);
  }
  function headDir3(out) { // full 3D look direction, world
    return out.set(0, 0, -1).applyQuaternion(camera.quaternion).applyAxisAngle(UP, rig.rotation.y);
  }
  function headForward(target) { // flattened, unit
    const out = target || fwdOut;
    headDir3(out); out.y = 0;
    if (out.lengthSq() < 1e-4) { // looking straight up/down: use the head's up vector instead
      out.set(0, 1, 0).applyQuaternion(camera.quaternion).applyAxisAngle(UP, rig.rotation.y); out.y = 0;
      if (headDir3(v4).y > 0) out.negate();
    }
    if (out.lengthSq() < 1e-6) out.set(0, 0, -1);
    return out.normalize();
  }
  let skipVelocity = false;
  function placeHead(x, z, snapY = true) { // move rig so the HEAD ends up above (x, z)
    const c = Math.cos(rig.rotation.y), s = Math.sin(rig.rotation.y);
    const ox = camera.position.x, oz = camera.position.z;
    rig.position.x = x - (ox * c + oz * s);
    rig.position.z = z - (-ox * s + oz * c);
    if (snapY) rig.position.y = floorAt(x, z);
  }
  function rotateAroundHead(angle) {
    const h = headPosition(v4); const hx = h.x, hz = h.z;
    rig.rotation.y += angle;
    placeHead(hx, hz, false);
  }

  // ───────────────────────────── controllers ─────────────────────────────
  const mkBtn = () => ({ pressed: false, justPressed: false, justReleased: false, touched: false, value: 0 });
  function mkButtons() {
    const primary = mkBtn(), secondary = mkBtn();
    return { trigger: mkBtn(), squeeze: mkBtn(), stick: mkBtn(), primary, secondary, a: primary, x: primary, b: secondary, y: secondary, stickX: 0, stickY: 0 };
  }
  function makeHand(handedness) {
    const ray = new THREE.Group(); ray.name = `ray-${handedness}`; ray.visible = false;
    const grip = new THREE.Group(); grip.name = `grip-${handedness}`; grip.visible = false;
    rig.add(ray, grip);
    return {
      handedness, hand: handedness, connected: false, ray, grip, gamepad: null, inputSource: null,
      buttons: mkButtons(), velocity: new THREE.Vector3(),
      slot: null, selecting: false, squeezing: false, prev: new THREE.Vector3(), hasPrev: false,
    };
  }
  const left = makeHand('left'), right = makeHand('right');
  const hands = [left, right];
  const byName = { left, right };

  function connect(slot, src) {
    if (!src) return;
    if (src.targetRayMode && src.targetRayMode !== 'tracked-pointer') return; // ignore gaze / screen taps
    let hand = byName[src.handedness];
    if (!hand) hand = !right.connected ? right : (!left.connected ? left : null);
    if (!hand) return;
    for (const h of hands) if (h.slot === slot) disconnectHand(h);
    hand.slot = slot; hand.inputSource = src; hand.gamepad = src.gamepad || null;
    hand.connected = true; hand.hasPrev = false; hand.selecting = false; hand.squeezing = false;
    ctx.log?.('controller connected', hand.handedness, src.profiles ? Array.from(src.profiles).join(',') : '');
    ctx.emit('controllerconnected', { hand: hand.handedness, controller: hand });
  }
  function disconnectHand(h) {
    h.slot = null; h.inputSource = null; h.gamepad = null; h.connected = false;
    h.ray.visible = false; h.grip.visible = false; h.selecting = false; h.squeezing = false;
  }
  const slots = [];
  for (let i = 0; i < 2; i++) {
    let xrRay, xrGrip;
    if (FAKE) { xrRay = new THREE.Group(); xrGrip = new THREE.Group(); } else {
      try { xrRay = renderer.xr.getController(i); xrGrip = renderer.xr.getControllerGrip(i); } catch (e) { console.warn('[player] no xr controller', i, e); continue; }
    }
    const slot = { xrRay, xrGrip }; slots.push(slot);
    xrRay.addEventListener('connected', (e) => { try { connect(slot, e.data); } catch (err) { console.error('[player] connect', err); } });
    xrRay.addEventListener('disconnected', () => { for (const h of hands) if (h.slot === slot) disconnectHand(h); });
    for (const type of ['selectstart', 'selectend', 'squeezestart', 'squeezeend']) {
      xrRay.addEventListener(type, (e) => {
        const h = hands.find((hh) => hh.slot === slot); if (!h) return;
        if (type === 'selectstart') h.selecting = true; else if (type === 'selectend') h.selecting = false;
        else if (type === 'squeezestart') h.squeezing = true; else h.squeezing = false;
        h.ray.dispatchEvent({ type, data: e.data }); // mirror three's controller events on our proxies
      });
    }
  }
  ctx.on('xrend', () => { for (const h of hands) { h.selecting = false; h.squeezing = false; h.hasPrev = false; } });

  // Headless test hook (?fakexr): window.__fakeXR.connect('left'), .pads.left.axes[2] = 1, .pose('right',[x,y,z],[qx,qy,qz,qw])
  if (FAKE) {
    const mkPad = () => ({ axes: [0, 0, 0, 0], buttons: Array.from({ length: 6 }, () => ({ pressed: false, touched: false, value: 0 })), hapticActuators: [{ pulse: () => Promise.resolve(true) }] });
    const pads = { left: mkPad(), right: mkPad() };
    window.__fakeXR = {
      pads,
      connect(name) { const i = name === 'left' ? 0 : 1; slots[i].xrRay.dispatchEvent({ type: 'connected', data: { handedness: name, targetRayMode: 'tracked-pointer', gamepad: pads[name], profiles: ['fake'] } }); },
      pose(name, p, q) { const s = slots[name === 'left' ? 0 : 1]; for (const o of [s.xrRay, s.xrGrip]) { o.position.fromArray(p); if (q) o.quaternion.fromArray(q); } },
      press(name, idx, on = true) { const b = pads[name].buttons[idx]; b.pressed = on; b.value = on ? 1 : 0; },
    };
    slots[0].xrRay.position.set(-0.2, 1.2, -0.3); slots[0].xrGrip.position.set(-0.2, 1.2, -0.3);
    slots[1].xrRay.position.set(0.2, 1.2, -0.3); slots[1].xrGrip.position.set(0.2, 1.2, -0.3);
  }

  function syncHands(xr) {
    for (const h of hands) {
      const s = h.slot;
      if (!s || !xr) { h.ray.visible = false; h.grip.visible = false; continue; }
      const rayOk = FAKE || s.xrRay.visible, gripOk = FAKE || s.xrGrip.visible;
      const rs = rayOk ? s.xrRay : (gripOk ? s.xrGrip : null);
      const gs = gripOk ? s.xrGrip : (rayOk ? s.xrRay : null);
      if (rs) { h.ray.position.copy(rs.position); h.ray.quaternion.copy(rs.quaternion); }
      if (gs) { h.grip.position.copy(gs.position); h.grip.quaternion.copy(gs.quaternion); }
      h.ray.visible = !!rs; h.grip.visible = !!gs;
      h.gamepad = h.inputSource?.gamepad || null;
    }
  }

  function setBtn(b, pressed, value, touched) {
    b.justPressed = pressed && !b.pressed; b.justReleased = !pressed && b.pressed;
    b.pressed = pressed; b.value = value; b.touched = touched;
  }
  function readAnalog(b, gb, fallback) { // hysteresis so a half-pulled trigger doesn't chatter
    if (!gb) { setBtn(b, !!fallback, fallback ? 1 : 0, !!fallback); return; }
    const val = typeof gb.value === 'number' ? gb.value : (gb.pressed ? 1 : 0);
    const pressed = gb.pressed || val > (b.pressed ? 0.3 : 0.6) || !!fallback;
    setBtn(b, pressed, Math.max(val, pressed ? 0.01 : 0), !!gb.touched || pressed);
  }
  function readDigital(b, gb) { setBtn(b, !!gb?.pressed, gb ? (gb.value || (gb.pressed ? 1 : 0)) : 0, !!gb?.touched); }
  const dz = (v) => { const a = Math.abs(v); return a < DEAD ? 0 : Math.sign(v) * Math.min(1, (a - DEAD) / (1 - DEAD)); };
  function readInput(xr) {
    for (const h of hands) {
      const B = h.buttons, gp = xr && h.connected ? h.gamepad : null, gb = gp?.buttons;
      readAnalog(B.trigger, gb?.[0], xr && h.selecting && !gb);
      readAnalog(B.squeeze, gb?.[1], xr && h.squeezing && !gb);
      readDigital(B.stick, gb?.[3]);
      readDigital(B.primary, gb?.[4]);
      readDigital(B.secondary, gb?.[5]);
      let x = 0, y = 0;
      const ax = gp?.axes;
      if (ax && ax.length >= 2) {
        x = ax[0] || 0; y = ax[1] || 0;
        if (ax.length >= 4) { // xr-standard: thumbstick on 2/3, touchpad on 0/1 — take whichever is being used
          const sx = ax[2] || 0, sy = ax[3] || 0;
          if (Math.abs(sx) + Math.abs(sy) >= 0.05 || Math.abs(x) + Math.abs(y) < 0.2) { x = sx; y = sy; }
        }
      }
      B.stickX = dz(x); B.stickY = dz(y);
    }
  }
  const EVT = ['trigger', 'squeeze'];
  function emitButtonEvents() {
    for (const h of hands) {
      const B = h.buttons;
      for (let i = 0; i < EVT.length; i++) {
        const b = B[EVT[i]];
        if (b.justPressed) ctx.emit(EVT[i] + 'down', { hand: h.handedness, controller: h, ui: h === right && player.uiHover });
        if (b.justReleased) ctx.emit(EVT[i] + 'up', { hand: h.handedness, controller: h });
      }
      if (B.primary.justPressed) ctx.emit('buttondown', { hand: h.handedness, button: 'primary', controller: h });
      if (B.secondary.justPressed) ctx.emit('buttondown', { hand: h.handedness, button: 'secondary', controller: h });
      if (B.primary.justReleased) ctx.emit('buttonup', { hand: h.handedness, button: 'primary', controller: h });
      if (B.secondary.justReleased) ctx.emit('buttonup', { hand: h.handedness, button: 'secondary', controller: h });
    }
  }
  function updateVelocities(dt) {
    for (const h of hands) {
      if (!h.grip.visible) { h.hasPrev = false; h.velocity.set(0, 0, 0); continue; }
      h.grip.getWorldPosition(v1);
      if (h.hasPrev && !skipVelocity && dt > 1e-4) {
        v2.copy(v1).sub(h.prev).divideScalar(dt);
        h.velocity.lerp(v2, Math.min(1, dt * 30)); // light smoothing: ~3 frames at 90 Hz
      }
      h.prev.copy(v1); h.hasPrev = true;
    }
    skipVelocity = false;
  }

  function haptic(hand, intensity = 0.5, ms = 30) {
    const list = hand === 'both' || hand == null ? hands : [typeof hand === 'string' ? byName[hand] : hand];
    for (const h of list) {
      const gp = h?.gamepad; if (!gp) continue;
      const i = Math.max(0, Math.min(1, intensity));
      try {
        const act = gp.hapticActuators && gp.hapticActuators[0];
        if (act && act.pulse) { const p = act.pulse(i, ms); p && p.catch && p.catch(() => {}); }
        else if (gp.vibrationActuator && gp.vibrationActuator.playEffect) {
          const p = gp.vibrationActuator.playEffect('dual-rumble', { duration: ms, strongMagnitude: i, weakMagnitude: i });
          p && p.catch && p.catch(() => {});
        }
      } catch { /* haptics are best-effort */ }
    }
  }
  const sfx = (name, opts) => { try { ctx.get('audio')?.play?.(name, opts); } catch { /* audio optional */ } };

  // ───────────────────────────── wand models ─────────────────────────────
  // Merge parts into one vertex-coloured, flat-shaded, unlit geometry (lighting baked) → 1 draw call.
  function bake(parts, lit = true) {
    const pos = [], col = [];
    const L = new THREE.Vector3(0.35, 0.8, 0.45).normalize(), n = new THREE.Vector3(), c = new THREE.Color();
    for (const p of parts) {
      const g = p.geo.index ? p.geo.toNonIndexed() : p.geo;
      if (p.m) g.applyMatrix4(p.m);
      g.computeVertexNormals();
      const P = g.attributes.position, N = g.attributes.normal;
      c.set(p.color);
      for (let i = 0; i < P.count; i++) {
        pos.push(P.getX(i), P.getY(i), P.getZ(i));
        const k = (lit ? 0.55 + 0.45 * Math.max(0, n.fromBufferAttribute(N, i).dot(L)) : 1) * (p.gain ?? 1);
        col.push(c.r * k, c.g * k, c.b * k);
      }
      if (g !== p.geo) g.dispose();
      p.geo.dispose();
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    out.computeBoundingSphere();
    return out;
  }
  const T = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) =>
    new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
  const HALF = Math.PI / 2;

  function makeGlowTexture() {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const g = cv.getContext('2d');
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.25, 'rgba(255,255,255,0.55)');
    grd.addColorStop(0.6, 'rgba(255,255,255,0.12)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; return tex;
  }
  const glowTex = makeGlowTexture();

  // The wand lives in target-ray space (it points exactly where the teleport arc / menu laser goes): -Z forward.
  const wandBodyMat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
  function buildWand(hand) {
    const color = COLORS[hand.handedness];
    const body = new THREE.Mesh(bake([
      { geo: new THREE.CylinderGeometry(0.0105, 0.0135, 0.125, 7), color: 0x4a3a6e, m: T(0, 0, 0.062, HALF, 0, 0) },      // handle
      { geo: new THREE.SphereGeometry(0.0175, 7, 5), color: 0xf2b65a, m: T(0, 0, 0.128) },                                  // pommel
      { geo: new THREE.TorusGeometry(0.0185, 0.0048, 5, 10), color: 0xf2b65a, m: T(0, 0, 0.0) },                             // guard ring
      { geo: new THREE.TorusGeometry(0.0125, 0.003, 4, 8), color: 0xf2b65a, m: T(0, 0, 0.085) },                             // grip band
      { geo: new THREE.ConeGeometry(0.0045, 0.05, 4), color: 0xe0cfa0, m: T(0, 0.017, -0.022, -HALF + 0.28, 0, 0) },         // 3 prongs cradling the crystal
      { geo: new THREE.ConeGeometry(0.0045, 0.05, 4), color: 0xe0cfa0, m: T(0.0147, -0.0085, -0.022, -HALF - 0.14, 0.24, 0) },
      { geo: new THREE.ConeGeometry(0.0045, 0.05, 4), color: 0xe0cfa0, m: T(-0.0147, -0.0085, -0.022, -HALF - 0.14, -0.24, 0) },
    ]), wandBodyMat);
    const crystalMat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, toneMapped: false });
    const crystal = new THREE.Mesh(bake([{ geo: new THREE.OctahedronGeometry(0.02), color, m: T(0, 0, 0, 0, 0, 0, 1, 1, 1.9) }]), crystalMat);
    crystal.position.z = -0.05;
    const glowMat = new THREE.SpriteMaterial({ map: glowTex, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false, toneMapped: false, opacity: 0.7 });
    const glow = new THREE.Sprite(glowMat); glow.position.z = -0.05; glow.scale.setScalar(0.13);
    const g = new THREE.Group(); g.name = `wand-${hand.handedness}`; g.add(body, crystal, glow);
    hand.ray.add(g);
    hand.wand = { group: g, crystal, crystalMat, glow, glowMat, pulse: 0 };
  }
  hands.forEach(buildWand);
  function updateWands(dt, t) {
    for (const h of hands) {
      if (!h.ray.visible) continue;
      const w = h.wand, B = h.buttons;
      const act = Math.max(B.trigger.value, B.squeeze.value * 0.6);
      w.pulse = Math.max(0, w.pulse - dt * 4);
      const breath = 0.5 + 0.5 * Math.sin(t * 2.2 + (h === left ? 0 : 1.7));
      const k = 1 + act * 0.45 + w.pulse * 0.5;
      w.crystal.scale.setScalar(k);
      w.crystal.rotation.z += dt * (0.6 + act * 6);
      w.crystalMat.color.setScalar(1 + act * 0.9 + w.pulse * 0.8 + breath * 0.15);
      w.glow.scale.setScalar(0.11 + breath * 0.02 + act * 0.09 + w.pulse * 0.08);
      w.glowMat.opacity = 0.55 + act * 0.4 + w.pulse * 0.3;
    }
  }

  // ───────────────────────────── comfort vignette + teleport blink ─────────────────────────────
  // Geometry is drawn "at infinity" per eye (rotation-only modelview) so it has zero stereo disparity.
  function band(a0, a1, rings, segs) {
    const pos = [], idx = [];
    for (let r = 0; r <= rings; r++) {
      const a = a0 + (a1 - a0) * (r / rings), sa = Math.sin(a), ca = Math.cos(a);
      for (let s = 0; s <= segs; s++) { const p = (s / segs) * Math.PI * 2; pos.push(sa * Math.cos(p), sa * Math.sin(p), -ca); }
    }
    for (let r = 0; r < rings; r++) for (let s = 0; s < segs; s++) {
      const a = r * (segs + 1) + s, b = a + segs + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    return g;
  }
  const vigUniforms = { uAmount: { value: 0 }, uFade: { value: 0 } };
  const vigMat = new THREE.ShaderMaterial({
    uniforms: vigUniforms, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, fog: false, toneMapped: false,
    vertexShader: `varying float vAng;
      void main() {
        vAng = acos(clamp(-normalize(position).z, -1.0, 1.0));
        gl_Position = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0);
      }`,
    fragmentShader: `uniform float uAmount; uniform float uFade; varying float vAng;
      void main() {
        float inner = mix(1.05, 0.50, uAmount);
        float a = smoothstep(inner, inner + 0.32, vAng) * min(1.0, uAmount * 2.5);
        gl_FragColor = vec4(0.01, 0.012, 0.03, max(a, uFade));
      }`,
  });
  const vigRing = new THREE.Mesh(band(0.42, 2.4, 7, 28), vigMat);
  const vigCap = new THREE.Mesh(band(0.0, 0.44, 2, 28), vigMat);
  for (const m of [vigRing, vigCap]) { m.frustumCulled = false; m.renderOrder = 10000; m.visible = false; camera.add(m); }
  let vigTarget = 0, blinkT = -1, blinkAction = null;
  const BLINK_IN = 0.08, BLINK_OUT = 0.18;
  function blink(action) { if (blinkT >= 0 && blinkAction) blinkAction(); blinkT = 0; blinkAction = action; }
  function updateVignette(dt, xr) {
    const u = vigUniforms;
    const target = xr && settings.vignette ? vigTarget : 0;
    u.uAmount.value += (target - u.uAmount.value) * (1 - Math.exp(-dt * (target > u.uAmount.value ? 9 : 5)));
    if (u.uAmount.value < 0.004) u.uAmount.value = 0;
    if (blinkT >= 0) {
      blinkT += dt;
      if (blinkAction && blinkT >= BLINK_IN) { const a = blinkAction; blinkAction = null; a(); }
      u.uFade.value = blinkT < BLINK_IN ? blinkT / BLINK_IN : Math.max(0, 1 - (blinkT - BLINK_IN) / BLINK_OUT);
      if (blinkT > BLINK_IN + BLINK_OUT) { blinkT = -1; u.uFade.value = 0; }
    }
    vigRing.visible = u.uAmount.value > 0 || u.uFade.value > 0;
    vigCap.visible = u.uFade.value > 0;
  }

  // ───────────────────────────── teleport ─────────────────────────────
  function teleportTo(v, opts = {}) {
    const go = () => {
      let x = v.x, z = v.z; const R = boundsR(x, z), d = hyp(x, z);
      if (d > R) { x *= R / d; z *= R / d; }
      placeHead(x, z, true);
      if (opts.keepY && Number.isFinite(v.y)) rig.position.y = v.y;
      skipVelocity = true; for (const h of hands) h.hasPrev = false;
      rig.updateMatrixWorld(true);
      ctx.emit('teleport', { position: rig.position });
    };
    if (opts.fade && xrOn()) blink(go); else go();
  }

  const ARC_N = 30, ARC_STEPS = 58, ARC_DT = 0.035, ARC_SPEED = 9.5, GRAV = 9.8;
  const arcPts = new Float32Array((ARC_STEPS + 1) * 3);
  let arcCount = 0;
  const arcMat = new THREE.MeshBasicMaterial({ color: 0x6fe3ff, fog: false, toneMapped: false, transparent: true, opacity: 0.95, depthWrite: false });
  const arcDots = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), arcMat, ARC_N);
  arcDots.frustumCulled = false; arcDots.visible = false; arcDots.name = 'teleport-arc'; arcDots.renderOrder = 50;
  scene.add(arcDots);
  const landGeo = bake([
    { geo: new THREE.RingGeometry(0.30, 0.37, 36), color: 0xffffff, m: T(0, 0, 0, -HALF, 0, 0) },
    { geo: new THREE.RingGeometry(0.05, 0.30, 36), color: 0xffffff, gain: 0.16, m: T(0, 0, 0, -HALF, 0, 0) },
    { geo: new THREE.ConeGeometry(0.05, 0.14, 3), color: 0xffffff, gain: 0.9, m: T(0, 0.005, -0.47, -HALF, 0, 0, 1, 1, 0.2) }, // facing chevron
  ], false);
  const landMat = new THREE.MeshBasicMaterial({ vertexColors: true, color: 0x6fe3ff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide, forceSinglePass: true });
  const landing = new THREE.Mesh(landGeo, landMat);
  landing.visible = false; landing.name = 'teleport-target'; landing.renderOrder = 51; scene.add(landing);

  const tp = { aiming: false, valid: false, wasValid: false, hand: right, target: new THREE.Vector3(), normal: new THREE.Vector3(0, 1, 0), show: 0 };
  const COL_OK = new THREE.Color(0x6fe3ff), COL_BAD = new THREE.Color(0xff5a6e);

  function validLanding(x, z) {
    tp.normal.set(0, 1, 0);
    if (hyp(x, z) > boundsR(x, z)) return false;
    if (isWater(x, z) || insideSolid(x, z, 0.7)) return false;
    if (ctx.get('colliders')?.hits?.(x, z, 0.3)) return false;   // inside a village wall / prop
    const h = groundAt(x, z);
    if (h < waterLevel() - 0.05) return false;
    const e = 0.35; // reject cliffs / very steep ground
    const hx = groundAt(x + e, z) - groundAt(x - e, z), hz = groundAt(x, z + e) - groundAt(x, z - e);
    tp.normal.set(-hx, 2 * e, -hz).normalize();
    return tp.normal.y > 0.62;
  }
  function computeArc(hand) {
    hand.ray.getWorldPosition(v1);
    hand.ray.getWorldQuaternion(q1);
    v2.set(0, 0, -1).applyQuaternion(q1);
    // never let the arc be thrown straight up or backwards over the head
    if (v2.y > 0.85) { v2.y = 0.85; v2.normalize(); }
    v2.multiplyScalar(ARC_SPEED);
    let hit = false; arcCount = 0;
    let px = v1.x, py = v1.y, pz = v1.z;
    arcPts[0] = px; arcPts[1] = py; arcPts[2] = pz; arcCount = 1;
    const wl = waterLevel();
    for (let i = 0; i < ARC_STEPS; i++) {
      const nx = px + v2.x * ARC_DT, nz = pz + v2.z * ARC_DT;
      v2.y -= GRAV * ARC_DT;
      const ny = py + v2.y * ARC_DT;
      const surf = Math.max(groundAt(nx, nz), wl);
      if (ny <= surf) {
        const prevSurf = Math.max(groundAt(px, pz), wl);
        const a = py - prevSurf, b = surf - ny;
        const f = a + b > 1e-5 ? Math.min(1, Math.max(0, a / (a + b))) : 1;
        px += (nx - px) * f; pz += (nz - pz) * f; py = Math.max(groundAt(px, pz), wl);
        hit = true;
      } else { px = nx; py = ny; pz = nz; }
      arcPts[arcCount * 3] = px; arcPts[arcCount * 3 + 1] = py; arcPts[arcCount * 3 + 2] = pz; arcCount++;
      if (hit) break;
    }
    tp.valid = hit && validLanding(px, pz);
    if (hit) tp.target.set(px, py, pz);
    return hit;
  }
  function updateTeleportArc(dt, t) {
    tp.show += ((tp.aiming ? 1 : 0) - tp.show) * (1 - Math.exp(-dt * 18));
    if (!tp.aiming) { if (tp.show < 0.02) { arcDots.visible = false; landing.visible = false; } tp.wasValid = false; if (!arcDots.visible) return; }
    let hit = arcCount > 1;
    if (tp.aiming) hit = computeArc(tp.hand);
    if (tp.valid && !tp.wasValid) haptic(tp.hand, 0.25, 12);
    tp.wasValid = tp.valid;
    const col = tp.valid ? COL_OK : COL_BAD;
    arcMat.color.lerp(col, Math.min(1, dt * 20)); arcMat.opacity = 0.95 * tp.show;
    landMat.color.copy(arcMat.color);
    // flowing dots along the polyline
    const segs = arcCount - 1, flow = (t * 1.6) % 1;
    for (let i = 0; i < ARC_N; i++) {
      const u = ((i + flow) / ARC_N) * segs;
      const k = Math.min(segs - 1, Math.floor(u)), f = u - k, o = k * 3;
      v1.set(arcPts[o] + (arcPts[o + 3] - arcPts[o]) * f, arcPts[o + 1] + (arcPts[o + 4] - arcPts[o + 1]) * f, arcPts[o + 2] + (arcPts[o + 5] - arcPts[o + 2]) * f);
      const un = (i + flow) / ARC_N;
      const s = (0.008 + 0.012 * Math.sin(Math.min(1, un * 1.15) * Math.PI)) * tp.show * (tp.valid ? 1 : 0.75);
      m1.makeScale(s, s, s).setPosition(v1);
      arcDots.setMatrixAt(i, m1);
    }
    arcDots.instanceMatrix.needsUpdate = true;
    arcDots.visible = segs > 0;
    landing.visible = hit && tp.show > 0.05;
    if (landing.visible) {
      landing.position.copy(tp.target).addScaledVector(tp.normal, 0.04);
      // align to slope, chevron pointing away from the player
      headPosition(v2); v3.copy(tp.target).sub(v2); v3.y = 0;
      const yaw = Math.atan2(-v3.x, -v3.z);
      landing.quaternion.setFromUnitVectors(UP, tp.normal);
      q1.setFromAxisAngle(UP, yaw); landing.quaternion.multiply(q1);
      const pulse = 1 + 0.06 * Math.sin(t * 7);
      landing.scale.setScalar(pulse * (0.6 + 0.4 * tp.show) * (tp.valid ? 1 : 0.45));
    }
  }

  // ───────────────────────────── locomotion ─────────────────────────────
  let moving = false, stepDist = 0, snapArmed = true, aimHold = 0;
  let mvX = 0, mvZ = 0, mvCur = 0;
  function ok(x, z) { // block walls and real cliff edges, but let small banks / steps through
    const l = hyp(x - mvX, z - mvZ); if (l < 1e-5) return false;
    const ux = (x - mvX) / l, uz = (z - mvZ) / l;
    if (floorAt(mvX + ux * 0.3, mvZ + uz * 0.3) - mvCur > 0.8) return false;   // wall ahead
    if (floorAt(mvX + ux * 0.6, mvZ + uz * 0.6) - mvCur < -1.8) return false;  // cliff ahead
    return groundAt(x, z) > waterLevel() - 6 || !Number.isFinite(waterLevel());
  }
  const colP = { x: 0, y: 0, z: 0 };
  function tryMove(dx, dz) {
    const h = headPosition(v4); const hx = h.x, hz = h.z;
    let nx = hx + dx, nz = hz + dz;
    const R = boundsR(nx, nz), d = hyp(nx, nz);
    if (d > R) { nx *= R / d; nz *= R / d; }
    const solid = insideSolid(nx, nz, STONE_R);
    if (solid) { // slide around it
      const sx = nx - solid.x, sz = nz - solid.z, sd = hyp(sx, sz) || 1e-3;
      nx = solid.x + (sx / sd) * STONE_R; nz = solid.z + (sz / sd) * STONE_R;
    }
    const col = ctx.get('colliders');   // village walls / props (optional service)
    if (col?.resolve) { colP.x = nx; colP.z = nz; col.resolve(colP, 0.3); nx = colP.x; nz = colP.z; }
    const len = hyp(nx - hx, nz - hz);
    if (len < 1e-5) return 0;
    const cur = floorAt(hx, hz);
    mvX = hx; mvZ = hz; mvCur = cur;
    if (!ok(nx, nz)) { // slide along whichever axis is free
      if (ok(nx, hz)) nz = hz; else if (ok(hx, nz)) nx = hx; else return 0;
    }
    rig.position.x += nx - hx; rig.position.z += nz - hz;
    return hyp(nx - hx, nz - hz);
  }
  function locomotionXR(dt) {
    const L = left.buttons, Rb = right.buttons;
    // smooth move — left stick, head-relative
    moving = false;
    const mx = L.stickX, my = L.stickY, len = hyp(mx, my), mag = Math.min(1, len);
    if (mag > 0) {
      const f = headForward(v1); // forward
      v2.set(-f.z, 0, f.x);      // right
      const sp = MOVE_SPEED * dt * mag / len; // analog speed, never faster on diagonals
      const dx = (f.x * -my + v2.x * mx) * sp, dzz = (f.z * -my + v2.z * mx) * sp;
      const moved = tryMove(dx, dzz);
      if (moved > 0) {
        moving = true; stepDist += moved;
        if (stepDist > 0.8) { stepDist = 0; headPosition(v3); v3.y = rig.position.y; sfx('step', { position: v3.clone(), volume: 0.3, pitch: 0.9 + Math.random() * 0.2 }); }
      }
    }
    // right stick: forward = teleport aim, sideways = turn
    const rx = Rb.stickX, ry = Rb.stickY;
    const wantAim = !ui.hover && (tp.aiming ? hyp(rx, ry) > 0.3 : (ry < -0.6 && Math.abs(ry) > Math.abs(rx) * 1.2));
    if (wantAim && right.connected) {
      if (!tp.aiming) { tp.aiming = true; tp.hand = right; aimHold = 0; haptic(right, 0.15, 10); }
      aimHold += dt;
    } else if (tp.aiming) {
      tp.aiming = false;
      if (tp.valid && aimHold > 0.08) {
        const dest = tp.target.clone();
        haptic(right, 0.6, 35); sfx('whoosh', { position: dest, volume: 0.5 });
        right.wand.pulse = 1;
        teleportTo(dest, { fade: true });
      } else if (aimHold > 0.08) { haptic(right, 0.2, 60); }
      snapArmed = false; // don't snap-turn from the stick flicking back
    }
    let turning = false;
    if (!tp.aiming) {
      if (settings.turn === 'smooth') {
        if (Math.abs(rx) > 0.2 && Math.abs(rx) > Math.abs(ry)) { rotateAroundHead(-rx * SMOOTH_TURN * dt); turning = true; skipVelocity = true; }
      } else if (snapArmed && Math.abs(rx) > 0.65 && Math.abs(rx) > Math.abs(ry)) {
        const ang = -Math.sign(rx) * SNAP_ANGLE;
        rotateAroundHead(ang); snapArmed = false; skipVelocity = true;
        for (const h of hands) h.hasPrev = false;
        haptic(right, 0.2, 10); ctx.emit('snapturn', { angle: ang });
      } else if (hyp(rx, ry) < 0.3) snapArmed = true;
    }
    vigTarget = moving ? 0.6 : (turning ? 0.85 : 0);
  }

  // Desktop fallback: WASD/arrows + mouse-drag look, Q/E snap turn, Shift run, M menu, click menu buttons.
  const keys = new Set();
  const mouse = { down: false, x: 0, y: 0, moved: 0, ndcX: 0, ndcY: 0, clicked: false };
  let pitch = 0;
  if (!CAM_LOCKED || params.has('menu')) {
    addEventListener('keydown', (e) => {
      if (e.repeat || e.metaKey || e.ctrlKey) return;
      keys.add(e.code);
      if (xrOn()) return;
      if (e.code === 'KeyQ') rotateAroundHead(SNAP_ANGLE);
      if (e.code === 'KeyE') rotateAroundHead(-SNAP_ANGLE);
      if (e.code === 'KeyM') setMenuPinned(!ui.pinned);
      if (e.code === 'KeyR') teleportTo(SPAWN);
    });
    addEventListener('keyup', (e) => keys.delete(e.code));
    addEventListener('blur', () => keys.clear());
    const el = renderer.domElement;
    const ndc = (e) => { mouse.ndcX = (e.clientX / innerWidth) * 2 - 1; mouse.ndcY = -(e.clientY / innerHeight) * 2 + 1; };
    el.addEventListener('pointerdown', (e) => { mouse.down = true; mouse.x = e.clientX; mouse.y = e.clientY; mouse.moved = 0; ndc(e); });
    addEventListener('pointerup', (e) => { if (mouse.down && mouse.moved < 5) { ndc(e); mouse.clicked = true; } mouse.down = false; });
    addEventListener('pointermove', (e) => {
      ndc(e);
      if (!mouse.down || xrOn() || CAM_LOCKED) return;
      const dx = e.clientX - mouse.x, dy = e.clientY - mouse.y; mouse.x = e.clientX; mouse.y = e.clientY;
      mouse.moved += Math.abs(dx) + Math.abs(dy);
      rotateAroundHead(-dx * 0.0035);
      pitch = Math.max(-1.45, Math.min(1.45, pitch - dy * 0.0035));
      camera.rotation.set(pitch, 0, 0, 'YXZ');
    });
  }
  function locomotionDesktop(dt) {
    let fx = 0, fz = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp')) fz += 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) fz -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) fx += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) fx -= 1;
    moving = false;
    if (!fx && !fz) return;
    const l = hyp(fx, fz), sp = MOVE_SPEED * (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 3 : 1.4) * dt / l;
    const f = headForward(v1);
    moving = tryMove((f.x * fz - f.z * fx) * sp, (f.z * fz + f.x * fx) * sp) > 0;
  }
  function followTerrain(dt) {
    const h = headPosition(v4);
    const target = floorAt(h.x, h.z);
    const d = target - rig.position.y;
    if (Math.abs(d) > 3) rig.position.y = target; // fell out of sync (teleport by someone else): snap
    else rig.position.y += d * (1 - Math.exp(-dt * 12));
  }
  ctx.on('xrend', () => { camera.position.set(0, 1.6, 0); pitch = 0; camera.rotation.set(0, 0, 0, 'YXZ'); tp.aiming = false; vigTarget = 0; });
  ctx.on('xrstart', () => { // every VR entry starts fresh on the plaza, facing the lagoon
    pitch = 0; keys.clear();
    rig.rotation.set(0, 0, 0); camera.rotation.set(0, 0, 0, 'YXZ');
    rig.position.set(SPAWN.x, floorAt(SPAWN.x, SPAWN.z), SPAWN.z);
    skipVelocity = true;
  });

  // ───────────────────────────── wrist menu ─────────────────────────────
  const MW = 512, MH = 640, PANEL_W = 0.2, PANEL_H = 0.25;
  const menuCanvas = document.createElement('canvas'); menuCanvas.width = MW; menuCanvas.height = MH;
  const g2 = menuCanvas.getContext('2d');
  const menuTex = new THREE.CanvasTexture(menuCanvas); menuTex.colorSpace = THREE.SRGBColorSpace; menuTex.anisotropy = 4;
  const menuMesh = new THREE.Mesh(new THREE.PlaneGeometry(PANEL_W, PANEL_H),
    new THREE.MeshBasicMaterial({ map: menuTex, transparent: true, fog: false, toneMapped: false, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }));
  menuMesh.visible = false; menuMesh.renderOrder = 9000; menuMesh.name = 'wrist-menu'; scene.add(menuMesh);
  const cursor = new THREE.Mesh(new THREE.CircleGeometry(0.004, 12), new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false, toneMapped: false, depthTest: false, transparent: true }));
  cursor.renderOrder = 9002; cursor.visible = false; menuMesh.add(cursor);
  const laserGeo = new THREE.CylinderGeometry(0.0012, 0.0012, 1, 5, 1, true); laserGeo.rotateX(HALF); laserGeo.translate(0, 0, -0.5);
  const laser = new THREE.Mesh(laserGeo, new THREE.MeshBasicMaterial({ color: 0x9fefff, fog: false, toneMapped: false, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
  laser.visible = false; laser.renderOrder = 9001; right.ray.add(laser);

  const ui = { pinned: false, open: 0, shown: false, hover: null, palmT: 0, awayT: 0, dirty: true, flash: null, flashT: 0 };
  const TIMES = { day: 0.5, sunset: 0.76, night: 0.0, dawn: 0.26 };
  function setTime(name) {
    settings.time = name; const v = TIMES[name];
    try { ctx.get('sky')?.setTime?.(v); } catch (e) { console.warn('[player] sky.setTime', e); }
    ctx.emit('set-time', v);
  }
  const BUTTONS = [
    { id: 'day', x: 24, y: 128, w: 148, h: 76, label: () => 'Day', active: () => settings.time === 'day', act: () => setTime('day') },
    { id: 'sunset', x: 182, y: 128, w: 148, h: 76, label: () => 'Sunset', active: () => settings.time === 'sunset', act: () => setTime('sunset') },
    { id: 'night', x: 340, y: 128, w: 148, h: 76, label: () => 'Night', active: () => settings.time === 'night', act: () => setTime('night') },
    { id: 'music', x: 24, y: 228, w: 464, h: 76, label: () => `Music   ${settings.music ? 'On' : 'Off'}`, active: () => settings.music,
      act: () => { settings.music = !settings.music; ctx.emit('music-toggle', { on: settings.music }); } },
    { id: 'turn', x: 24, y: 316, w: 464, h: 76, label: () => `Turning   ${settings.turn === 'snap' ? 'Snap 30°' : 'Smooth'}`, active: () => false,
      act: () => { settings.turn = settings.turn === 'snap' ? 'smooth' : 'snap'; } },
    { id: 'vig', x: 24, y: 404, w: 464, h: 76, label: () => `Comfort vignette   ${settings.vignette ? 'On' : 'Off'}`, active: () => settings.vignette,
      act: () => { settings.vignette = !settings.vignette; } },
    // quick travel (the island is big now): plaza, your house, Market Street, Lumen Park
    ...[['home', 'Plaza', () => SPAWN], ['go-house', 'Home', () => { const d = ctx.get('village')?.playerHouse?.door, c = ctx.get('village')?.center; return d && c ? v3.set(d.x + (c.x - d.x) * 0.14, d.y, d.z + (c.z - d.z) * 0.14) : SPAWN; }],
      ['go-shops', 'Shops', () => v3.set(41.2, 0, 30)], ['go-park', 'Park', () => v3.set(69.6, 0, 30)]].map(([id, text, dest], i) => (
      { id, x: 24 + i * 118, y: 512, w: 110, h: 96, label: () => text, primary: true, small: true, active: () => false,
        act: () => { sfx('whoosh', { volume: 0.5 }); teleportTo(dest().clone(), { fade: true }); } })),
  ];
  function rr(x, y, w, h, r) { g2.beginPath(); g2.moveTo(x + r, y); g2.arcTo(x + w, y, x + w, y + h, r); g2.arcTo(x + w, y + h, x, y + h, r); g2.arcTo(x, y + h, x, y, r); g2.arcTo(x, y, x + w, y, r); g2.closePath(); }
  function drawMenu() {
    const g = g2; g.clearRect(0, 0, MW, MH);
    const bg = g.createLinearGradient(0, 0, 0, MH); bg.addColorStop(0, 'rgba(34,26,64,0.94)'); bg.addColorStop(1, 'rgba(14,20,44,0.94)');
    rr(4, 4, MW - 8, MH - 8, 44); g.fillStyle = bg; g.fill();
    g.lineWidth = 4; g.strokeStyle = 'rgba(255,196,110,0.85)'; g.stroke();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#ffd89a'; g.font = '600 44px Georgia, "Times New Roman", serif'; g.fillText('Lumen Isle', MW / 2, 52);
    g.fillStyle = 'rgba(200,215,255,0.75)'; g.font = '500 22px system-ui, sans-serif'; g.fillText('TIME OF DAY', MW / 2, 104);
    for (const b of BUTTONS) {
      const hov = ui.hover === b, on = b.active(), flash = ui.flash === b && ui.flashT > 0;
      rr(b.x, b.y, b.w, b.h, 22);
      if (b.primary) { const gr = g.createLinearGradient(b.x, 0, b.x + b.w, 0); gr.addColorStop(0, hov ? '#ffc56a' : '#ffb347'); gr.addColorStop(1, hov ? '#ff7d80' : '#ff5e62'); g.fillStyle = gr; }
      else g.fillStyle = flash ? 'rgba(255,255,255,0.85)' : on ? (hov ? 'rgba(120,225,255,0.55)' : 'rgba(95,200,240,0.38)') : (hov ? 'rgba(255,255,255,0.26)' : 'rgba(255,255,255,0.10)');
      g.fill();
      g.lineWidth = hov ? 5 : 2; g.strokeStyle = hov ? '#ffffff' : (on ? 'rgba(140,230,255,0.9)' : 'rgba(255,255,255,0.25)'); g.stroke();
      g.fillStyle = flash && !b.primary ? '#1a1838' : '#ffffff';
      g.font = `600 ${b.small ? 27 : b.primary ? 36 : 30}px system-ui, sans-serif`;
      g.fillText(b.label(), b.x + b.w / 2, b.y + b.h / 2 + 2);
    }
    menuTex.needsUpdate = true; ui.dirty = false;
  }
  function setMenuPinned(on) {
    ui.pinned = on; sfx('ui', { volume: 0.4 }); haptic(left, 0.3, 15);
    ctx.emit('menu', { open: on });
  }
  function menuHit(origin, dir) { // world ray → button (or null); writes local hit to v3, returns distance via menuHit.t
    m1.copy(menuMesh.matrixWorld).invert();
    v3.copy(origin).applyMatrix4(m1); v4.copy(dir).transformDirection(m1);
    // transformDirection normalises; scale back so t stays in world units (panel scale is uniform)
    const sc = menuMesh.scale.x || 1; menuHit.t = -1; menuHit.inside = false;
    if (Math.abs(v4.z) < 1e-5) return null;
    const tl = -v3.z / v4.z; if (tl <= 0) return null;
    v3.addScaledVector(v4, tl);
    menuHit.t = tl * sc;
    if (Math.abs(v3.x) > PANEL_W / 2 || Math.abs(v3.y) > PANEL_H / 2) return null;
    menuHit.inside = true;
    const px = (v3.x / PANEL_W + 0.5) * MW, py = (0.5 - v3.y / PANEL_H) * MH;
    for (const b of BUTTONS) if (px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h) return b;
    return null;
  }
  // keep the menu's highlighted time in sync when something else changes it (e.g. ?time=, natural cycle)
  let timeSyncT = 0;
  const raycaster = new THREE.Raycaster(), ndcV = new THREE.Vector2();
  function updateMenu(dt, xr) {
    // toggle with X / Y on the left controller
    if (xr && (left.buttons.primary.justPressed || left.buttons.secondary.justPressed)) setMenuPinned(!ui.pinned);
    // palm-up + looking at the hand opens it too
    let palm = false;
    if (xr && left.grip.visible) {
      left.grip.getWorldQuaternion(q1); v1.set(1, 0, 0).applyQuaternion(q1);
      left.grip.getWorldPosition(v2); headPosition(v3); v2.sub(v3);
      const dist = v2.length(); v2.normalize();
      const held = ui.shown && ui.palmWas; // hysteresis: easy to keep open once it is open
      palm = v1.y > (held ? 0.3 : 0.62) && dist < (held ? 0.95 : 0.75) && v2.dot(headDir3(v3)) > (held ? 0.55 : 0.82)
        && !left.buttons.squeeze.pressed && !left.buttons.trigger.pressed;
    }
    if (palm) { ui.palmT += dt; ui.awayT = 0; } else { ui.awayT += dt; if (ui.awayT > 0.15) ui.palmT = 0; }
    const palmOpen = ui.palmT > 0.35 || (ui.shown && !ui.pinned && ui.awayT < (ui.hover ? 1.5 : 0.5) && ui.palmWas);
    if (ui.palmT > 0.35) ui.palmWas = true; else if (!palmOpen) ui.palmWas = false;
    const want = ui.pinned || palmOpen;
    ui.open += ((want ? 1 : 0) - ui.open) * (1 - Math.exp(-dt * 16));
    const shown = ui.open > 0.03;
    if (shown !== ui.shown) { ui.shown = shown; menuMesh.visible = shown; if (shown) { ui.dirty = true; ui.placed = false; timeSyncT = 9; syncTimeLabel(0); } else { ui.hover = null; laser.visible = false; cursor.visible = false; } }
    player.menuOpen = shown; player.uiHover = false;
    if (!shown) return;

    // placement: float above the left hand, billboarded to the head (robust to any grip-space convention)
    headPosition(v2);
    if (xr && left.grip.visible) {
      left.grip.getWorldPosition(v1); v1.y += 0.17;
      v3.copy(v2).sub(v1).normalize(); v1.addScaledVector(v3, 0.03);
    } else {
      camera.updateWorldMatrix(true, false);
      camera.getWorldPosition(v2); camera.getWorldDirection(v3);
      v1.copy(v2).addScaledVector(v3, xr ? 0.5 : 0.42);
      if (xr) v1.y -= 0.12;
    }
    if (!ui.placed) { menuMesh.position.copy(v1); ui.placed = true; } else menuMesh.position.lerp(v1, 1 - Math.exp(-dt * 25));
    menuMesh.lookAt(v2);
    const s = 0.4 + 0.6 * ui.open; menuMesh.scale.setScalar(s);
    menuMesh.material.opacity = Math.min(1, ui.open * 1.3);
    menuMesh.updateMatrixWorld(true);

    // pointing
    let hit = null, click = false, haveRay = false;
    if (xr && right.ray.visible) {
      right.ray.getWorldPosition(v1); right.ray.getWorldQuaternion(q1); v2.set(0, 0, -1).applyQuaternion(q1);
      hit = menuHit(v1, v2); haveRay = true; click = right.buttons.trigger.justPressed;
      const near = menuHit.inside && menuHit.t > 0 && menuHit.t < 2.5;
      laser.visible = near; if (near) laser.scale.z = menuHit.t;
    } else if (!xr) {
      ndcV.set(mouse.ndcX, mouse.ndcY); camera.updateWorldMatrix(true, false); raycaster.setFromCamera(ndcV, camera);
      hit = menuHit(raycaster.ray.origin, raycaster.ray.direction); haveRay = true; click = mouse.clicked;
      laser.visible = false;
    }
    mouse.clicked = false;
    cursor.visible = haveRay && menuHit.inside;
    if (cursor.visible) cursor.position.set(v3.x, v3.y, 0.002);
    player.uiHover = haveRay && menuHit.inside && menuHit.t < 2.5;
    ui.hoverInside = player.uiHover;
    if (hit !== ui.hover) { ui.hover = hit; ui.dirty = true; if (hit) haptic(right, 0.12, 8); }
    if (click && hit) {
      try { hit.act(); } catch (e) { console.error('[player] menu action', e); }
      ui.flash = hit; ui.flashT = 0.15; ui.dirty = true;
      haptic(right, 0.5, 25); if (hit.id !== 'music') sfx('ui', { volume: 0.5 }); right.wand.pulse = 1;
    }
    if (ui.flashT > 0) { ui.flashT -= dt; if (ui.flashT <= 0) ui.dirty = true; }
    if (ui.dirty) drawMenu();
  }
  function syncTimeLabel(dt) {
    timeSyncT += dt; if (timeSyncT < 1) return; timeSyncT = 0;
    let tod; try { tod = ctx.get('sky')?.timeOfDay?.(); } catch { return; }
    if (!Number.isFinite(tod)) return;
    const name = (tod < 0.2 || tod > 0.86) ? 'night' : (tod < 0.66 && tod >= 0.3) ? 'day' : 'sunset';
    if (name !== settings.time) { settings.time = name; ui.dirty = true; }
  }

  // ───────────────────────────── service + update ─────────────────────────────
  const player = {
    controllers: hands, left, right, settings,
    headPosition, headForward, teleportTo, haptic,
    isMoving: () => moving, isTeleportAiming: () => tp.aiming,
    hand: (name) => byName[name],
    uiHover: false, menuOpen: false,
    openMenu: (on = true) => setMenuPinned(on),
    spawn: SPAWN,
    ride: null,   // set to { update(dt, rig) } to seat the player on a ride; set back to null to release
    // for QA over CDP: JSON.stringify(__lumen.get('player').debugState())
    debugState: () => ({
      xr: renderer.xr.isPresenting, rig: [rig.position.x, rig.position.y, rig.position.z, rig.rotation.y].map((n) => +n.toFixed(2)),
      head: headPosition().toArray().map((n) => +n.toFixed(2)), menu: ui.shown, aiming: tp.aiming, settings,
      hands: hands.map((h) => ({
        hand: h.handedness, connected: h.connected, visible: h.grip.visible,
        profiles: h.inputSource?.profiles ? Array.from(h.inputSource.profiles) : [],
        mapping: h.gamepad?.mapping, nButtons: h.gamepad?.buttons?.length, axes: h.gamepad?.axes ? Array.from(h.gamepad.axes).map((n) => +n.toFixed(2)) : [],
        pressed: h.gamepad?.buttons ? Array.from(h.gamepad.buttons).map((b, i) => (b.pressed ? i : -1)).filter((i) => i >= 0) : [],
        stick: [h.buttons.stickX, h.buttons.stickY], haptics: !!(h.gamepad?.hapticActuators?.length || h.gamepad?.vibrationActuator),
        grip: h.grip.position.toArray().map((n) => +n.toFixed(2)),
      })),
    }),
  };
  ctx.provide('player', player);

  // spawn on the plaza, facing -Z (toward the lagoon)
  rig.rotation.set(0, 0, 0);
  rig.position.set(SPAWN.x, floorAt(SPAWN.x, SPAWN.z), SPAWN.z);
  ctx.on('ready', () => { if (!CAM_LOCKED) rig.position.y = floorAt(rig.position.x, rig.position.z); });
  if (params.has('menu')) ui.pinned = true;
  const fakeConn = () => { if (FAKE) { window.__fakeXR.connect('left'); window.__fakeXR.connect('right'); } };
  fakeConn();

  ctx.onUpdate((dt, t) => {
    const xr = xrOn();
    syncHands(xr);
    readInput(xr);
    if (player.ride) {   // seated on a ride (park): the ride moves the rig; no walking, no teleport, no terrain snap
      tp.aiming = false; moving = false;
      try { player.ride.update(dt, rig); } catch (e) { console.warn('[lumen] ride failed', e); player.ride = null; }
    } else {
      if (xr) locomotionXR(dt); else { tp.aiming = false; if (!CAM_LOCKED) locomotionDesktop(dt); }
      if (xr || !CAM_LOCKED) followTerrain(dt);
    }
    rig.updateMatrixWorld(true);
    updateVelocities(dt);
    emitButtonEvents();
    updateTeleportArc(dt, t);
    updateMenu(dt, xr);
    syncTimeLabel(dt);
    updateVignette(dt, xr);
    updateWands(dt, t);
  });
}
