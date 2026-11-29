// world/interact/physics.js — tiny custom rigid-ish body sim (OWNER: interactions agent). No libraries.
// Shapes: 'sphere' and 'box' (cubes, yaw-only when settled so they stack). Terrain via terrain.getHeight,
// water via terrain.isWater/waterLevel (buoyancy, drag, stone skipping), static yawed boxes (instruments,
// pedestals), sphere-sphere / sphere-box / box-box contacts, sleeping. Zero per-frame allocations.

const G = 9.81;

export function createPhysics(ctx, hooks = {}) {
  const { THREE } = ctx;
  const bodies = [], statics = [];
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _n = new THREE.Vector3();
  const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _qi = new THREE.Quaternion();
  const UP = new THREE.Vector3(0, 1, 0);
  let terrain = null;

  const height = (x, z) => {
    if (!terrain || !terrain.getHeight) return 0;
    const h = terrain.getHeight(x, z);
    return (h === h && h > -1e4 && h < 1e4) ? h + (hooks.floorLift ? hooks.floorLift(x, z, terrain) : 0) : -1e5;
  };
  const isWater = (x, z) => !!(terrain && terrain.isWater && terrain.isWater(x, z));

  function addBody(mesh, o = {}) {
    const shape = o.shape || 'sphere';
    const radius = o.radius ?? 0.1;
    const b = {
      mesh, pos: mesh.position, quat: mesh.quaternion,
      vel: new THREE.Vector3(), angVel: new THREE.Vector3(),
      shape, radius, half: o.half ?? radius,
      foot: o.foot ?? (shape === 'box' ? (o.half ?? radius) : radius), // centre → underside distance when resting
      invMass: 1 / (o.mass ?? 1), restitution: o.restitution ?? 0.45,
      rollDamp: o.rollDamp ?? (shape === 'box' ? 9 : 1.1),
      density: o.density ?? 0.5, gravity: o.gravity ?? 1, airDrag: o.airDrag ?? 0,
      settle: o.settle || (shape === 'box' ? 'box' : 'none'),
      skipper: !!o.skipper, skips: 0,
      asleep: o.asleep ?? true, held: null, grounded: false, supported: false, support: null,
      inWater: false, still: 0, tilt: 0, lastImpact: 0, airTime: 0, stackT: -9,
      home: (o.home || mesh.position).clone(), homeQuat: mesh.quaternion.clone(),
      grabbable: o.grabbable ?? true, kind: o.kind || 'thing', user: o,
    };
    b.bound = shape === 'box' ? b.half * 1.75 : radius;
    bodies.push(b);
    return b;
  }

  // Static yawed box. axis u = local X in world XZ (unit), local Z is perpendicular. half extents hx, hy, hz.
  function addStatic(o) {
    const yaw = o.yaw || 0;
    const s = {
      x: o.x, y: o.y, z: o.z, ux: Math.cos(yaw), uz: -Math.sin(yaw), // local X axis in world
      hx: o.hx, hy: o.hy, hz: o.hz, round: !!o.round, // round: disc in local YZ plane (gong)
      restitution: o.restitution ?? 0.4, onHit: o.onHit || null, onStrike: o.onStrike || null,
      mask: 0, bound: Math.hypot(o.hx, o.hy, o.hz), user: o,
    };
    statics.push(s);
    return s;
  }

  function wake(b) {
    b.still = 0;
    if (!b.asleep) return;
    b.asleep = false;
    // anything resting on top of it must wake too (cascades up a tower)
    for (let i = 0; i < bodies.length; i++) {
      const o = bodies[i];
      if (!o.asleep || o.frozen || o.pos.y < b.pos.y + 0.03) continue;
      const r = b.bound + o.bound + 0.05;
      if (o.pos.distanceToSquared(b.pos) < r * r) wake(o);
    }
  }
  function wakeNear(p, r) {
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      if (b.asleep && b.pos.distanceToSquared(p) < r * r) wake(b);
    }
  }

  // Closest-point test of a sphere against a static box. Writes the world normal into _n; returns penetration (<=0: none).
  function sphereVsStatic(s, px, py, pz, r) {
    const dx = px - s.x, dy = py - s.y, dz = pz - s.z;
    const lx = dx * s.ux + dz * s.uz, lz = -dx * s.uz + dz * s.ux;
    let cx = Math.max(-s.hx, Math.min(s.hx, lx)), cy = Math.max(-s.hy, Math.min(s.hy, dy)), cz = Math.max(-s.hz, Math.min(s.hz, lz));
    if (s.round) { // clamp to a disc in local YZ
      const rr = Math.hypot(cy, cz);
      if (rr > s.hz) { cy *= s.hz / rr; cz *= s.hz / rr; }
    }
    let ex = lx - cx, ey = dy - cy, ez = lz - cz;
    let d = Math.sqrt(ex * ex + ey * ey + ez * ez), pen;
    if (d > r) return 0;
    if (d < 1e-5) { // centre inside: push out through the nearest face
      const ox = s.hx - Math.abs(lx), oy = s.hy - Math.abs(dy), oz = s.hz - Math.abs(lz);
      if (oy <= ox && oy <= oz) { ex = 0; ey = dy >= 0 ? 1 : -1; ez = 0; pen = oy + r; }
      else if (ox <= oz) { ex = lx >= 0 ? 1 : -1; ey = 0; ez = 0; pen = ox + r; }
      else { ex = 0; ey = 0; ez = lz >= 0 ? 1 : -1; pen = oz + r; }
    } else { ex /= d; ey /= d; ez /= d; pen = r - d; }
    _n.set(ex * s.ux - ez * s.uz, ey, ex * s.uz + ez * s.ux);
    return pen;
  }

  const yawOf = (b) => { // yaw (mod 90° is all that matters for cubes) of a roughly upright box
    _a.set(1, 0, 0).applyQuaternion(b.quat);
    if (Math.abs(_a.y) > 0.7) _a.set(0, 0, 1).applyQuaternion(b.quat);
    return Math.atan2(_a.x, _a.z);
  };

  function integrate(b, h, t) {
    const pos = b.pos, vel = b.vel;
    b.grounded = false;
    vel.y -= G * b.gravity * h;
    if (b.airDrag) vel.multiplyScalar(1 - Math.min(1, b.airDrag * h));
    pos.x += vel.x * h; pos.y += vel.y * h; pos.z += vel.z * h;

    // ── water ──
    const wl = terrain ? terrain.waterLevel : undefined;
    let inW = false;
    if (wl !== undefined && pos.y - b.foot < wl && isWater(pos.x, pos.z)) {
      inW = true;
      if (!b.inWater) {
        const sp = vel.length(), hs = Math.hypot(vel.x, vel.z);
        let flat = 0;
        if (b.skipper) { _a.set(0, 1, 0).applyQuaternion(b.quat); flat = Math.abs(_a.y); }
        if (b.skipper && vel.y < 0 && hs > 2.3 && -vel.y < hs * 1.6 + 1.5 && flat > 0.5 && b.skips < 16) {
          pos.y = wl + b.foot + 0.001;
          vel.y = Math.max(0.8, Math.min(1.9, -vel.y * 0.42));
          vel.x *= 0.86; vel.z *= 0.86;
          b.skips++;
          inW = false;
          hooks.skip && hooks.skip(b, sp);
        } else if (sp > 0.7) hooks.splash && hooks.splash(b, sp);
      }
      if (inW) {
        const depth = Math.max(0, Math.min(1, (wl - (pos.y - b.foot)) / (2 * b.foot)));
        vel.y += G * b.gravity * depth / b.density * h;
        const d = 1 - Math.min(1, (2.2 + 2.5 * depth) * h);
        vel.multiplyScalar(d); b.angVel.multiplyScalar(d);
      }
    }
    b.inWater = inW;

    // ── terrain ──
    const gh = height(pos.x, pos.z);
    const pen = gh + b.foot - pos.y;
    if (pen > 0 && gh > -1e4) {
      const e = 0.2;
      const hx0 = height(pos.x - e, pos.z), hx1 = height(pos.x + e, pos.z), hz0 = height(pos.x, pos.z - e), hz1 = height(pos.x, pos.z + e);
      if (hx0 < -1e4 || hx1 < -1e4 || hz0 < -1e4 || hz1 < -1e4) _n.set(0, 1, 0);
      else _n.set(hx0 - hx1, 2 * e, hz0 - hz1).normalize();
      if (b.shape === 'box' && _n.y > 0.9) _n.set(0, 1, 0); // blocks sit still on gentle slopes
      pos.y += pen;
      const vn = vel.dot(_n);
      if (vn < 0) {
        const rest = -vn > 1.0 ? b.restitution : 0;
        vel.addScaledVector(_n, -(1 + rest) * vn);
        if (-vn > 1.0) {
          vel.multiplyScalar(0.94);
          if (t - b.lastImpact > 0.08) { b.lastImpact = t; hooks.impact && hooks.impact(b, -vn, _n); }
        }
      }
      vel.multiplyScalar(Math.max(0, 1 - b.rollDamp * h));
      if (b.settle !== 'none' && _n.y > 0.8 && vel.lengthSq() < 0.06) vel.set(0, 0, 0); // static friction for flat things
      b.grounded = true;
      if (b.skipper) b.skips = 0;
    }

    // ── orientation ──
    const resting = b.grounded || b.supported;
    if (b.settle === 'none') {
      if (resting) { // rolling without slipping
        const sp = Math.hypot(vel.x, vel.z);
        if (sp > 1e-3) { _a.set(vel.z / sp, 0, -vel.x / sp); _q.setFromAxisAngle(_a, sp / b.radius * h); b.quat.premultiply(_q); }
      } else spin(b, h);
      b.tilt = 0;
    } else if (resting) {
      b.angVel.multiplyScalar(Math.max(0, 1 - 12 * h));
      spin(b, h);
      // settle: bring the most-vertical local axis onto world up
      _a.set(0, 1, 0).applyQuaternion(b.quat);
      if (b.settle === 'box') {
        _b.set(1, 0, 0).applyQuaternion(b.quat); if (Math.abs(_b.y) > Math.abs(_a.y)) _a.copy(_b);
        _b.set(0, 0, 1).applyQuaternion(b.quat); if (Math.abs(_b.y) > Math.abs(_a.y)) _a.copy(_b);
      }
      if (_a.y < 0) _a.negate();
      b.tilt = 1 - _a.y;
      if (b.tilt > 1e-5) {
        _q.setFromUnitVectors(_a, UP);
        _q2.identity().slerp(_q, Math.min(1, 14 * h));
        b.quat.premultiply(_q2);
      }
      if (b.shape === 'box' && b.support && b.support.shape === 'box' && b.tilt < 0.02) { // align yaw with the block below
        let d = yawOf(b.support) - yawOf(b);
        const q = Math.PI / 2;
        d -= Math.round(d / q) * q;
        if (Math.abs(d) > 1e-4) { _q.setFromAxisAngle(UP, d * Math.min(1, 10 * h)); b.quat.premultiply(_q); }
      }
    } else spin(b, h);
    b.quat.normalize();
  }

  function spin(b, h) {
    const w = b.angVel.length();
    if (w > 1e-3) { _a.copy(b.angVel).multiplyScalar(1 / w); _q.setFromAxisAngle(_a, w * h); b.quat.premultiply(_q); }
  }

  // Generic contact. Normal (nx,ny,nz) points from A to B. lockA/lockB make a side immovable.
  function resolve(A, B, nx, ny, nz, pen, lockA, lockB) {
    let wA = (A.held || lockA) ? 0 : A.invMass, wB = (B.held || lockB) ? 0 : B.invMass;
    const vn = (B.vel.x - A.vel.x) * nx + (B.vel.y - A.vel.y) * ny + (B.vel.z - A.vel.z) * nz;
    if (A.asleep && !A.held) { if (vn < -0.35 || B.held) wake(A); else wA = 0; }
    if (B.asleep && !B.held) { if (vn < -0.35 || A.held) wake(B); else wB = 0; }
    const w = wA + wB;
    if (w === 0) return 0;
    const ka = pen * wA / w, kb = pen * wB / w;
    A.pos.x -= nx * ka; A.pos.y -= ny * ka; A.pos.z -= nz * ka;
    B.pos.x += nx * kb; B.pos.y += ny * kb; B.pos.z += nz * kb;
    if (vn < 0) {
      const e = -vn > 1 ? Math.min(A.restitution, B.restitution) : 0;
      const j = -(1 + e) * vn / w;
      A.vel.x -= nx * j * wA; A.vel.y -= ny * j * wA; A.vel.z -= nz * j * wA;
      B.vel.x += nx * j * wB; B.vel.y += ny * j * wB; B.vel.z += nz * j * wB;
      return -vn;
    }
    return 0;
  }

  function pair(A, B, h, t) {
    const dx = B.pos.x - A.pos.x, dy = B.pos.y - A.pos.y, dz = B.pos.z - A.pos.z;
    const rs = A.bound + B.bound;
    if (dx * dx + dy * dy + dz * dz > rs * rs) return;
    let hit = 0;
    if (A.shape === 'sphere' && B.shape === 'sphere') {
      const r = A.radius + B.radius, d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= r * r) return;
      const d = Math.sqrt(d2) || 1e-4;
      const ny = dy / d;
      hit = resolve(A, B, dx / d, ny, dz / d, r - d, false, false);
      if (ny > 0.6 && (A.grounded || A.supported || A.asleep)) B.supported = true;
      if (ny < -0.6 && (B.grounded || B.supported || B.asleep)) A.supported = true;
    } else if (A.shape === 'box' && B.shape === 'box') {
      // Work in B's yaw frame: e1 = (s, c), e2 = (c, -s) in world (x, z).
      const yaw = yawOf(B), c = Math.cos(yaw), s = Math.sin(yaw);
      const l1 = -dx * s - dz * c, l2 = -dx * c + dz * s; // A relative to B
      const hs = A.half + B.half;
      const o1 = hs - Math.abs(l1), oy = hs - Math.abs(dy), o2 = hs - Math.abs(l2);
      if (o1 <= 0 || oy <= 0 || o2 <= 0) return;
      if (oy <= o1 && oy <= o2) {
        const U = dy < 0 ? A : B, L = dy < 0 ? B : A; // upper / lower
        if (U.held) return;
        const firm = L.grounded || L.supported || L.asleep || L.held;
        const rel = U.vel.y - L.vel.y;
        if (firm) U.pos.y = L.pos.y + hs; else { U.pos.y += oy * 0.5; L.pos.y -= oy * 0.5; }
        if (rel < 0) {
          hit = -rel;
          if (firm) U.vel.y = L.vel.y + (hit > 1.5 ? hit * 0.12 : 0);
          else { const m = (U.vel.y + L.vel.y) * 0.5; U.vel.y = m; L.vel.y = m; }
          if (U.asleep) wake(U);
        }
        const fresh = !(U.support === L && t - U.stackT < 0.25);
        U.supported = true; U.support = L; U.stackT = t;
        if (fresh && hit > 0.25) hooks.stack && hooks.stack(U, L, hit);
        const k = Math.min(1, 12 * h);
        U.vel.x += (L.vel.x - U.vel.x) * k; U.vel.z += (L.vel.z - U.vel.z) * k;
        // overhang: centre of mass past the edge -> slide off
        const u1 = U === A ? l1 : -l1, u2 = U === A ? l2 : -l2;
        const lim = L.half * 0.98;
        if (Math.abs(u1) > lim || Math.abs(u2) > lim) {
          const p1 = Math.abs(u1) > lim ? Math.sign(u1) : 0, p2 = Math.abs(u2) > lim ? Math.sign(u2) : 0;
          const wx = p1 * s + p2 * c, wz = p1 * c - p2 * s;
          U.vel.x += wx * 4 * h; U.vel.z += wz * 4 * h;
          U.angVel.set(wz, 0, -wx).multiplyScalar(2.5);
          U.supported = false; wake(U);
        }
        if (hit > 1.0 && t - U.lastImpact > 0.08) { U.lastImpact = t; hooks.hit && hooks.hit(U, L, hit); }
        return;
      }
      // side contact: normal from A to B
      let n1 = 0, n2 = 0, pen;
      if (o1 <= o2) { n1 = l1 > 0 ? -1 : 1; pen = o1; } else { n2 = l2 > 0 ? -1 : 1; pen = o2; }
      hit = resolve(A, B, n1 * s + n2 * c, 0, n1 * c - n2 * s, pen, false, false);
    } else {
      const S = A.shape === 'sphere' ? A : B, X = A.shape === 'sphere' ? B : A;
      const yaw = yawOf(X), c = Math.cos(yaw), s = Math.sin(yaw);
      const sx = S.pos.x - X.pos.x, sy = S.pos.y - X.pos.y, sz = S.pos.z - X.pos.z;
      const l1 = sx * s + sz * c, l2 = sx * c - sz * s;
      const hf = X.half;
      const c1 = Math.max(-hf, Math.min(hf, l1)), cy = Math.max(-hf, Math.min(hf, sy)), c2 = Math.max(-hf, Math.min(hf, l2));
      let e1 = l1 - c1, ey = sy - cy, e2 = l2 - c2;
      const d = Math.sqrt(e1 * e1 + ey * ey + e2 * e2);
      if (d > S.radius) return;
      let pen;
      if (d < 1e-5) { e1 = 0; ey = 1; e2 = 0; pen = hf - sy + S.radius; } else { e1 /= d; ey /= d; e2 /= d; pen = S.radius - d; }
      hit = resolve(X, S, e1 * s + e2 * c, ey, e1 * c - e2 * s, pen, false, false); // normal X -> S
      if (ey > 0.6 && (X.grounded || X.supported || X.asleep)) S.supported = true;
    }
    if (hit > 0.9) {
      const tt = Math.max(A.lastImpact, B.lastImpact);
      if (t - tt > 0.08) { A.lastImpact = B.lastImpact = t; hooks.hit && hooks.hit(A, B, hit); }
    }
  }

  function vsStatics(b, t) {
    const r = b.shape === 'box' ? b.half * 1.15 : b.radius;
    for (let i = 0; i < statics.length; i++) {
      const s = statics[i];
      const dx = b.pos.x - s.x, dy = b.pos.y - s.y, dz = b.pos.z - s.z, rr = s.bound + r;
      if (dx * dx + dy * dy + dz * dz > rr * rr) continue;
      const pen = sphereVsStatic(s, b.pos.x, b.pos.y, b.pos.z, r);
      if (pen <= 0) continue;
      b.pos.addScaledVector(_n, pen);
      const vn = b.vel.dot(_n);
      if (vn < 0) {
        const e = -vn > 0.8 ? Math.min(b.restitution, s.restitution) : 0;
        b.vel.addScaledVector(_n, -(1 + e) * vn);
        if (-vn > 0.5 && s.onHit && t - b.lastImpact > 0.08) { b.lastImpact = t; s.onHit(b, -vn, s); }
        else if (-vn > 1.0 && t - b.lastImpact > 0.08) { b.lastImpact = t; hooks.impact && hooks.impact(b, -vn, _n); }
      }
      if (_n.y > 0.6) { b.supported = true; b.vel.multiplyScalar(0.985); }
    }
  }

  let time = 0;
  function step(dt) {
    terrain = ctx.get('terrain') || null;
    const n = Math.max(1, Math.min(5, Math.ceil(dt * 90 - 0.05)));
    const h = dt / n;
    for (let s = 0; s < n; s++) {
      time += h;
      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i];
        if (!b.held && !b.asleep && !b.frozen) integrate(b, h, time);
      }
      for (let i = 0; i < bodies.length; i++) { const b = bodies[i]; if (!b.asleep) { b.supported = false; } }
      for (let i = 0; i < bodies.length; i++) {
        const A = bodies[i];
        if (A.frozen) continue;
        const aActive = !A.asleep || A.held;
        for (let j = i + 1; j < bodies.length; j++) {
          const B = bodies[j];
          if (B.frozen) continue;
          if (!aActive && B.asleep && !B.held) continue;
          if (A.held && B.held) continue;
          pair(A, B, h, time);
        }
      }
      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i];
        if (b.held || b.asleep || b.frozen) continue;
        vsStatics(b, time);
        if (!b.supported) b.support = null;
        // sleep
        const rest = b.grounded || b.supported;
        if (rest) b.airTime = 0; else b.airTime += h;
        if (rest && b.vel.lengthSq() < 0.012 && b.tilt < 0.002 && b.gravity > 0) {
          b.still += h;
          if (b.still > 0.45) { b.asleep = true; b.vel.set(0, 0, 0); b.angVel.set(0, 0, 0); }
        } else b.still = 0;
        if (b.pos.y < -80 || b.pos.y > 400 || b.pos.x !== b.pos.x) hooks.lost && hooks.lost(b);
      }
    }
  }

  return { bodies, statics, addBody, addStatic, step, wake, wakeNear, sphereVsStatic, normal: _n, time: () => time };
}
