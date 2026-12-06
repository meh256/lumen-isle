// Lumen Isle — core bootstrap. OWNER: core agent. See CONTRACT.md.
import * as THREE from 'three';

const status = document.getElementById('status');
const overlay = document.getElementById('overlay');
const hint = document.getElementById('hint');
const bar = document.querySelector('#bar i');
const btn = document.getElementById('enter');
const params = new URLSearchParams(location.search);
const log = (...a) => { console.log('[lumen]', ...a); };
const num = (key, def) => { const v = parseFloat(params.get(key)); return Number.isFinite(v) ? v : def; };
if (params.has('cam')) overlay.classList.add('shot'); // screenshot mode: no DOM chrome over the canvas

// Steam Frame: MSAA, framebuffer scale 0.9 and dynamic viewport scaling (some combination) gave a blank headset view.
// Safe defaults: aa off, scale 1, dyn off. Opt back in with ?aa=1, ?scale=0.9, ?dyn=1.
const renderer = new THREE.WebGLRenderer({ antialias: params.get('aa') === '1', powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
// XR perf knobs (must be set before the session starts): ?scale=0.9 render-target scale, ?foveation=0..1
// Default 0.9: QA measured the Frame's GPU as fill-bound right at the 90 Hz line at 1.0 (see QA.md, run t5).
renderer.xr.setFramebufferScaleFactor(Math.min(1.5, Math.max(0.5, num('scale', 1))));
renderer.xr.setFoveation?.(Math.min(1, Math.max(0, num('foveation', 1))));
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.05, 2000);
camera.position.set(0, 1.6, 0);
// The player rig: move THIS to move the player (camera is its child; XR pose is applied to camera).
const rig = new THREE.Group();
rig.name = 'rig';
rig.add(camera);
scene.add(rig);

const updaters = [];
const services = {};
const events = new EventTarget();

const ctx = {
  THREE, scene, camera, rig, renderer, events, params,
  isXR: () => renderer.xr.isPresenting,
  // register per-frame callback: fn(dt, t, frame)
  onUpdate(fn) { updaters.push(fn); },
  // service registry: provide('terrain', {getHeight}) / get('terrain')
  provide(name, api) { services[name] = api; events.dispatchEvent(new CustomEvent('service', { detail: name })); },
  get(name) { return services[name]; },
  emit(type, detail) { events.dispatchEvent(new CustomEvent(type, { detail })); },
  // returns an unsubscribe function; a throwing listener never breaks the emitter
  on(type, fn) {
    const h = (e) => { try { fn(e.detail); } catch (err) { console.error(`[lumen] listener for "${type}" failed`, err); } };
    events.addEventListener(type, h);
    return () => events.removeEventListener(type, h);
  },
  log,
};
window.__lumen = ctx;

// Module load order matters: environment first (provides terrain), then the rest.
const MODULES = ['environment', 'player', 'audio', 'life', 'interactions', 'fishing', 'village', 'build', 'shops', 'park', 'townlife', 'letters', 'debug', 'mirror', 'onboard'];
const loaded = [];
for (let i = 0; i < MODULES.length; i++) {
  const name = MODULES[i];
  btn.textContent = `Loading ${name}…`;
  try {
    const m = await import(`./world/${name}.js`);
    const t0 = performance.now();
    await m.init?.(ctx);
    loaded.push(`${name} ${(performance.now() - t0).toFixed(0)}ms`);
  } catch (err) {
    console.error(`[lumen] module ${name} failed`, err);
    loaded.push(`${name} FAILED: ${err.message}`);
  }
  bar.style.width = `${((i + 1) / MODULES.length) * 100}%`;
}
status.textContent = params.has('debug') ? loaded.join('\n') : '';
log('modules', loaded);

// Desktop fallback camera (for screenshots/testing): ?cam=x,y,z,yawDeg,pitchDeg
if (params.has('cam')) {
  const [x, y, z, yaw = 0, pitch = 0] = params.get('cam').split(',').map(Number);
  rig.position.set(x, 0, z); camera.position.set(0, y, 0);
  camera.rotation.set(THREE.MathUtils.degToRad(pitch), THREE.MathUtils.degToRad(yaw), 0, 'YXZ');
}

// ?time=0..1 (0 midnight, .25 dawn, .5 noon, .75 sunset) or a name
if (params.has('time')) {
  const NAMED = { midnight: 0, night: 0, dawn: 0.25, sunrise: 0.25, morning: 0.35, day: 0.5, noon: 0.5, sunset: 0.76, dusk: 0.8, golden: 0.72 };
  const raw = params.get('time').toLowerCase();
  const v = raw in NAMED ? NAMED[raw] : parseFloat(raw);
  if (Number.isFinite(v)) {
    const tv = ((v % 1) + 1) % 1;
    try { services.sky?.setTime?.(tv); } catch (e) { console.error('[lumen] sky.setTime failed', e); }
    ctx.emit('set-time', tv);
  }
}

addEventListener('resize', () => {
  if (renderer.xr.isPresenting) return; // three owns the size while presenting
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ───────────────────────── in-world welcome title (fades after entering) ─────────────────────────
let title = null;
function showTitle(inXR) {
  if (title || params.has('notitle')) return;
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 512;
  const g = cv.getContext('2d');
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.shadowColor = 'rgba(255,140,60,0.9)'; g.shadowBlur = 36;
  g.fillStyle = '#fff1d6'; g.font = '600 150px Georgia, "Times New Roman", serif';
  g.fillText('Lumen Isle', 512, 130);
  g.shadowBlur = 14; g.shadowColor = 'rgba(20,10,50,0.9)';
  g.fillStyle = '#e6ecff'; g.font = '500 34px system-ui, sans-serif';
  g.fillText('A N   I S L A N D   I N   T H E   S K Y', 512, 236);
  g.fillStyle = 'rgba(255,225,170,0.9)'; g.fillRect(392, 280, 240, 2);
  g.fillStyle = '#ffffff'; g.font = '500 31px system-ui, sans-serif';
  const lines = inXR
    ? ['Left stick: walk      Right stick: turn', 'Push right stick forward, release: teleport', 'Grip: pick up & throw      Trigger: use      Y: menu']
    : ['W A S D: walk      Drag: look      Q / E: turn', 'M: menu      R: return to plaza', 'Open this page on a VR headset to step inside'];
  lines.forEach((l, i) => g.fillText(l, 512, 334 + i * 52));
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false, fog: false, toneMapped: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 1.7), mat);
  mesh.renderOrder = 8000; mesh.name = 'welcome-title';
  scene.add(mesh);
  title = { mesh, mat, tex, age: -0.7, placed: false, hold: inXR ? 11 : 7 };
}
function disposeTitle() {
  if (!title) return;
  scene.remove(title.mesh); title.mesh.geometry.dispose(); title.mat.dispose(); title.tex.dispose(); title = null;
}
const _p = new THREE.Vector3(), _d = new THREE.Vector3();
function updateTitle(dt) {
  if (!title) return;
  title.age += dt;
  if (title.age < 0) return; // let the XR head pose settle first
  if (!title.placed) {
    camera.updateWorldMatrix(true, false);
    camera.getWorldPosition(_p); camera.getWorldDirection(_d); _d.y = 0;
    if (_d.lengthSq() < 1e-4) _d.set(0, 0, -1);
    _d.normalize();
    title.mesh.position.copy(_p).addScaledVector(_d, 3.6); title.mesh.position.y = _p.y + 0.42;
    title.mesh.lookAt(_p.x, _p.y + 0.42, _p.z);
    title.placed = true;
  }
  const a = title.age, end = title.hold;
  title.mat.opacity = a < 1.2 ? a / 1.2 : a > end ? Math.max(0, 1 - (a - end) / 2.5) : 1;
  title.mesh.position.y += dt * 0.015; // slow drift upward
  if (a > end + 2.5) disposeTitle();
}

// ───────────────────────── Enter VR flow ─────────────────────────
let entering = false, xrSupported = false;
const SESSION_INIT = { optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'] };
// Chromium XR on the Steam Frame exposes XRRenderState.layers, so three.js renders into a WebXR Layers
// projection layer — which the Frame's compositor shows as a blank screen. Hide `layers` so three falls back
// to the classic XRWebGLLayer (baseLayer) path, which displays correctly. ?layers=1 restores the layers path.
if (params.get('layers') !== '1' && typeof XRRenderState !== 'undefined' && 'layers' in XRRenderState.prototype) {
  Object.defineProperty(XRRenderState.prototype, 'layers', { configurable: true, get() { return undefined; } });
}
async function startSession(session) {
  try {
    await renderer.xr.setSession(session);
  } catch (err) {
    // no local-floor support: fall back to 'local' and stand the player up manually
    console.warn('[lumen] local-floor unavailable, falling back to local', err);
    renderer.xr.setReferenceSpaceType('local');
    await renderer.xr.setSession(session);
    ctx.floorFallback = true;
  }
  session.addEventListener('end', () => ctx.emit('xrend'));
  ctx.emit('xrstart', session);
}
async function enterVR() {
  if (!navigator.xr) throw new Error('WebXR is not available in this browser');
  if (renderer.xr.isPresenting || entering) return;
  entering = true;
  btn.disabled = true; btn.textContent = 'Starting VR…';
  hint.textContent = 'If the headset asks to allow VR, choose Allow.';
  try {
    const session = await navigator.xr.requestSession('immersive-vr', SESSION_INIT);
    await startSession(session);
    hint.textContent = '';
  } catch (e) {
    console.error('[lumen] enter VR failed', e);
    hint.textContent = e?.name === 'NotAllowedError' || e?.name === 'SecurityError'
      ? 'VR permission was not granted. Press the button to try again.'
      : `Could not start VR: ${e?.message || e}`;
    if (params.has('debug')) status.textContent += `\nXR error: ${e?.message || e}`;
    throw e;
  } finally {
    entering = false;
    if (!renderer.xr.isPresenting) setButtonIdle();
  }
}
function setButtonIdle() {
  if (xrSupported) { btn.disabled = false; btn.textContent = 'Enter Lumen Isle'; }
  else { btn.disabled = true; btn.textContent = 'Desktop preview'; }
}
window.__lumenEnterVR = enterVR;
btn.onclick = () => enterVR().catch(() => {});
addEventListener('keydown', (e) => { if (e.code === 'Enter' && xrSupported && !renderer.xr.isPresenting) enterVR().catch(() => {}); });

renderer.xr.addEventListener('sessionstart', () => {
  overlay.classList.add('invr'); btn.style.visibility = 'hidden';
  resetPerf();
  disposeTitle(); showTitle(true);
});
renderer.xr.addEventListener('sessionend', () => {
  overlay.classList.remove('invr'); btn.style.visibility = '';
  hint.textContent = 'You left VR. Press the button to go back in.';
  disposeTitle(); setButtonIdle();
  // restore the flat view
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  camera.fov = 70; camera.near = 0.05; camera.far = 2000; // three overwrote these with the XR projection
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

try { xrSupported = !!navigator.xr && await navigator.xr.isSessionSupported('immersive-vr'); } catch { xrSupported = false; }
overlay.classList.add('loaded');
setButtonIdle();
if (xrSupported) {
  hint.textContent = 'Controllers: left stick walks, right stick turns and teleports.';
  // the UA may hand us a session directly (navigation from another immersive page)
  navigator.xr.addEventListener?.('sessiongranted', () => {
    if (renderer.xr.isPresenting || entering) return;
    navigator.xr.requestSession('immersive-vr', SESSION_INIT).then(startSession).catch((e) => console.warn('[lumen] sessiongranted failed', e));
  });
} else {
  hint.textContent = params.has('cam') ? '' : 'No VR headset detected. W A S D to walk, drag to look, M for the menu.';
  overlay.classList.add('desktop'); // the in-world title takes over from the DOM one
  if (!params.has('cam') && !params.has('spectate')) showTitle(false);
}

// ───────────────────────── adaptive XR resolution (dynamic viewport scaling) ─────────────────────────
// If the headset keeps missing frames we shrink the rendered viewport inside the (fixed) XR framebuffer via
// XRView.requestViewportScale, and creep back up when there is headroom. ?dyn=0 disables, ?dynmin=0.6 sets the floor.
// State for QA: __lumen.perf = { enabled, supported, scale, fps, target, changes }.
const perf = { enabled: params.get('dyn') === '1', scale: 1, min: Math.min(1, Math.max(0.4, num('dynmin', 0.7))), fps: 0, target: 0, changes: 0, supported: null };
ctx.perf = perf;
let pAcc = 0, pFrames = 0, pLast = 0, pWarm = 0, pGood = 0, pHold = 0, pLock = 0, pBest = 1000 / 90;
function resetPerf() { pLock = 0; pAcc = 0; pFrames = 0; pLast = 0; pWarm = 0; pGood = 0; pHold = 0; pBest = 1000 / 90; perf.scale = 1; }
function applyViewportScale(frame) {
  try {
    const pose = frame.getViewerPose(renderer.xr.getReferenceSpace());
    if (!pose) return;
    for (const view of pose.views) {
      if (typeof view.requestViewportScale !== 'function') { perf.supported = false; perf.enabled = false; return; }
      view.requestViewportScale(perf.scale);
    }
    perf.supported = true; perf.changes++;
  } catch (e) { perf.enabled = false; console.warn('[lumen] dynamic viewport scaling disabled', e); }
}
function updatePerf(time, frame) {
  if (!frame || !renderer.xr.isPresenting) { pLast = 0; return; }
  const d = pLast ? time - pLast : 0; pLast = time;
  if (d <= 0 || d > 120) return;            // first frame / hitch (shader compile, system menu): ignore
  pWarm += d; if (pWarm < 4000) return;     // let things settle after entering
  pAcc += d; pFrames++;
  if (pAcc < 600) return;
  const avg = pAcc / pFrames; pAcc = 0; pFrames = 0;
  perf.fps = 1000 / avg;
  const session = renderer.xr.getSession();
  // healthy ms/frame: the session's refresh rate if it tells us, else assume 90 Hz unless we measure faster
  if (avg < pBest * 0.95) { const hz = [144, 120, 90, 80, 72].find((h) => 1000 / avg > h * 0.96) || 72; pBest = Math.min(pBest, 1000 / hz); }
  if (!session?.frameRate && avg > pBest * 1.05) { // steadily vsync-locked at a lower standard rate? then that IS the refresh rate
    const fps = 1000 / avg, hz = [72, 80].find((h) => Math.abs(fps - h) < h * 0.015);
    if (hz) { if (++pLock >= 3) pBest = 1000 / hz; else return; } else pLock = 0;
  }
  const target = session?.frameRate ? 1000 / session.frameRate : pBest;
  perf.target = 1000 / target;
  if (!perf.enabled) return;
  pHold = Math.max(0, pHold - 0.6);
  if (avg > target * 1.12 && perf.scale > perf.min) {         // missing > ~1 frame in 9
    perf.scale = Math.max(perf.min, perf.scale - (avg > target * 1.5 ? 0.12 : 0.06));
    pGood = 0; pHold = 20; applyViewportScale(frame);
    log(`perf: ${perf.fps.toFixed(0)} fps, viewport scale -> ${perf.scale.toFixed(2)}`);
  } else if (avg < target * 1.03 && perf.scale < 1 && pHold <= 0) {
    if (++pGood >= 8) { perf.scale = Math.min(1, perf.scale + 0.04); pGood = 0; pHold = 6; applyViewportScale(frame); }
  } else if (avg >= target * 1.03) pGood = 0;
}

const clock = new THREE.Clock();
let elapsed = 0;
const errCount = new Map();
renderer.setAnimationLoop((time, frame) => {
  const dt = Math.min(clock.getDelta(), 0.1);
  elapsed += dt;
  for (let i = 0; i < updaters.length; i++) {
    try { updaters[i](dt, elapsed, frame); } catch (e) {
      const n = (errCount.get(i) || 0) + 1; errCount.set(i, n); // don't flood the console at 90 Hz
      if (n <= 5) console.error('[lumen] update error', e);
    }
  }
  updateTitle(dt);
  updatePerf(time, frame);
  renderer.render(scene, camera);
});
ctx.ready = true;
ctx.emit('ready');
