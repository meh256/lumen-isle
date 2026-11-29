// world/interact/fx.js — pooled visual effects for the interactions module (OWNER: interactions agent).
// Three InstancedMeshes total (3 draw calls): sparks (additive shards), rings (expanding wave rings),
// glows (soft additive blobs: halos + fake ground light). Zero per-frame allocations.

export function createFx(ctx) {
  const { THREE, scene } = ctx;
  const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _q = new THREE.Quaternion();
  const _c = new THREE.Color(), _head = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
  const QFLAT = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);

  function instanced(geo, mat, n) {
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.renderOrder = 5;
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
    return mesh;
  }
  const addMat = (extra) => new THREE.MeshBasicMaterial(Object.assign({
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false, toneMapped: false,
  }, extra));

  // ───────────────────────── sparks ─────────────────────────
  const PN = 360;
  const sparks = instanced(new THREE.OctahedronGeometry(1, 0), addMat({}), PN);
  sparks.name = 'interact-sparks';
  const P = {
    x: new Float32Array(PN), y: new Float32Array(PN), z: new Float32Array(PN),
    vx: new Float32Array(PN), vy: new Float32Array(PN), vz: new Float32Array(PN),
    life: new Float32Array(PN), max: new Float32Array(PN), size: new Float32Array(PN), grav: new Float32Array(PN),
    r: new Float32Array(PN), g: new Float32Array(PN), b: new Float32Array(PN),
  };
  const PKEYS = Object.keys(P);
  let pn = 0;

  function spark(x, y, z, vx, vy, vz, color, life = 0.7, size = 0.02, grav = 1) {
    if (pn >= PN) return;
    const i = pn++;
    _c.set(color);
    P.x[i] = x; P.y[i] = y; P.z[i] = z; P.vx[i] = vx; P.vy[i] = vy; P.vz[i] = vz;
    P.life[i] = life; P.max[i] = life; P.size[i] = size; P.grav[i] = grav;
    P.r[i] = _c.r * 0.75; P.g[i] = _c.g * 0.75; P.b[i] = _c.b * 0.75;
  }
  // burst of sparks; `up` biases upward (0 = spherical, 1 = fountain)
  function burst(pos, color, count = 10, speed = 1.5, up = 0.5, life = 0.8, size = 0.022, grav = 1) {
    for (let k = 0; k < count; k++) {
      const a = Math.random() * 6.283, u = Math.random() * 2 - 1, s = Math.sqrt(1 - u * u);
      const sp = speed * (0.4 + Math.random() * 0.6);
      spark(pos.x, pos.y, pos.z, Math.cos(a) * s * sp, (u * (1 - up) + up * (0.5 + Math.random() * 0.5)) * sp, Math.sin(a) * s * sp,
        color, life * (0.6 + Math.random() * 0.4), size * (0.6 + Math.random() * 0.8), grav);
    }
  }

  function updateSparks(dt) {
    const ma = sparks.instanceMatrix.array, ca = sparks.instanceColor.array;
    let i = 0;
    while (i < pn) {
      P.life[i] -= dt;
      if (P.life[i] <= 0) { // swap-remove
        pn--;
        if (i !== pn) for (let k = 0; k < PKEYS.length; k++) { const a = P[PKEYS[k]]; a[i] = a[pn]; }
        continue;
      }
      const drag = 1 - Math.min(1, 1.6 * dt);
      P.vy[i] -= 9.81 * P.grav[i] * dt;
      P.vx[i] *= drag; P.vy[i] *= drag; P.vz[i] *= drag;
      P.x[i] += P.vx[i] * dt; P.y[i] += P.vy[i] * dt; P.z[i] += P.vz[i] * dt;
      const f = P.life[i] / P.max[i], s = P.size[i] * (0.25 + 0.75 * f), o = i * 16;
      ma[o] = s; ma[o + 1] = 0; ma[o + 2] = 0; ma[o + 3] = 0;
      ma[o + 4] = 0; ma[o + 5] = s * 1.6; ma[o + 6] = 0; ma[o + 7] = 0;
      ma[o + 8] = 0; ma[o + 9] = 0; ma[o + 10] = s; ma[o + 11] = 0;
      ma[o + 12] = P.x[i]; ma[o + 13] = P.y[i]; ma[o + 14] = P.z[i]; ma[o + 15] = 1;
      const fc = Math.min(1, f * 1.8);
      ca[i * 3] = P.r[i] * fc; ca[i * 3 + 1] = P.g[i] * fc; ca[i * 3 + 2] = P.b[i] * fc;
      i++;
    }
    sparks.count = pn;
    if (pn > 0) { sparks.instanceMatrix.needsUpdate = true; sparks.instanceColor.needsUpdate = true; }
  }

  // ───────────────────────── rings ─────────────────────────
  const RN = 40;
  const rings = instanced(new THREE.RingGeometry(0.93, 1, 48, 1), addMat({ side: THREE.DoubleSide }), RN);
  rings.name = 'interact-rings';
  const R = {
    x: new Float32Array(RN), y: new Float32Array(RN), z: new Float32Array(RN),
    qx: new Float32Array(RN), qy: new Float32Array(RN), qz: new Float32Array(RN), qw: new Float32Array(RN),
    r0: new Float32Array(RN), r1: new Float32Array(RN), life: new Float32Array(RN), max: new Float32Array(RN),
    r: new Float32Array(RN), g: new Float32Array(RN), b: new Float32Array(RN),
  };
  const RKEYS = Object.keys(R);
  let rn = 0;
  // quat: orientation of the ring plane (null = flat on the ground/water). delay: seconds before it appears.
  function ring(pos, quat, color, r0 = 0.1, r1 = 1, life = 1, delay = 0) {
    if (rn >= RN) return;
    const i = rn++, q = quat || QFLAT;
    _c.set(color);
    R.x[i] = pos.x; R.y[i] = pos.y; R.z[i] = pos.z;
    R.qx[i] = q.x; R.qy[i] = q.y; R.qz[i] = q.z; R.qw[i] = q.w;
    R.r0[i] = r0; R.r1[i] = r1; R.life[i] = life + delay; R.max[i] = life;
    R.r[i] = _c.r; R.g[i] = _c.g; R.b[i] = _c.b;
  }
  function updateRings(dt) {
    const ma = rings.instanceMatrix.array, ca = rings.instanceColor.array;
    let i = 0;
    while (i < rn) {
      R.life[i] -= dt;
      if (R.life[i] <= 0) {
        rn--;
        if (i !== rn) for (let k = 0; k < RKEYS.length; k++) { const a = R[RKEYS[k]]; a[i] = a[rn]; }
        continue;
      }
      let f = 1 - R.life[i] / R.max[i]; // <0 while delayed
      let rad = 0.0001, fade = 0;
      if (f >= 0) { const e = 1 - (1 - f) * (1 - f); rad = R.r0[i] + (R.r1[i] - R.r0[i]) * e; fade = (1 - f) * (1 - f); }
      _p.set(R.x[i], R.y[i], R.z[i]); _q.set(R.qx[i], R.qy[i], R.qz[i], R.qw[i]); _s.set(rad, rad, rad);
      _m.compose(_p, _q, _s); _m.toArray(ma, i * 16);
      ca[i * 3] = R.r[i] * fade; ca[i * 3 + 1] = R.g[i] * fade; ca[i * 3 + 2] = R.b[i] * fade;
      i++;
    }
    rings.count = rn;
    if (rn > 0) { rings.instanceMatrix.needsUpdate = true; rings.instanceColor.needsUpdate = true; }
  }

  // ───────────────────────── glows ─────────────────────────
  // Immediate-mode: call glowBegin() each frame, then glow(...) for every blob you want this frame.
  const GN = 64;
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const g2 = cv.getContext('2d');
  const grd = g2.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  grd.addColorStop(0.6, 'rgba(255,255,255,0.12)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g2.fillStyle = grd; g2.fillRect(0, 0, 64, 64);
  const glowTex = new THREE.CanvasTexture(cv);
  const glows = instanced(new THREE.PlaneGeometry(1, 1), addMat({ map: glowTex }), GN);
  glows.name = 'interact-glows';
  glows.renderOrder = 4;
  let gn = 0;
  function glowBegin() {
    gn = 0;
    ctx.camera.getWorldPosition(_head);
  }
  // flat=true lies on the ground (fake light pool); otherwise billboards toward the head.
  function glow(x, y, z, size, color, intensity = 1, flat = false) {
    if (gn >= GN) return;
    const i = gn++;
    _p.set(x, y, z); _s.set(size, size, size);
    if (flat) _q.copy(QFLAT);
    else { _m.lookAt(_head, _p, _up); _q.setFromRotationMatrix(_m); }
    _m.compose(_p, _q, _s); _m.toArray(glows.instanceMatrix.array, i * 16);
    _c.set(color);
    const ca = glows.instanceColor.array;
    ca[i * 3] = _c.r * intensity; ca[i * 3 + 1] = _c.g * intensity; ca[i * 3 + 2] = _c.b * intensity;
  }
  function glowEnd() {
    glows.count = gn;
    if (gn > 0) { glows.instanceMatrix.needsUpdate = true; glows.instanceColor.needsUpdate = true; }
  }

  function update(dt) { updateSparks(dt); updateRings(dt); }

  return { spark, burst, ring, glowBegin, glow, glowEnd, update, QFLAT, counts: () => ({ sparks: pn, rings: rn, glows: gn }) };
}
