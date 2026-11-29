// Frame QA: drive the Lumen Isle tab in Chromium XR on the Steam Frame over CDP and print a perf report.
// Prereqs: tools/deploy.sh has run; CDP tunnel up:  ssh -f -N -L 9222:127.0.0.1:9222 steamos@frame.local
// Usage: node tools/frame-test.mjs [--query "debug&time=0.9"] [--secs 5] [--out shot.png] [--no-probe]
//                                  [--no-reload] [--json] [--cdp http://127.0.0.1:9222]
// Never navigates someone else's tab: reuses a tab already on http://localhost:8090, else opens a new one.
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf('--' + name); return i >= 0 ? argv[i + 1] : def; };
const flag = (name) => argv.includes('--' + name);
const CDP = opt('cdp', 'http://127.0.0.1:9222');
const ORIGIN = opt('origin', 'http://localhost:8090');
const query = opt('query', 'debug');
const secs = Number(opt('secs', '5'));
const outDir = process.env.LUMEN_QA_DIR ||
  (await import('node:os')).tmpdir();
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const out = opt('out', join(outDir, `frame-${stamp}.png`));
const url = `${ORIGIN}/?${query}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let list;
try { list = await (await fetch(`${CDP}/json/list`)).json(); }
catch (e) { console.error(`Cannot reach CDP at ${CDP} (${e.message}). Is the tunnel up and Chromium XR running?`); process.exit(2); }

let page = list.find((t) => t.type === 'page' && t.url.startsWith(ORIGIN));
let created = false;
if (!page) {
  const r = await fetch(`${CDP}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' });
  page = await r.json(); created = true;
}
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('ws connect failed')); });
let id = 0; const pending = new Map(); const logs = []; const errors = []; const failed = [];
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d.result ?? d); pending.delete(d.id); return; }
  if (d.method === 'Runtime.consoleAPICalled') {
    const text = d.params.args.map((a) => a.value ?? a.description ?? '').join(' ');
    const line = `[${d.params.type}] ${text}`;
    logs.push(line);
    if (d.params.type === 'error' || d.params.type === 'warning' || d.params.type === 'assert') errors.push(line);
  } else if (d.method === 'Runtime.exceptionThrown') {
    const x = d.params.exceptionDetails;
    errors.push(`[exception] ${x.exception?.description ?? x.text} ${x.url ?? ''}:${x.lineNumber ?? ''}`);
  } else if (d.method === 'Log.entryAdded' && (d.params.entry.level === 'error' || d.params.entry.level === 'warning')) {
    errors.push(`[log-${d.params.entry.level}] ${d.params.entry.text} ${d.params.entry.url ?? ''}`);
  } else if (d.method === 'Network.loadingFailed') {
    failed.push(`${d.params.errorText} (${d.params.type})`);
  } else if (d.method === 'Network.responseReceived' && d.params.response.status >= 400) {
    failed.push(`${d.params.response.status} ${d.params.response.url}`);
  }
};
const evalJS = async (expression, awaitPromise = true) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true });
  if (r.exceptionDetails) return { __error: r.exceptionDetails.exception?.description ?? r.exceptionDetails.text };
  return r.result?.value;
};

await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable'); await send('Network.enable');
await send('Page.bringToFront');   // hidden tabs get no rAF -> no frames
const tNav = Date.now();
if (!flag('no-reload')) {
  const cur = await evalJS('location.href', false);
  if (cur !== url) await send('Page.navigate', { url });
  else await send('Page.reload', { ignoreCache: true });
}

// wait for boot (ctx.ready) up to 40 s
let ready = false;
for (let i = 0; i < 160; i++) {
  await sleep(250);
  if (await evalJS('!!(window.__lumen && window.__lumen.ready)', false) === true) { ready = true; break; }
}
const bootMs = Date.now() - tNav;
await sleep(2500); // let shaders compile / first frames settle

