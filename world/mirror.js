// world/mirror.js — spectator mirror.
// Headset (in XR): ~30x/s POSTs head pose, controller poses, time of day and physics-body poses to a relay at
//   http://localhost:8091/pose (the Mac relay, reached through `ssh -R 8091:...`). Costs only a tiny JSON post.
// Spectator (?spectate on the Mac): subscribes to http://localhost:8091/stream (SSE) and renders the same world from
//   the headset's viewpoint. Keys: T = toggle first-person / over-the-shoulder view, F = fullscreen.
const RELAY = 'http://localhost:8091';
// A spectator page served by the relay itself (http://<mac-ip>:8091/?spectate) talks to it same-origin.
const SPECTATE_RELAY = location.port === '8091' ? location.origin : RELAY;

export async function init(ctx) {
  const { THREE, params } = ctx;
  if (params.has('spectate')) return initSpectator(ctx);
  // Only mirror when served locally on the headset (or forced with ?mirror=1) — never from the public site.
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  if (params.get('mirror') === '0' || (!local && params.get('mirror') !== '1')) return;

  const camPos = new THREE.Vector3(), camQuat = new THREE.Quaternion(), v = new THREE.Vector3(), q = new THREE.Quaternion();
  let last = 0, inFlight = false, failures = 0;
  const r3 = (n) => Math.round(n * 1000) / 1000;
  ctx.onUpdate((dt, t) => {
    if (!ctx.isXR() || inFlight || failures > 20 || t - last < 0.033) return;
    last = t;
    ctx.camera.getWorldPosition(camPos); ctx.camera.getWorldQuaternion(camQuat);
    const msg = { c: [r3(camPos.x), r3(camPos.y), r3(camPos.z), r3(camQuat.x), r3(camQuat.y), r3(camQuat.z), r3(camQuat.w)] };
    const sky = ctx.get('sky'); if (sky) msg.tod = r3(sky.timeOfDay());
    const player = ctx.get('player');
    if (player?.controllers) {
      msg.h = player.controllers.map((c) => {
        if (!c?.grip || c.connected === false) return null;
        c.grip.getWorldPosition(v); c.grip.getWorldQuaternion(q);
        return [r3(v.x), r3(v.y), r3(v.z), r3(q.x), r3(q.y), r3(q.z), r3(q.w)];
      });
    }
    const bodies = ctx.get('interact')?.bodies;
    if (bodies) msg.b = bodies.map((b) => [r3(b.pos.x), r3(b.pos.y), r3(b.pos.z), r3(b.quat.x), r3(b.quat.y), r3(b.quat.z), r3(b.quat.w)]);
    inFlight = true;
    fetch(RELAY + '/pose', { method: 'POST', body: JSON.stringify(msg), headers: { 'Content-Type': 'text/plain' } })
      .then(() => { failures = 0; }).catch(() => { failures++; })
      .finally(() => { inFlight = false; });
  });
  // retry the relay every 10 s if it was down
  setInterval(() => { if (failures > 20) failures = 10; }, 10000);
}

function initSpectator(ctx) {
  const { THREE, camera, rig } = ctx;
  document.getElementById('overlay')?.classList.add('shot');
  camera.fov = 90; camera.updateProjectionMatrix();

  const label = document.createElement('div');
  label.style.cssText = 'position:fixed;right:14px;top:10px;z-index:20;color:#fff;font:600 14px system-ui;background:rgba(0,0,0,.45);padding:6px 12px;border-radius:999px;pointer-events:none';
  label.textContent = '● Waiting for headset…';
  document.body.appendChild(label);

  // simple hand markers + an avatar head for over-the-shoulder view
  const handMat = new THREE.MeshBasicMaterial({ color: 0x9fe8ff });
  const hands = [0, 1].map(() => {
    const m = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.12, 10).rotateX(-Math.PI / 2), handMat);
    m.visible = false; ctx.scene.add(m); return m;
  });
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffd9a0 }));
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.08, 0.06), new THREE.MeshBasicMaterial({ color: 0x222233 }));
  visor.position.set(0, 0.01, -0.1); head.add(visor); head.visible = false; ctx.scene.add(head);

  const target = { pos: new THREE.Vector3(0, 1.6, 6), quat: new THREE.Quaternion(), has: false };
  let latest = null, lastMsg = 0, thirdPerson = false;
  const es = new EventSource(SPECTATE_RELAY + '/stream');
  es.onmessage = (e) => { try { latest = JSON.parse(e.data); lastMsg = performance.now(); } catch {} };

  addEventListener('keydown', (e) => {
    if (e.key === 't' || e.key === 'T') thirdPerson = !thirdPerson;
    if (e.key === 'f' || e.key === 'F') document.documentElement.requestFullscreen?.();
  });

  const pos = new THREE.Vector3(0, 1.6, 6), quat = new THREE.Quaternion(), back = new THREE.Vector3();
  ctx.onUpdate((dt) => {
    const live = performance.now() - lastMsg < 1500;
    label.textContent = live ? `● LIVE from headset${thirdPerson ? ' · over-the-shoulder' : ''}  (T: view, F: fullscreen)` : '● Waiting for headset…';
    label.style.color = live ? '#ff6b6b' : '#ccc';
    if (latest) {
      const c = latest.c;
      target.pos.set(c[0], c[1], c[2]); target.quat.set(c[3], c[4], c[5], c[6]); target.has = true;
      if (latest.tod != null) {
        const sky = ctx.get('sky');
        if (sky) { const d = Math.abs(sky.timeOfDay() - latest.tod); if (Math.min(d, 1 - d) > 0.01) sky.setTime(latest.tod); }
      }
      const bodies = ctx.get('interact')?.bodies;
      if (bodies && latest.b) {
        for (let i = 0; i < bodies.length && i < latest.b.length; i++) {
          const b = bodies[i], s = latest.b[i];
          b.pos.set(s[0], s[1], s[2]); b.quat.set(s[3], s[4], s[5], s[6]);
          b.vel.set(0, 0, 0); b.angVel?.set(0, 0, 0); b.asleep = true;
        }
      }
      (latest.h || []).forEach((h, i) => {
        if (!hands[i]) return;
        hands[i].visible = !!h;
        if (h) { hands[i].position.set(h[0], h[1], h[2]); hands[i].quaternion.set(h[3], h[4], h[5], h[6]); }
      });
    }
    if (!target.has) return;
    // smooth (pose arrives at ~30 Hz, we render at display rate)
    const k = 1 - Math.exp(-dt * 18);
    pos.lerp(target.pos, k); quat.slerp(target.quat, k);
    rig.position.set(0, 0, 0); rig.quaternion.identity();
    head.position.copy(pos); head.quaternion.copy(quat); head.visible = thirdPerson;
    if (thirdPerson) {
      back.set(0.35, 0.45, 1.6).applyQuaternion(quat);
      camera.position.copy(pos).add(back);
      camera.lookAt(pos.x, pos.y - 0.1, pos.z);
    } else {
      camera.position.copy(pos); camera.quaternion.copy(quat);
    }
  });
}
