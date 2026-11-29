// Evaluated inside the page (via tools/frame-eval.mjs "$(cat tools/smoke.js)"): exercises every contract
// service + event once and reports exceptions, console errors, heap growth and frame-time spikes.
(async () => {
  const L = window.__lumen, out = { errors: [], notes: [] };
  const origErr = console.error; console.error = (...a) => { out.errors.push(a.map((x) => (x && x.stack) ? String(x.stack).split('\n').slice(0, 3).join(' | ') : String(x)).join(' ').slice(0, 300)); origErr.apply(console, a); };
  const T = async (name, fn) => { try { const r = await fn(); if (r !== undefined) out.notes.push(name + ': ' + (typeof r === 'object' ? JSON.stringify(r) : r)); } catch (e) { out.errors.push(name + ' THREW ' + (e && e.message)); } };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const V = (x, y, z) => new L.THREE.Vector3(x, y, z);
  const terrain = L.get('terrain'), sky = L.get('sky'), player = L.get('player'), audio = L.get('audio'), interact = L.get('interact'), life = L.get('life');
  await T('terrain', () => ({ plaza: +terrain.getHeight(0, 0).toFixed(2), spawn: +terrain.getHeight(0, 6).toFixed(2), lagoonIsWater: terrain.isWater(0, -25), plazaIsWater: terrain.isWater(0, 0), waterLevel: terrain.waterLevel, radius: terrain.bounds && terrain.bounds.radius, far: terrain.getHeight(500, 500) }));
  await T('sky', () => ({ t: +sky.timeOfDay().toFixed(3), night: sky.isNight(), sun: sky.sunDirection.toArray().map((v) => +v.toFixed(2)) }));
  await T('player', () => ({ head: player.headPosition().toArray().map((v) => +v.toFixed(2)), controllers: player.controllers.length, rig: L.rig.position.toArray().map((v) => +v.toFixed(2)) }));
  await T('player.haptic', () => { player.haptic('right', 0.5, 20); player.haptic('left', 0.5, 20); });
  await T('audio', () => ({ state: audio.ctx && audio.ctx.state }));
  for (const n of ['grab', 'throw', 'impact', 'splash', 'chime', 'gong', 'step', 'whoosh', 'pickup', 'ui'])
    await T('audio.play ' + n, () => { audio.play(n, { position: V(0, 1, 0), volume: 0.2, pitch: 1 }); audio.play(n); });
  await T('audio.tone', () => { audio.tone(440, { position: V(1, 1, 1), duration: 0.2, type: 'sine' }); audio.tone(220); });
  await T('audio.attach', () => { const o = new L.THREE.Object3D(); L.scene.add(o); const h = audio.attach(o, 'chime'); L.scene.remove(o); if (h && h.stop) h.stop(); });
  await T('interact.addGrabbable', () => { const m = new L.THREE.Mesh(new L.THREE.BoxGeometry(0.1, 0.1, 0.1), new L.THREE.MeshBasicMaterial()); m.position.set(2, 3, 2); L.scene.add(m); interact.addGrabbable(m, {}); window.__smokeMesh = m; });
  await T('life.attractTo', () => { life.attractTo(V(0, 1.5, 0)); });
  for (const [ev, d] of [['note', { index: 3, freq: 440, position: V(6, 1, 0) }], ['splash', { position: V(0, 0, -25) }], ['impact', { object: null, position: V(0, 0, 0), speed: 3 }],
    ['grab', { object: window.__smokeMesh, hand: 'right' }], ['release', { object: window.__smokeMesh, hand: 'right', velocity: V(0, 1, -2) }]])
    await T('emit ' + ev, () => { L.emit(ev, d); });
  await wait(1500);
  // full day sweep: every keyframe region must update without errors; record draw calls / tris per time
  const S = window.__lumenStats; const sweep = {};
  if (sky && sky.setTime) {
    const t0 = sky.timeOfDay();
    for (const t of [0.0, 0.2, 0.25, 0.3, 0.5, 0.7, 0.75, 0.78, 0.85, 0.99]) {
      await T('setTime ' + t, async () => { sky.setTime(t); await wait(700); if (S) sweep[t] = (S.calls - S.hudCalls) + 'dc/' + Math.round(S.tris / 1000) + 'k night=' + sky.isNight(); });
    }
    sky.setTime(t0);
  }
  out.sweep = sweep;
  // teleport round trip
  await T('teleportTo', async () => { const p0 = L.rig.position.clone(); player.teleportTo(V(10, terrain.getHeight(10, 10), 10)); await wait(300); const moved = L.rig.position.distanceTo(p0) > 1; player.teleportTo(p0); return { moved }; });
  // heap churn + frame spikes over 8 s of idle running
  if (performance.memory && S) {
    const h0 = performance.memory.usedJSHeapSize; const r = await S.sample(8); const h1 = performance.memory.usedJSHeapSize;
    out.idle = { heapDeltaKBperSec: Math.round((h1 - h0) / 1024 / 8), fps: r.fps, p95: r.frameP95, max: r.frameMax, jsMs: r.jsMs, jsP95: r.jsP95 };
  }
  console.error = origErr;
  out.errors = [...new Set(out.errors)];
  return out;
})()