const basics = await evalJS(`(async () => {
  const L = window.__lumen, r = L && L.renderer;
  const gl = r && r.getContext();
  const dbg = gl && gl.getExtension('WEBGL_debug_renderer_info');
  let xr = 'no navigator.xr';
  if (navigator.xr) { try { xr = await navigator.xr.isSessionSupported('immersive-vr'); } catch (e) { xr = 'error: ' + e.message; } }
  const size = r ? r.getSize(new L.THREE.Vector2()) : null;
  let lights = 0, shadowLights = 0, meshes = 0, instanced = 0, transparent = 0, maxTex = 0;
  if (L) L.scene.traverse((o) => {
    if (o.isLight) { lights++; if (o.castShadow) shadowLights++; }
    if (o.isMesh || o.isPoints || o.isLine) { meshes++; if (o.isInstancedMesh) instanced++;
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of ms) { if (m && m.transparent) transparent++;
        if (m) for (const k of ['map','emissiveMap','normalMap','alphaMap']) { const t = m[k]; const im = t && t.image; if (im && im.width) maxTex = Math.max(maxTex, im.width, im.height); } } }
  });
  return {
    href: location.href, visibility: document.visibilityState, secure: isSecureContext,
    status: document.getElementById('status')?.textContent ?? null,
    button: document.getElementById('enter')?.textContent ?? null,
    buttonDisabled: document.getElementById('enter')?.disabled ?? null,
    xrSupported: xr,
    gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : null,
    canvas: size ? [size.x, size.y] : null, dpr: devicePixelRatio, pixelRatio: r ? r.getPixelRatio() : null,
    shadowMap: r ? r.shadowMap.enabled : null, lights, shadowLights, meshes, instanced, transparent, maxTex,
    services: L ? ['terrain','sky','player','audio','interact','life'].filter((s) => !L.get(s)) : null,
    hasStats: !!window.__lumenStats,
    heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null,
  };
})()`);

// GPU frequency residency on the Frame (devfreq simple_ondemand scales clock with load): the time-weighted
// average clock while our tab renders vs. while the scene is hidden shows how much GPU headroom the page eats.
const SSH_HOST = process.env.FRAME_HOST || 'steamos@frame.local';
const { execFileSync } = await import('node:child_process');
const readTrans = () => {
  try {
    const txt = execFileSync('ssh', ['-o', 'ConnectTimeout=5', '-o', 'BatchMode=yes', SSH_HOST, 'cat /sys/class/devfreq/3d00000.gpu/trans_stat'], { encoding: 'utf8', timeout: 8000 });
    const m = new Map();
    for (const line of txt.split('\n')) { const r = line.match(/^\*?\s*(\d+):(.*)$/); if (r) { const cols = r[2].trim().split(/\s+/); m.set(Number(r[1]), Number(cols[cols.length - 1])); } }
    return m.size ? m : null;
  } catch { return null; }
};
const gpuWindow = async (fn) => {
  const a = readTrans(); const out = await fn(); const b = readTrans();
  if (!a || !b) return { out, gpu: null };
  let tot = 0, w = 0, atMax = 0; const max = Math.max(...b.keys());
  for (const [f, t] of b) { const d = t - (a.get(f) ?? 0); tot += d; w += d * f; if (f === max) atMax = d; }
  return { out, gpu: tot > 0 ? { avgMHz: Math.round(w / tot / 1e6), pctOfMax: Math.round(w / tot / max * 100), atMaxPct: Math.round(atMax / tot * 100), maxMHz: max / 1e6 } : null };
};

let perf = null, probe = null, gpuScene = null, gpuIdle = null;
if (basics && basics.hasStats) {
  ({ out: perf, gpu: gpuScene } = await gpuWindow(() => evalJS(`window.__lumenStats.sample(${secs})`)));
  if (!flag('no-idle')) {
    await evalJS('window.__lumen.scene.visible = false, 1', false); await sleep(1500);
    ({ gpu: gpuIdle } = await gpuWindow(() => sleep(4000)));
    await evalJS('window.__lumen.scene.visible = true, 1', false); await sleep(500);
  }
  if (!flag('no-probe')) probe = await evalJS(`window.__lumenStats.gpuProbe(2048, 30, 2)`);
} else if (ready) {
  // fallback when debug.js is missing: rAF timing + renderer.info
  perf = await evalJS(`new Promise((res) => { const t = []; let last = 0; const t0 = performance.now();
    const f = (n) => { if (last) t.push(n - last); last = n; if (n - t0 < ${secs * 1000}) requestAnimationFrame(f); else {
      t.sort((a, b) => a - b); const avg = t.reduce((a, b) => a + b, 0) / (t.length || 1); const r = window.__lumen.renderer.info;
      res({ fallback: true, framesInWindow: t.length, frameMs: +avg.toFixed(2), fps: +(1000 / avg).toFixed(1), frameP95: +(t[Math.floor(t.length * .95)] || 0).toFixed(2),
        frameMax: +(t[t.length - 1] || 0).toFixed(2), calls: r.render.calls, tris: r.render.triangles, geometries: r.memory.geometries, textures: r.memory.textures }); } };
    requestAnimationFrame(f); setTimeout(() => res({ fallback: true, note: 'rAF never fired' }), ${secs * 1000 + 4000}); })`);
}

let breakdown = null;
if (flag('breakdown') && basics && basics.hasStats) breakdown = await evalJS(`window.__lumenStats.breakdown(2048, 6, 22)`);

