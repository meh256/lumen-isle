// world/debug.js — OWNER: Frame QA agent. See CONTRACT.md.
// With ?debug: a small head-locked perf HUD (canvas texture, refreshed 2x/s) and window.__lumenStats
// for CDP-driven tests (tools/frame-test.mjs). Without ?debug this module does nothing at all.
//
//   ?debug          HUD + stats          ?debug&hud=0   stats only (no HUD mesh / draw call)
//
// window.__lumenStats = {
//   fps, frameMs (avg interval), frameP95, frameMax, jsMs (avg CPU: updaters + render), jsP95, renderMs,
//   calls, tris, lines, points, geometries, textures, programs, xr, frames, hudCalls,
//   sample(seconds) -> Promise<{...same fields measured over exactly that window, plus worst updaters}>
//   gpuProbe(size, frames) -> Promise<{ms...}>  stereo-ish offscreen render forced through the GPU
// }
export async function init(ctx) {
  const { params } = ctx;
  if (!params.has('debug')) return;
  const { THREE, renderer, camera } = ctx;
  const showHud = params.get('hud') !== '0';
  const now = () => performance.now();

  // ---- ring buffers (no per-frame allocation) ----------------------------------------------------
  const N = 512;
  const intervals = new Float32Array(N);
  const jsTimes = new Float32Array(N);
  const renderTimes = new Float32Array(N);
  const scratch = new Float32Array(N);
  let head = 0, count = 0, frames = 0;

  const stats = {
    fps: 0, frameMs: 0, frameP95: 0, frameMax: 0, jsMs: 0, jsP95: 0, renderMs: 0,
    calls: 0, tris: 0, lines: 0, points: 0, geometries: 0, textures: 0, programs: 0,
    xr: false, frames: 0, hudCalls: showHud ? 1 : 0, startedAt: now(),
  };
  window.__lumenStats = stats;

  // ---- frame start: main.js calls clock.getDelta() first thing in the loop -----------------------
  // The first Clock.getDelta() after a render marks the start of the next frame's JS work.
  let frameStart = 0, awaitingStart = true, haveStart = false;
  const origGetDelta = THREE.Clock.prototype.getDelta;
  THREE.Clock.prototype.getDelta = function () {
    if (awaitingStart) { frameStart = now(); awaitingStart = false; haveStart = true; }
    return origGetDelta.call(this);
  };

  // ---- wrap renderer.render: time it, and read renderer.info right after the main pass -----------
  const info = renderer.info;
  const origRender = renderer.render.bind(renderer);
  let lastEnd = 0, inProbe = false;
  renderer.render = function (scene, cam) {
    if (inProbe || scene !== ctx.scene) return origRender(scene, cam);
    const t0 = now();
    origRender(scene, cam);
    const t1 = now();
    stats.calls = info.render.calls; stats.tris = info.render.triangles;
    stats.lines = info.render.lines; stats.points = info.render.points;
    if (lastEnd > 0) {
      intervals[head] = t1 - lastEnd;
      renderTimes[head] = t1 - t0;
      jsTimes[head] = haveStart ? t1 - frameStart : t1 - t0;
      head = (head + 1) % N; if (count < N) count++;
    }
    lastEnd = t1; awaitingStart = true; frames++;
  };

  function summarize(buf, n, out, kAvg, kP95, kMax) {
    if (n <= 0) return;
    let sum = 0, max = 0;
    for (let i = 0; i < n; i++) { const v = buf[(head - 1 - i + N * 2) % N]; scratch[i] = v; sum += v; if (v > max) max = v; }
    const s = scratch.subarray(0, n); s.sort();
    out[kAvg] = sum / n;
    if (kP95) out[kP95] = s[Math.min(n - 1, Math.floor(n * 0.95))];
    if (kMax) out[kMax] = max;
  }
  function refresh(out, n) {
    summarize(intervals, n, out, 'frameMs', 'frameP95', 'frameMax');
    summarize(jsTimes, n, out, 'jsMs', 'jsP95', null);
    summarize(renderTimes, n, out, 'renderMs', null, null);
    out.fps = out.frameMs > 0 ? 1000 / out.frameMs : 0;
    out.geometries = info.memory.geometries; out.textures = info.memory.textures;
    out.programs = info.programs ? info.programs.length : 0;
    out.xr = renderer.xr.isPresenting; out.frames = frames;
    out.calls = stats.calls; out.tris = stats.tris; out.lines = stats.lines; out.points = stats.points;
    return out;
  }

  // Measure over an exact window (CDP: await __lumenStats.sample(5)).
  stats.sample = (seconds = 5) => new Promise((resolve) => {
    const f0 = frames, t0 = now();
    setTimeout(() => {
      const n = Math.min(frames - f0, count, N);
      const out = { seconds: (now() - t0) / 1000, framesInWindow: frames - f0, hudCalls: stats.hudCalls };
      if (n > 0) refresh(out, n); else { out.fps = 0; out.note = 'no frames rendered (tab hidden / display asleep?)'; }
      const r = (v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v);
      for (const k in out) out[k] = r(out[k]);
      resolve(out);
    }, seconds * 1000);
  });

  // GPU cost probe for the flat panel: render the scene `views` times into an offscreen MSAA target of
  // roughly per-eye headset size and force completion with a 1px readPixels. Not identical to XR
  // (no foveation / multiview) but scales with fill-rate + vertex cost on the real Snapdragon GPU.
  stats.gpuProbe = async (size = 2048, nFrames = 30, views = 2, samples = 4) => {
    if (renderer.xr.isPresenting) return { skipped: 'in XR' };
    const rt = new THREE.WebGLRenderTarget(size, size, { samples, depthBuffer: true });
    const px = new Uint8Array(4);
    const times = [];
    const prev = renderer.getRenderTarget();
    const autoReset = info.autoReset;
    let calls = 0, tris = 0;
    const empty = new THREE.Scene();
    const base = [];
    inProbe = true;
    try {
      const WARM = 20; // sustained load so the devfreq governor ramps the GPU up before we measure
      for (let i = 0; i < nFrames + WARM; i++) {
        if (i % 10 === 0) await new Promise((r) => setTimeout(r, 0));
        const t0 = now();
        renderer.setRenderTarget(rt);
        info.autoReset = false; info.reset();
        for (let v = 0; v < views; v++) origRender(ctx.scene, camera);
        calls = info.render.calls; tris = info.render.triangles;
        renderer.readRenderTargetPixels(rt, 0, 0, 1, 1, px);
        renderer.setRenderTarget(prev);
        if (i >= WARM) times.push(now() - t0);
        // baseline: same target + sync with an empty scene (clear + MSAA resolve + readback floor)
        const b0 = now();
        renderer.setRenderTarget(rt);
        for (let v = 0; v < views; v++) origRender(empty, camera);
        renderer.readRenderTargetPixels(rt, 0, 0, 1, 1, px);
        renderer.setRenderTarget(prev);
        if (i >= WARM) base.push(now() - b0);
      }
    } finally {
      inProbe = false; info.autoReset = autoReset; renderer.setRenderTarget(prev); rt.dispose();
    }
    times.sort((a, b) => a - b);
    const avg = times.reduce((a, b) => a + b, 0) / times.length;
    const r = (v) => Math.round(v * 100) / 100;
    base.sort((a, b) => a - b);
    const baseMs = base[base.length >> 1];
    return { size, views, samples, frames: times.length, avgMs: r(avg), baselineMs: r(baseMs),
      sceneMs: r(times[times.length >> 1] - baseMs), medianMs: r(times[times.length >> 1]),
      p95Ms: r(times[Math.floor(times.length * 0.95)]), maxMs: r(times[times.length - 1]), calls, tris };
  };

  // Per-object GPU cost: hide each visible drawable in turn and re-probe. Returns the most expensive
  // objects first: [{ name, type, mat, transparent, count, tris, ms }] (ms = cost removed by hiding it).
  stats.breakdown = async (size = 2048, nFrames = 6, top = 20) => {
    if (renderer.xr.isPresenting) return { skipped: 'in XR' };
    const rt = new THREE.WebGLRenderTarget(size, size, { samples: 4, depthBuffer: true });
    const px = new Uint8Array(4);
    const prev = renderer.getRenderTarget();
    const autoReset = info.autoReset;
    const measure = async () => {
      const t = [];
      for (let i = 0; i < nFrames + 2; i++) {
        if (i === 0) await new Promise((r) => setTimeout(r, 0));
        const t0 = now();
        renderer.setRenderTarget(rt);
        origRender(ctx.scene, camera); origRender(ctx.scene, camera);
        renderer.readRenderTargetPixels(rt, 0, 0, 1, 1, px);
        renderer.setRenderTarget(prev);
        if (i >= 2) t.push(now() - t0);
      }
      t.sort((x, y) => x - y);
      return t[t.length >> 1];
    };
    const objs = [];
    ctx.scene.traverseVisible((o) => { if ((o.isMesh || o.isPoints || o.isLine || o.isSprite) && o !== hud) objs.push(o); });
    const path = (o) => { const parts = []; for (let n = o; n && n !== ctx.scene && parts.length < 4; n = n.parent) parts.unshift(n.name || n.type); return parts.join('/'); };
    const rows = [];
    inProbe = true;
    try {
      const full = await measure();
      for (const o of objs) {
        o.visible = false;
        const ms = await measure();
        o.visible = true;
        const m = Array.isArray(o.material) ? o.material[0] : o.material;
        const geo = o.geometry;
        const n = geo ? (geo.index ? geo.index.count : (geo.attributes.position ? geo.attributes.position.count : 0)) / 3 : 0;
        const count = o.isInstancedMesh ? o.count : 1;
        rows.push({ name: path(o), mat: m ? m.type.replace('Material', '') : '', transparent: !!(m && m.transparent),
          side: m ? m.side : 0, count, tris: Math.round(n * count), ms: Math.round((full - ms) * 100) / 100 });
      }
      const again = await measure();
      rows.sort((x, y) => y.ms - x.ms);
      return { fullMs: Math.round(full * 100) / 100, recheckMs: Math.round(again * 100) / 100, objects: objs.length, top: rows.slice(0, top) };
    } finally {
      inProbe = false; info.autoReset = autoReset; renderer.setRenderTarget(prev); rt.dispose();
    }
  };

  // ---- HUD ---------------------------------------------------------------------------------------
  let canvas, g, tex, hud;
  if (showHud) {
    canvas = document.createElement('canvas');
    canvas.width = 256; canvas.height = 128;
    g = canvas.getContext('2d');
    tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
    const mat = new THREE.MeshBasicMaterial({
      map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false,
    });
    hud = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.12), mat);
    hud.name = 'debug-hud';
    hud.position.set(-0.22, -0.2, -0.8);   // lower-left of view, 0.8 m away (comfortable in VR)
    hud.rotation.set(-0.2, 0.25, 0);
    hud.renderOrder = 9999; hud.frustumCulled = false;
    hud.raycast = () => {};                 // never block interaction rays
    camera.add(hud);
  }

  const BUDGET_CALLS = 150, BUDGET_TRIS = 400000;
  function draw() {
    const xr = stats.xr;
    const target = xr ? 90 : 60;
    g.clearRect(0, 0, 256, 128);
    g.fillStyle = 'rgba(8,12,24,0.72)'; g.fillRect(0, 0, 256, 128);
    g.font = 'bold 30px monospace'; g.textBaseline = 'top';
    g.fillStyle = stats.fps >= target * 0.95 ? '#7dff9a' : stats.fps >= target * 0.75 ? '#ffd866' : '#ff6b6b';
    g.fillText(stats.fps.toFixed(0) + ' fps', 8, 6);
    g.font = '14px monospace'; g.fillStyle = '#cfe3ff';
    g.fillText((xr ? 'XR ' : '2D ') + stats.frameMs.toFixed(1) + '/' + stats.frameP95.toFixed(1), 150, 6);
    g.fillText('ms avg/p95', 150, 22);
    g.font = '18px monospace';
    const calls = stats.calls - (xr ? 2 : 1) * stats.hudCalls;
    g.fillStyle = calls > BUDGET_CALLS * (xr ? 2 : 1) ? '#ff6b6b' : '#cfe3ff';
    g.fillText('draws ' + calls, 8, 44);
    g.fillStyle = stats.tris > BUDGET_TRIS * (xr ? 2 : 1) ? '#ff6b6b' : '#cfe3ff';
    g.fillText('tris ' + (stats.tris / 1000).toFixed(0) + 'k', 150, 44);
    g.fillStyle = stats.jsMs > 6 ? '#ff6b6b' : stats.jsMs > 3.5 ? '#ffd866' : '#cfe3ff';
    g.fillText('js ' + stats.jsMs.toFixed(1) + 'ms  p95 ' + stats.jsP95.toFixed(1), 8, 70);
    g.fillStyle = '#8fa3c4'; g.font = '15px monospace';
    g.fillText('geo ' + stats.geometries + ' tex ' + stats.textures + ' prg ' + stats.programs, 8, 100);
    tex.needsUpdate = true;
  }

  let acc = 0;
  ctx.onUpdate((dt) => {
    acc += dt;
    if (acc < 0.5) return;
    acc = 0;
    refresh(stats, Math.min(count, 120));
    if (showHud) draw();
  });
}
