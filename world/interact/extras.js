// world/interact/extras.js — round-2 toys (OWNER: interactions agent):
//   paint wand (ribbon light-trails), ring-toss targets + scoreboard, bubble wand, hand splashes.
// Draw calls: paint wand 1, ribbon 1, bubble wand 1, bubbles 1, target rings 1, scoreboard 1, toss orbs 3.
// Pedestals/posts go into the shared merged props mesh. Zero per-frame allocations.

export function createExtras(env) {
  const { ctx, fx, physics, props, builder, addGrabbable, sfx, tone, haptic, terrainH, showLabel, clamp, PENTA } = env;
  const { THREE, scene, camera } = ctx;
  const V3 = THREE.Vector3, Q = THREE.Quaternion;
  const _v = new V3(), _v2 = new V3(), _v3 = new V3(), _q = new Q(), _m = new THREE.Matrix4(), _s = new V3(), _c = new THREE.Color();
  const UP = new V3(0, 1, 0);
  const STONE = 0x9a958c, STONE_D = 0x7d7a74, WOOD = 0x6b4628;
  let T = 0;

  function pedestal(x, z, h = 0.8, r = 0.14) {
    const y = terrainH(x, z);
    props.add(new THREE.CylinderGeometry(r, r * 1.3, h, 7), STONE, x, y + h / 2, z);
    props.add(new THREE.CylinderGeometry(r * 1.25, r, 0.04, 7), STONE_D, x, y + h + 0.02, z);
    physics.addStatic({ x, y: y + (h + 0.04) / 2, z, hx: r * 1.1, hy: (h + 0.04) / 2, hz: r * 1.1 });
    return y + h + 0.04;
  }

  // ═════════════════════════ 1. paint wand + ribbon trails ═════════════════════════
  const RN = 1400, FADE = 20; // quads in the ring buffer, seconds to fade
  const rPos = new Float32Array(RN * 12), rCol = new Float32Array(RN * 12), rBirth = new Float32Array(RN * 4).fill(-1e4);
  const rIdx = new Uint16Array(RN * 6);
  for (let i = 0; i < RN; i++) { const a = i * 4, o = i * 6; rIdx[o] = a; rIdx[o + 1] = a + 1; rIdx[o + 2] = a + 2; rIdx[o + 3] = a + 2; rIdx[o + 4] = a + 1; rIdx[o + 5] = a + 3; }
  const rGeo = new THREE.BufferGeometry();
  const aPos = new THREE.BufferAttribute(rPos, 3), aCol = new THREE.BufferAttribute(rCol, 3), aBirth = new THREE.BufferAttribute(rBirth, 1);
  for (const a of [aPos, aCol, aBirth]) a.setUsage(THREE.DynamicDrawUsage);
  rGeo.setAttribute('position', aPos); rGeo.setAttribute('aColor', aCol); rGeo.setAttribute('aBirth', aBirth);
  rGeo.setIndex(new THREE.BufferAttribute(rIdx, 1));
  const ribbonMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: `attribute vec3 aColor; attribute float aBirth; uniform float uTime; varying vec3 vC;
      void main() {
        float age = uTime - aBirth;
        float a = clamp(1.0 - age / ${FADE.toFixed(1)}, 0.0, 1.0);
        a = a * a * (0.75 + 0.25 * sin(age * 5.0 + position.x * 9.0 + position.y * 7.0)) + 0.6 * exp(-age * 3.0);
        vC = aColor * a;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `varying vec3 vC; void main() { gl_FragColor = vec4(vC, 1.0); }`,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
  });
  const ribbon = new THREE.Mesh(rGeo, ribbonMat);
  ribbon.name = 'paint-ribbon'; ribbon.frustumCulled = false; ribbon.renderOrder = 5; ribbon.matrixAutoUpdate = false;
  rGeo.setDrawRange(0, 0);
  scene.add(ribbon);
  let rHead = 0, rUsed = 0, lastPaintT = -1e4, hue = 0.55;
  const stroke = { on: false, p: new V3(), s: new V3(), c: new THREE.Color() };

  function ribbonPoint(p, side, width) { // append a point to the current stroke
    _c.setHSL(hue % 1, 1, 0.55);
    if (stroke.on) {
      const i = rHead, o = i * 12;
      const w0 = stroke.s, c0 = stroke.c, p0 = stroke.p;
      rPos[o] = p0.x - w0.x; rPos[o + 1] = p0.y - w0.y; rPos[o + 2] = p0.z - w0.z;
      rPos[o + 3] = p0.x + w0.x; rPos[o + 4] = p0.y + w0.y; rPos[o + 5] = p0.z + w0.z;
      rPos[o + 6] = p.x - side.x * width; rPos[o + 7] = p.y - side.y * width; rPos[o + 8] = p.z - side.z * width;
      rPos[o + 9] = p.x + side.x * width; rPos[o + 10] = p.y + side.y * width; rPos[o + 11] = p.z + side.z * width;
      for (let k = 0; k < 2; k++) { rCol[o + k * 3] = c0.r; rCol[o + k * 3 + 1] = c0.g; rCol[o + k * 3 + 2] = c0.b; }
      for (let k = 2; k < 4; k++) { rCol[o + k * 3] = _c.r; rCol[o + k * 3 + 1] = _c.g; rCol[o + k * 3 + 2] = _c.b; }
      rBirth[i * 4] = rBirth[i * 4 + 1] = rBirth[i * 4 + 2] = rBirth[i * 4 + 3] = T;
      rHead = (rHead + 1) % RN; rUsed = Math.min(RN, rUsed + 1);
      rGeo.setDrawRange(0, rUsed * 6);
      aPos.needsUpdate = true; aCol.needsUpdate = true; aBirth.needsUpdate = true;
      lastPaintT = T;
    }
    stroke.on = true; stroke.p.copy(p); stroke.s.copy(side).multiplyScalar(width); stroke.c.copy(_c);
  }
  const endStroke = () => { stroke.on = false; };

  const wandGeo = builder()
    .add(new THREE.CylinderGeometry(0.009, 0.014, 0.34, 6), 0x3b2a55, 0, 0, -0.1, Math.PI / 2, 0, 0)
    .add(new THREE.CylinderGeometry(0.017, 0.017, 0.03, 6), 0xffd66b, 0, 0, 0.07, Math.PI / 2, 0, 0)
    .add(new THREE.CylinderGeometry(0.014, 0.014, 0.02, 6), 0xffd66b, 0, 0, -0.26, Math.PI / 2, 0, 0)
    .add(new THREE.OctahedronGeometry(0.034, 0), 0xffffff, 0, 0, -0.31, 0, 0, 0, 0.8, 0.8, 1.5)
    .build();
  const wandMat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0xff7ae0, emissiveIntensity: 0.5, flatShading: true });
  const WX = 2.4, WZ = 5.3;
  const wandTop = pedestal(WX, WZ, 0.82);
  const wandMesh = new THREE.Mesh(wandGeo, wandMat);
  wandMesh.name = 'paint-wand';
  wandMesh.position.set(WX, wandTop + 0.1, WZ);
  wandMesh.rotation.x = Math.PI / 2 - 0.22; // standing up, tip to the sky, slight lean
  const WAND_TIP = new V3(0, 0, -0.33);
  const wand = addGrabbable(wandMesh, {
    kind: 'wand', radius: 0.04, grabRadius: 0.2, mass: 0.3, restitution: 0.3, rollDamp: 6, settle: 'flat', density: 0.6,
    snap: true, striker: WAND_TIP, strikeRadius: 0.035, homeAfter: 12, color: 0xff9af0, throwBoost: 1.0,
    onRelease() { endStroke(); },
  });
  const wandTip = new V3(), wandLast = new V3();
  let sparkleT = 0;

  function updateWand(dt, t) {
    ribbonMat.uniforms.uTime.value = T;
    ribbon.visible = T - lastPaintT < FADE + 1;
    hue += dt * 0.03;
    const h = wand.held;
    wandTip.copy(WAND_TIP).applyQuaternion(wand.quat).add(wand.pos);
    _c.setHSL(hue % 1, 1, 0.6);
    wandMat.emissive.copy(_c); wandMat.emissiveIntensity = 0.45 + 0.2 * Math.sin(t * 3);
    let painting = false;
    if (h && !h.pulling) painting = h.viaTrigger ? h.sq : h.tr;
    if (painting) {
      if (!stroke.on || wandTip.distanceToSquared(wandLast) > 0.00018) {
        const d = stroke.on ? wandTip.distanceTo(wandLast) : 0;
        _v.set(1, 0, 0).applyQuaternion(wand.quat); // ribbon lies across the wand → calligraphy feel
        hue += d * 0.12;
        ribbonPoint(wandTip, _v, 0.02);
        wandLast.copy(wandTip);
        sparkleT -= d;
        if (sparkleT <= 0) {
          sparkleT = 0.22;
          haptic(h, 0.12, 12);
          fx.spark(wandTip.x, wandTip.y, wandTip.z, (Math.random() - 0.5) * 0.3, 0.2, (Math.random() - 0.5) * 0.3, _c.getHex(), 0.8, 0.012, 0.2);
          if (Math.random() < 0.35) tone(PENTA[5 + ((Math.random() * 7) | 0)], wandTip, 0.05, 0.5, 'glass');
        }
      }
      fx.glow(wandTip.x, wandTip.y, wandTip.z, 0.3, _c.getHex(), 0.8);
    } else {
      if (stroke.on) endStroke();
      fx.glow(wandTip.x, wandTip.y, wandTip.z, 0.2 + 0.03 * Math.sin(t * 4), _c.getHex(), wand.asleep ? 0.45 : 0.3);
    }
  }
  // debug/demo: paint a stroke through a list of [x,y,z] points
  function paintStroke(points) {
    endStroke();
    for (let i = 0; i < points.length; i++) {
      const p = points[i], n = points[Math.min(i + 1, points.length - 1)], pr = points[Math.max(i - 1, 0)];
      _v2.set(n[0] - pr[0], n[1] - pr[1], n[2] - pr[2]).normalize();
      _v.crossVectors(_v2, UP); if (_v.lengthSq() < 1e-4) _v.set(1, 0, 0); _v.normalize();
      hue += 0.004;
      ribbonPoint(_v3.set(p[0], p[1], p[2]), _v, 0.02);
    }
    endStroke();
  }

  // ═════════════════════════ 2. ring toss ═════════════════════════
  const terrain0 = ctx.get('terrain');
  const WL = terrain0 && terrain0.waterLevel !== undefined ? terrain0.waterLevel : -0.35;
  const lag = (terrain0 && terrain0.lagoon) || { x: 0, z: -25, radius: 12 };
  // stand on the west beach: walk the line x = -5.5 toward the lagoon until we find water
  const TSX = -5.5; let shoreZ = -13.5;
  if (terrain0 && terrain0.isWater) for (let z = -8; z > -22; z -= 0.25) if (terrain0.isWater(TSX, z)) { shoreZ = z; break; }
  const TS = new V3(TSX, 0, shoreZ + 2.0); TS.y = terrainH(TS.x, TS.z);
  const tDir = new V3(lag.x - TS.x, 0, lag.z - 2 - TS.z).normalize(), tPerp = new V3(-tDir.z, 0, tDir.x);
  const TN = 5;
  const TDEF = [ // dist, side, height above water, radius, points, sway amp, sway speed
    [4.2, -0.9, 1.55, 0.55, 10, 0.0, 0], [6.0, 1.3, 1.9, 0.5, 20, 0.5, 0.7], [8.0, -1.6, 2.3, 0.46, 30, 0.9, 0.55],
    [10.0, 0.9, 2.7, 0.42, 50, 1.3, 0.45], [12.5, -0.3, 3.2, 0.4, 100, 1.8, 0.35],
  ];
  const TCOL = [0x6dff8a, 0x4de1ff, 0xffe14d, 0xff9a3c, 0xff5ad0];
  const targets = TDEF.map(([d, side, h, r, pts, amp, spd], i) => ({
    i, d, side, h, r, pts, amp, spd, pos: new V3(), flash: 0, pop: 0, hex: TCOL[i], color: new THREE.Color(TCOL[i]), phase: i * 1.7,
  }));
  const ringMesh = new THREE.InstancedMesh(new THREE.TorusGeometry(1, 0.075, 6, 22), new THREE.MeshBasicMaterial({ fog: false }), TN);
  ringMesh.name = 'toss-rings'; ringMesh.frustumCulled = false;
  ringMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  ringMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(TN * 3), 3);
  scene.add(ringMesh);
  const ringQ = new Q().setFromUnitVectors(new V3(0, 0, 1), tDir); // torus axis (+Z) → throw direction

  // scoreboard (canvas) on a post, plus a rack with three toss-orbs
  const game = { score: 0, streak: 0, best: 0, hits: 0, lastHit: -99 };
  try { game.best = +(localStorage.getItem('lumen-toss-best') || 0) || 0; } catch { /* private mode */ }
  const sbCv = document.createElement('canvas'); sbCv.width = 256; sbCv.height = 160;
  const sbTex = new THREE.CanvasTexture(sbCv); sbTex.colorSpace = THREE.SRGBColorSpace;
  const sbPos = new V3().copy(TS).addScaledVector(tDir, 1.5).addScaledVector(tPerp, 1.7);
  sbPos.y = terrainH(sbPos.x, sbPos.z);
  props.add(new THREE.CylinderGeometry(0.045, 0.06, 1.3, 6), WOOD, sbPos.x, sbPos.y + 0.65, sbPos.z);
  const sbYaw = Math.atan2(TS.x - sbPos.x, TS.z - sbPos.z);
  props.add(new THREE.BoxGeometry(0.92, 0.6, 0.04), 0x4f331d, sbPos.x, sbPos.y + 1.5, sbPos.z, 0, sbYaw, 0);
  const board = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 0.525), new THREE.MeshBasicMaterial({ map: sbTex, fog: false }));
  board.name = 'toss-scoreboard';
  board.position.set(sbPos.x + Math.sin(sbYaw) * 0.025, sbPos.y + 1.5, sbPos.z + Math.cos(sbYaw) * 0.025);
  board.rotation.y = sbYaw;
  scene.add(board);
  function drawBoard() {
    const g = sbCv.getContext('2d');
    g.fillStyle = '#1b2440'; g.fillRect(0, 0, 256, 160);
    g.strokeStyle = '#ffd66b'; g.lineWidth = 4; g.strokeRect(4, 4, 248, 152);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#9fe8ff'; g.font = '700 22px system-ui, sans-serif'; g.fillText('RING TOSS', 128, 24);
    g.fillStyle = '#fff6c8'; g.font = '700 64px system-ui, sans-serif'; g.fillText(String(game.score), 128, 78);
    g.fillStyle = game.streak > 1 ? '#ff9af0' : '#8fa3c8'; g.font = '600 18px system-ui, sans-serif';
    g.fillText(game.streak > 1 ? `streak x${game.streak}` : 'throw orbs through the rings', 128, 118);
    g.fillStyle = '#ffd66b'; g.font = '600 15px system-ui, sans-serif'; g.fillText(`best ${game.best}`, 128, 143);
    sbTex.needsUpdate = true;
  }
  drawBoard();

  const rackPos = new V3().copy(TS).addScaledVector(tPerp, -0.95).addScaledVector(tDir, 0.35);
  const rackTop = pedestal(rackPos.x, rackPos.z, 0.78, 0.24);
  const TOSS_R = 0.085;
  const tossGeo = new THREE.IcosahedronGeometry(TOSS_R, 1);
  const tossMat = new THREE.MeshLambertMaterial({ color: 0x8a6a20, emissive: 0xffc94d, emissiveIntensity: 0.75, flatShading: true });
  const tossOrbs = [];
  for (let i = 0; i < 3; i++) {
    const a = i * 2.094 + 0.5, mesh = new THREE.Mesh(tossGeo, tossMat);
    mesh.name = `toss-orb-${i}`;
    mesh.position.set(rackPos.x + Math.cos(a) * 0.12, rackTop + TOSS_R, rackPos.z + Math.sin(a) * 0.12);
    tossOrbs.push(addGrabbable(mesh, { kind: 'tossorb', radius: TOSS_R, mass: 0.4, restitution: 0.5, rollDamp: 1.6, density: 0.5, color: 0xffd66b, note: PENTA[7 + i], trail: true, homeAfter: 2.5, throwBoost: 1.3 }));
  }

  // fireworks: scheduled bursts
  const FW = 10, fw = { t: new Float32Array(FW).fill(-1), x: new Float32Array(FW), y: new Float32Array(FW), z: new Float32Array(FW), c: new Uint32Array(FW), n: new Uint8Array(FW) };
  function firework(pos, color, delay, count = 26) {
    for (let i = 0; i < FW; i++) if (fw.t[i] < 0) { fw.t[i] = Math.max(0.001, delay); fw.x[i] = pos.x; fw.y[i] = pos.y; fw.z[i] = pos.z; fw.c[i] = color; fw.n[i] = count; return; }
  }

  function scoreHit(tg, body, at) {
    const now = T;
    game.streak = now - game.lastHit < 8 ? game.streak + 1 : 1;
    game.lastHit = now; game.hits++;
    const pts = tg.pts * Math.min(5, game.streak);
    game.score += pts;
    if (game.score > game.best) { game.best = game.score; try { localStorage.setItem('lumen-toss-best', String(game.best)); } catch { /* */ } }
    drawBoard();
    tg.flash = 1; tg.pop = 1;
    // celebration
    fx.ring(tg.pos, ringQ, tg.hex, tg.r, tg.r * 2.4, 0.8);
    fx.ring(tg.pos, ringQ, 0xffffff, tg.r * 0.5, tg.r * 3.2, 1.1, 0.1);
    fx.burst(at, tg.hex, 16, 2.6, 0.2, 0.9, 0.022, 0.4);
    const big = 1 + Math.min(4, (tg.i >> 1) + (game.streak >> 1));
    for (let k = 0; k < big; k++) {
      _v.copy(tg.pos); _v.x += (Math.random() - 0.5) * 2.4; _v.y += 1.2 + Math.random() * 1.8; _v.z += (Math.random() - 0.5) * 2.4;
      firework(_v, TCOL[(tg.i + k * 2) % TCOL.length], 0.25 + k * 0.22, 28);
    }
    sfx('sparkle', tg.pos, 0.9, 1);
    sfx('chime', TS, 0.6, 1 + tg.i * 0.1);
    const base = 2 + tg.i;
    tone(PENTA[base % 12], at, 0.4, 0.9, 'bell'); tone(PENTA[(base + 2) % 12], TS, 0.3, 1.1, 'bell'); tone(PENTA[(base + 4) % 12] * (base + 4 >= 12 ? 2 : 1), TS, 0.3, 1.4, 'bell');
    showLabel(`+${pts}${game.streak > 1 ? '  x' + Math.min(5, game.streak) : ''}`, tg.pos, game.streak > 2 ? '#ff9af0' : '#fff6c8');
    const p = ctx.get('player'); if (p && p.haptic) { try { p.haptic('both', 0.5, 80); } catch { /* */ } }
    ctx.emit('score', { points: pts, total: game.score, streak: game.streak, position: tg.pos.clone(), object: body ? body.mesh : null });
  }

  function updateTargets(dt, t) {
    const ma = ringMesh.instanceMatrix.array, ca = ringMesh.instanceColor.array;
    for (let i = 0; i < TN; i++) {
      const tg = targets[i];
      const sway = Math.sin(t * tg.spd + tg.phase) * tg.amp;
      tg.pos.copy(TS).addScaledVector(tDir, tg.d).addScaledVector(tPerp, tg.side + sway);
      tg.pos.y = WL + tg.h + Math.sin(t * 0.9 + tg.phase) * 0.12;
      tg.flash = Math.max(0, tg.flash - dt * 1.6); tg.pop = Math.max(0, tg.pop - dt * 2.5);
      const sc = tg.r * (1 + 0.35 * tg.pop * Math.sin(tg.pop * 9.4));
      _q.setFromAxisAngle(_v.set(0, 0, 1), t * 0.4 + i); _q.premultiply(ringQ);
      _m.compose(tg.pos, _q, _s.set(sc, sc, sc)); _m.toArray(ma, i * 16);
      const k = 0.85 + 0.15 * Math.sin(t * 2 + i) + tg.flash * 1.5;
      ca[i * 3] = tg.color.r * k + tg.flash; ca[i * 3 + 1] = tg.color.g * k + tg.flash; ca[i * 3 + 2] = tg.color.b * k + tg.flash;
      fx.glow(tg.pos.x, tg.pos.y, tg.pos.z, tg.r * 2.6, tg.hex, 0.1 + tg.flash * 0.6);
    }
    ringMesh.instanceMatrix.needsUpdate = true; ringMesh.instanceColor.needsUpdate = true;

    // anything flying through a ring scores
    const bodies = physics.bodies;
    for (let j = 0; j < bodies.length; j++) {
      const b = bodies[j];
      if (b.frozen || b.asleep || b.held || b.kind === 'lantern') { b.tpOk = false; continue; }
      if (b.tpOk && b.vel.lengthSq() > 1.5) {
        for (let i = 0; i < TN; i++) {
          const tg = targets[i];
          const d0 = (b.tpx - tg.pos.x) * tDir.x + (b.tpz - tg.pos.z) * tDir.z;
          const d1 = (b.pos.x - tg.pos.x) * tDir.x + (b.pos.z - tg.pos.z) * tDir.z;
          if ((d0 < 0) === (d1 < 0)) continue;
          const u = d0 / (d0 - d1);
          _v2.set(b.tpx + (b.pos.x - b.tpx) * u, b.tpy + (b.pos.y - b.tpy) * u, b.tpz + (b.pos.z - b.tpz) * u);
          const rad = _v2.distanceTo(tg.pos);
          if (rad < tg.r * 0.97) { if (T - (b.scoreT || -9) > 0.4) { b.scoreT = T; scoreHit(tg, b, _v2); } }
          else if (rad < tg.r + 0.08 + b.radius) { // clipped the rim: bounce off it
            b.vel.x *= -0.35; b.vel.z *= -0.35; b.pos.set(b.tpx, b.tpy, b.tpz);
            sfx('impact', tg.pos, 0.5, 1.6); tone(PENTA[tg.i + 3], tg.pos, 0.15, 0.4, 'glass'); tg.pop = 0.6;
          }
        }
      }
      b.tpx = b.pos.x; b.tpy = b.pos.y; b.tpz = b.pos.z; b.tpOk = true;
    }
    for (let i = 0; i < tossOrbs.length; i++) { const b = tossOrbs[i]; fx.glow(b.pos.x, b.pos.y, b.pos.z, 0.42, 0xffc94d, 0.3 + 0.1 * Math.sin(t * 3 + i)); }
    // fireworks
    for (let i = 0; i < FW; i++) {
      if (fw.t[i] < 0) continue;
      fw.t[i] -= dt;
      if (fw.t[i] <= 0) {
        fw.t[i] = -1;
        _v.set(fw.x[i], fw.y[i], fw.z[i]);
        fx.burst(_v, fw.c[i], fw.n[i], 3.4, 0.1, 1.5, 0.03, 0.22);
        fx.burst(_v, 0xffffff, 8, 1.4, 0.1, 0.7, 0.02, 0.2);
        fx.ring(_v, null, fw.c[i], 0.1, 1.4, 0.8);
        sfx('pop', _v, 0.8, 0.7 + Math.random() * 0.5);
        tone(PENTA[6 + ((Math.random() * 6) | 0)], _v, 0.2, 0.8, 'glass');
      }
    }
  }

  // ═════════════════════════ 3. bubble wand ═════════════════════════
  const BN = 72;
  const bubbleMat = new THREE.ShaderMaterial({
    vertexShader: `varying vec3 vN; varying vec3 vV; varying vec3 vC;
      void main() {
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * mat3(instanceMatrix) * normal);
        vV = normalize(-mv.xyz);
        #ifdef USE_INSTANCING_COLOR
          vC = instanceColor;
        #else
          vC = vec3(1.0);
        #endif
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `varying vec3 vN; varying vec3 vV; varying vec3 vC;
      void main() {
        float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
        float rim = f * f * f;
        float hi = pow(max(0.0, dot(normalize(vN), normalize(vec3(0.35, 0.8, 0.5)))), 24.0);
        vec3 irid = vC * (0.06 + rim * 1.2) + vec3(0.9, 0.6, 1.0).zxy * rim * f * 0.35 + vec3(hi * 0.9);
        gl_FragColor = vec4(irid, 1.0);
      }`,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false,
  });
  const bubbles = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), bubbleMat, BN);
  bubbles.name = 'bubbles'; bubbles.frustumCulled = false; bubbles.count = 0; bubbles.renderOrder = 6; bubbles.matrixAutoUpdate = false;
  bubbles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  bubbles.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(BN * 3), 3);
  bubbles.instanceColor.setUsage(THREE.DynamicDrawUsage);
  scene.add(bubbles);
  const Bb = {
    x: new Float32Array(BN), y: new Float32Array(BN), z: new Float32Array(BN), vx: new Float32Array(BN), vy: new Float32Array(BN), vz: new Float32Array(BN),
    life: new Float32Array(BN), age: new Float32Array(BN), size: new Float32Array(BN), ph: new Float32Array(BN), hue: new Float32Array(BN),
  };
  const BKEYS = Object.keys(Bb);
  let bn = 0, popCombo = 0, popComboT = 0, blowAcc = 0;
  function spawnBubble(p, vx, vy, vz, size) {
    if (bn >= BN) return;
    const i = bn++;
    Bb.x[i] = p.x; Bb.y[i] = p.y; Bb.z[i] = p.z; Bb.vx[i] = vx; Bb.vy[i] = vy; Bb.vz[i] = vz;
    Bb.life[i] = 7 + Math.random() * 7; Bb.age[i] = 0; Bb.size[i] = size || (0.03 + Math.random() * Math.random() * 0.07);
    Bb.ph[i] = Math.random() * 6.28; Bb.hue[i] = Math.random();
  }
  function popBubble(i, hand) {
    _v.set(Bb.x[i], Bb.y[i], Bb.z[i]);
    _c.setHSL(Bb.hue[i], 0.9, 0.7);
    fx.burst(_v, _c.getHex(), 6, 0.9, 0.2, 0.35, 0.01, 0.3);
    fx.ring(_v, null, _c.getHex(), Bb.size[i] * 0.6, Bb.size[i] * 2.2, 0.35);
    if (hand) {
      popCombo = popComboT > 0 ? popCombo + 1 : 0; popComboT = 1.5;
      haptic(hand, 0.3, 12);
      tone(PENTA[Math.min(11, 3 + popCombo)], _v, 0.14, 0.4, 'glass');
    }
    sfx('pop', _v, hand ? 0.5 : 0.22, clamp(0.06 / Bb.size[i], 0.7, 2.2));
    ctx.emit('pop', { position: _v.clone(), hand: hand ? hand.key : null });
    bn--;
    if (i !== bn) for (let k = 0; k < BKEYS.length; k++) { const a = Bb[BKEYS[k]]; a[i] = a[bn]; }
  }

  const bwGeo = builder()
    .add(new THREE.CylinderGeometry(0.009, 0.012, 0.3, 6), 0x4de1ff, 0, 0, -0.08, Math.PI / 2, 0, 0)
    .add(new THREE.CylinderGeometry(0.016, 0.016, 0.03, 6), 0xffffff, 0, 0, 0.07, Math.PI / 2, 0, 0)
    .add(new THREE.TorusGeometry(0.055, 0.008, 5, 14), 0xff9af0, 0, 0, -0.285, Math.PI / 2, 0, 0)
    .build();
  const bwMat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x4a6a80, emissiveIntensity: 0.8, flatShading: true });
  const BWX = -2.4, BWZ = 5.3;
  const bwTop = pedestal(BWX, BWZ, 0.82);
  const bwMesh = new THREE.Mesh(bwGeo, bwMat);
  bwMesh.name = 'bubble-wand';
  bwMesh.position.set(BWX, bwTop + 0.1, BWZ);
  bwMesh.rotation.x = Math.PI / 2 - 0.22;
  const BW_TIP = new V3(0, 0, -0.285);
  const bwand = addGrabbable(bwMesh, {
    kind: 'bubblewand', radius: 0.04, grabRadius: 0.2, mass: 0.3, restitution: 0.3, rollDamp: 6, settle: 'flat', density: 0.6,
    snap: true, homeAfter: 12, color: 0x9fe8ff, throwBoost: 1.0,
  });
  const bwTip = new V3(), bwPrev = new V3(), bwVel = new V3();
  let bwOk = false;

  function updateBubbles(dt, t, hands) {
    // emit
    bwTip.copy(BW_TIP).applyQuaternion(bwand.quat).add(bwand.pos);
    const h = bwand.held;
    if (h && !h.pulling && bwOk && dt > 0) {
      _v.copy(bwTip).sub(bwPrev).multiplyScalar(1 / dt);
      if (_v.lengthSq() > 400) _v.set(0, 0, 0);
      bwVel.lerp(_v, 0.5);
      const sp = bwVel.length();
      const blowing = h.viaTrigger ? h.sq : h.tr;
      let rate = sp > 0.9 ? Math.min(26, (sp - 0.6) * 9) : 0;
      if (blowing) rate = Math.max(rate, 9);
      blowAcc += rate * dt;
      while (blowAcc >= 1) {
        blowAcc -= 1;
        // bubbles trail behind the swing; when blowing they go out along the ring's axis
        _v2.set(0, 1, 0).applyQuaternion(bwand.quat);
        const k = blowing && sp < 0.9 ? 0.9 : 0;
        spawnBubble(bwTip, bwVel.x * 0.25 + _v2.x * k + (Math.random() - 0.5) * 0.3, bwVel.y * 0.25 + _v2.y * k + (Math.random() - 0.5) * 0.3, bwVel.z * 0.25 + _v2.z * k + (Math.random() - 0.5) * 0.3);
        if (Math.random() < 0.3) { haptic(h, 0.1, 10); sfx('bubble', bwTip, 0.3, 0.9 + Math.random() * 0.5); }
      }
    } else { bwVel.set(0, 0, 0); blowAcc = 0; }
    bwPrev.copy(bwTip); bwOk = !!h;
    fx.glow(bwTip.x, bwTip.y, bwTip.z, 0.22, 0x9fe8ff, bwand.asleep ? 0.4 : 0.2);
    popComboT -= dt;

    // simulate
    const ma = bubbles.instanceMatrix.array, ca = bubbles.instanceColor.array;
    const terr = ctx.get('terrain');
    let i = 0;
    while (i < bn) {
      Bb.age[i] += dt; Bb.life[i] -= dt;
      const sz = Bb.size[i];
      const drag = 1 - Math.min(1, 2.2 * dt);
      Bb.vx[i] = Bb.vx[i] * drag + Math.sin(t * 0.7 + Bb.ph[i]) * 0.12 * dt;
      Bb.vy[i] = Bb.vy[i] * drag + (0.1 + 0.6 * sz) * dt * 2.2;
      Bb.vz[i] = Bb.vz[i] * drag + Math.cos(t * 0.6 + Bb.ph[i] * 1.3) * 0.12 * dt;
      Bb.x[i] += Bb.vx[i] * dt; Bb.y[i] += Bb.vy[i] * dt; Bb.z[i] += Bb.vz[i] * dt;
      let popper = null, dead = Bb.life[i] <= 0;
      if (!dead && Bb.age[i] > 0.35) {
        for (let k = 0; k < hands.length; k++) {
          const hd = hands[k]; if (!hd.active) continue;
          const dx = hd.strike.x - Bb.x[i], dy = hd.strike.y - Bb.y[i], dz = hd.strike.z - Bb.z[i], rr = sz + 0.055;
          if (dx * dx + dy * dy + dz * dz < rr * rr && !(hd.held === bwand && Bb.age[i] < 1.2)) { popper = hd; break; }
        }
      }
      if (!dead && !popper && (i + ((t * 60) | 0)) % 6 === 0 && terr) { // staggered ground / water test
        let gy = terr.getHeight(Bb.x[i], Bb.z[i]);
        if (terr.isWater && terr.isWater(Bb.x[i], Bb.z[i])) gy = terr.waterLevel;
        if (gy === gy && Bb.y[i] - sz < gy) dead = true;
      }
      if (dead || popper) { popBubble(i, popper); continue; }
      const grow = Math.min(1, Bb.age[i] * 5), wob = 1 + 0.06 * Math.sin(t * 7 + Bb.ph[i]);
      const s = sz * grow, o = i * 16;
      ma[o] = s * wob; ma[o + 1] = 0; ma[o + 2] = 0; ma[o + 3] = 0; ma[o + 4] = 0; ma[o + 5] = s / wob; ma[o + 6] = 0; ma[o + 7] = 0;
      ma[o + 8] = 0; ma[o + 9] = 0; ma[o + 10] = s * wob; ma[o + 11] = 0; ma[o + 12] = Bb.x[i]; ma[o + 13] = Bb.y[i]; ma[o + 14] = Bb.z[i]; ma[o + 15] = 1;
      _c.setHSL((Bb.hue[i] + t * 0.05) % 1, 0.8, 0.65);
      const fade = Math.min(1, Bb.life[i] * 2);
      ca[i * 3] = _c.r * fade; ca[i * 3 + 1] = _c.g * fade; ca[i * 3 + 2] = _c.b * fade;
      i++;
    }
    bubbles.count = bn;
    if (bn > 0) { bubbles.instanceMatrix.needsUpdate = true; bubbles.instanceColor.needsUpdate = true; }
  }

  // ═════════════════════════ 4. hands in the water ═════════════════════════
  const hw = [{ under: false, t: 0, last: new V3(), ok: false, sp: 0 }, { under: false, t: 0, last: new V3(), ok: false, sp: 0 }];
  function updateHandWater(dt, hands) {
    const terr = ctx.get('terrain');
    if (!terr || !terr.isWater || terr.waterLevel === undefined) return;
    for (let k = 0; k < hands.length; k++) {
      const h = hands[k], w = hw[k];
      if (!h.active) { w.under = false; w.ok = false; continue; }
      const p = h.pos;
      if (w.ok && dt > 0) { const d = p.distanceTo(w.last) / dt; w.sp += ((d > 30 ? 0 : d) - w.sp) * 0.5; } else w.sp = 0;
      const vy = w.ok && dt > 0 ? (p.y - w.last.y) / dt : 0;
      w.last.copy(p); w.ok = true;
      const wl = terr.waterLevel;
      const under = p.y < wl && p.y > wl - 1.2 && terr.isWater(p.x, p.z);
      w.t -= dt;
      if (under !== w.under) {
        w.under = under;
        if (w.sp > 0.25) {
          const k2 = clamp(w.sp / 3, 0.25, 1.2);
          _v.set(p.x, wl + 0.02, p.z);
          fx.ring(_v, null, 0xbfefff, 0.05, 0.35 + 0.5 * k2, 0.9);
          fx.ring(_v, null, 0xbfefff, 0.04, 0.7 + 0.9 * k2, 1.5, 0.12);
          fx.burst(_v, 0xbfefff, 5 + (k2 * 10 | 0), 1 + 2 * k2, 0.95, 0.6, 0.016);
          if (!under && vy > 1.2) fx.burst(_v, 0xe8fbff, 8, 1.5 + vy * 0.5, 1, 0.8, 0.014); // flick water upward
          sfx('splash', _v, clamp(0.25 + k2 * 0.5, 0, 0.9), under ? 1.15 : 1.35);
          haptic(h, clamp(0.3 + k2 * 0.4, 0, 1), 40);
          ctx.emit('splash', { position: _v.clone(), hand: h.key, speed: w.sp });
          w.t = 0.3;
        }
      } else if (under) {
        if (w.sp > 0.4 && w.t <= 0) { // swishing under water: ripples + fish scatter
          w.t = 0.28;
          _v.set(p.x, wl + 0.02, p.z);
          fx.ring(_v, null, 0xbfefff, 0.05, 0.3 + w.sp * 0.15, 0.9);
          if (Math.random() < 0.5) sfx('bubble', _v, 0.3, 0.8 + Math.random() * 0.4);
          ctx.emit('splash', { position: _v.clone(), hand: h.key, speed: w.sp, underwater: true });
        }
        if (w.sp > 0.3) haptic(h, clamp(w.sp * 0.07, 0.03, 0.25), 20); // water resistance
      }
    }
  }

  function update(dt, t, hands) {
    T += dt;
    updateWand(dt, t);
    updateTargets(dt, t);
    updateBubbles(dt, t, hands);
    updateHandWater(dt, hands);
  }

  return {
    update, wand, bwand, tossOrbs, targets, game, paintStroke, spawnBubble, popBubble, scoreHit, firework,
    stand: TS, dir: tDir, ribbon, bubbleCount: () => bn, ribbonCount: () => rUsed,
    resetScore() { game.score = 0; game.streak = 0; drawBoard(); },
  };
}