let shotOk = false;
try {
  const shot = await Promise.race([send('Page.captureScreenshot', { format: 'png' }), sleep(10000).then(() => null)]);
  if (shot?.data) { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, Buffer.from(shot.data, 'base64')); shotOk = true; }
} catch {}

const report = { when: new Date().toISOString(), url, tab: created ? 'created' : 'reused', ready, bootMs, basics, perf, probe, breakdown, gpuScene, gpuIdle,
  errors: [...new Set(errors)], failed: [...new Set(failed)], screenshot: shotOk ? out : null };

if (flag('json')) console.log(JSON.stringify(report, null, 1));
else {
  const b = basics || {}, p = perf || {};
  const hud = p.hudCalls || 0;
  const L = [];
  L.push(`== Lumen Isle Frame test  ${report.when} ==`);
  L.push(`url ${url}  (tab ${report.tab}, visibility ${b.visibility})  ready=${ready} boot=${bootMs}ms`);
  L.push(`gpu: ${b.gpu}`);
  L.push(`canvas ${b.canvas} dpr ${b.dpr} pixelRatio ${b.pixelRatio}  secure=${b.secure}  immersive-vr supported=${b.xrSupported}  button="${b.button}"${b.buttonDisabled ? ' (disabled)' : ''}`);
  L.push(`modules: ${(b.status || '(no status text)').split('\n').join(' | ')}`);
  L.push(`missing services: ${b.services && b.services.length ? b.services.join(', ') : 'none'}`);
  L.push(`scene: ${b.meshes} drawables (${b.instanced} instanced, ${b.transparent} transparent mats), ${b.lights} lights (${b.shadowLights} shadow casters), shadowMap=${b.shadowMap}, maxTex=${b.maxTex}, heap=${b.heapMB}MB`);
  if (p.framesInWindow > 0 || p.fallback) {
    L.push(`perf (${secs}s, flat panel): ${p.fps} fps  frame avg ${p.frameMs} / p95 ${p.frameP95} / max ${p.frameMax} ms   JS avg ${p.jsMs ?? '-'} / p95 ${p.jsP95 ?? '-'} ms (render ${p.renderMs ?? '-'})`);
    L.push(`draw calls ${p.calls - hud}${hud ? ' (+1 HUD)' : ''}  [budget 150]   tris ${p.tris}  [budget 400k]   geometries ${p.geometries} textures ${p.textures} programs ${p.programs ?? '-'}`);
  } else L.push(`perf: NO FRAMES (${p.note || p.__error || 'no stats'})`);
  if (gpuScene) L.push(`gpu clock while rendering (flat panel 60 Hz): avg ${gpuScene.avgMHz} MHz = ${gpuScene.pctOfMax}% of max, ${gpuScene.atMaxPct}% of time pinned at ${gpuScene.maxMHz} MHz` +
    (gpuIdle ? `   | scene hidden: avg ${gpuIdle.avgMHz} MHz = ${gpuIdle.pctOfMax}%, ${gpuIdle.atMaxPct}% at max` : ''));
  if (probe) L.push(probe.__error ? `gpu probe error: ${probe.__error}` :
    `gpu probe (sustained, 2x ${probe.size}^2 MSAA4 offscreen + sync): avg ${probe.avgMs} / median ${probe.medianMs} / p95 ${probe.p95Ms} / max ${probe.maxMs} ms; empty-scene floor ${probe.baselineMs} ms => scene cost ~${probe.sceneMs} ms  [90 Hz frame = 11.1 ms]`);
  if (breakdown) {
    if (breakdown.__error) L.push('breakdown error: ' + breakdown.__error);
    else { L.push(`gpu breakdown (hide-one-object deltas; full ${breakdown.fullMs} ms, recheck ${breakdown.recheckMs} ms, ${breakdown.objects} drawables):`);
      for (const r of breakdown.top) L.push(`  ${String(r.ms).padStart(6)} ms  ${String(r.tris).padStart(7)} tris  x${String(r.count).padEnd(5)} ${r.mat}${r.transparent ? ' [transparent]' : ''}${r.side === 2 ? ' [double]' : ''}  ${r.name}`); }
  }
  L.push(`console errors/warnings: ${report.errors.length}`);
  for (const e of report.errors.slice(0, 25)) L.push('  ' + e.slice(0, 400));
  if (report.failed.length) { L.push(`network failures: ${report.failed.length}`); for (const f of report.failed.slice(0, 10)) L.push('  ' + f); }
  L.push(`screenshot: ${report.screenshot ?? 'FAILED'}`);
  console.log(L.join('\n'));
}
ws.close();
process.exit(0);
