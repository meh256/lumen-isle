// world/build.js — OWNER: build agent. Coins from ring toss, the toolbox HUD, furniture catalog and placement
// inside the player's house (village.playerHouse). See CONTRACT.md "Round 3".
//
// Economy : 'score' events from golden toss orbs (object.name 'toss-orb-*') → coins (localStorage 'lumen-coins').
// Home    : placed furniture [{ t, x, z, r }] in house-local metres, r in 45° steps (localStorage 'lumen-home').
// VR      : head-locked toolbox icon + coin counter lower-left. B (right) or ray+trigger on the icon opens the
//           catalog panel. Trigger on an item → ghost on the house floor; right stick left/right rotates 45°,
//           trigger places (coins are spent then), B cancels. With the catalog open, trigger on placed furniture
//           picks it up to move; while moving, A sells it for 50%.
// Desktop : DOM toolbox button bottom-left (or key B). Click an item, move the mouse, click to place,
//           T / mouse wheel rotates, Esc cancels, X / Delete sells the piece being moved.
// Right-stick conflict: player.js owns the right stick (snap turn / teleport) and has no "suppress" hook, so while
//   placing we UNDO its turn in the same frame (snapturn event / smooth-turn maths). Teleport aiming (stick
//   forward) is left alone on purpose so you can still hop around the room while holding a piece.
// Draw calls: HUD 1, catalog panel 1, cursor 1, laser 1, ghost 1, footprint 1, coin pop 1 (+1 per furniture
//   piece, +1 for fireplace flames / aquarium fish). No per-frame allocations.
// Debug   : window.__lumenBuild { addCoins(n), buy(type), placeAt(type, x, z, rotDeg), openToolbox(on), state() };
//           ?buildtest grants coins and furnishes the house without touching the saved game
//           (?buildtest=panel opens the catalog, ?buildtest=place starts placing a sofa, ?buildtest=kitchen lays out a kitchen).
import { CATALOG, BY_ID, getModel, drawIcon } from './build/furniture.js';

export async function init(ctx) {
  const { THREE, scene, camera, rig, renderer, params } = ctx;
  const TEST = params.has('buildtest'), FAKE = params.has('fakexr');
  const xrOn = () => renderer.xr.isPresenting || FAKE;
  const GRID = 0.25, ROT = Math.PI / 4, WALL_GAP = 0.02, SELL = 0.5;
  const IDLE = 0, CATALOG_OPEN = 1, PLACING = 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  const player = () => ctx.get('player');
  const sfx = (name, o) => { try { ctx.get('audio')?.play?.(name, o); } catch { /* audio optional */ } };
  const tone = (f, o) => { try { ctx.get('audio')?.tone?.(f, o); } catch { /* audio optional */ } };
  const haptic = (hand, i, ms) => { try { player()?.haptic?.(hand, i, ms); } catch { /* best effort */ } };

  // ───────────────────────────── persistence ─────────────────────────────
  const store = {
    get(k) { if (TEST) return null; try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { if (TEST) return; try { localStorage.setItem(k, v); } catch { /* private mode / quota */ } },
  };
  let coins = Math.max(0, parseInt(store.get('lumen-coins'), 10) || 0);
  if (TEST) coins = 1500;
  const placed = []; // { def, x, z, r, mesh, extra, kind, pop, phase, touchT, model }
  function saveCoins() { store.set('lumen-coins', String(coins)); }
  function saveHome() { store.set('lumen-home', JSON.stringify(placed.map((p) => ({ t: p.def.id, x: +p.x.toFixed(3), z: +p.z.toFixed(3), r: p.r })))); }

  // ───────────────────────────── the house frame ─────────────────────────────
  // root is the house-local frame: origin = interior floor centre, +Z toward the door.
  const root = new THREE.Group(); root.name = 'home-furniture'; scene.add(root);
  const house = { ox: 0, oy: 0, oz: 0, yaw: 0, c: 1, s: 0, halfX: 3, halfZ: 2.5, real: false };
  let fallbackFloor = null;
  function applyHouse() {
    house.c = Math.cos(house.yaw); house.s = Math.sin(house.yaw);
    root.position.set(house.ox, house.oy, house.oz); root.rotation.y = house.yaw; root.updateMatrixWorld(true);
  }
  function useFallbackHouse() { // temporary floor patch until the village exists
    let h = 0; try { h = ctx.get('terrain')?.getHeight?.(30, 0) ?? 0; } catch { h = 0; }
    house.ox = 30; house.oz = 0; house.oy = (Number.isFinite(h) ? h : 0) + 0.06; house.yaw = 0; house.halfX = 3; house.halfZ = 2.5; house.real = false;
    const g = new THREE.BoxGeometry(6.2, 0.3, 5.2); g.translate(0, -0.151, 0);
    fallbackFloor = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xb08a5a }));
    fallbackFloor.name = 'home-fallback-floor'; root.add(fallbackFloor);
    applyHouse();
  }
  function adoptVillage() {
    const ph = ctx.get('village')?.playerHouse;
    if (!ph || !ph.origin || !ph.interior || house.real) return false;
    const fy = Number.isFinite(ph.floorY) ? ph.floorY : ph.origin.y;
    if (!Number.isFinite(ph.origin.x + ph.origin.z + fy)) return false;
    house.ox = ph.origin.x; house.oz = ph.origin.z; house.oy = fy + 0.005; house.yaw = ph.yaw || 0;
    house.halfX = Math.max(0.5, ph.interior.halfX || 2); house.halfZ = Math.max(0.5, ph.interior.halfZ || 2); house.real = true;
    if (fallbackFloor) { root.remove(fallbackFloor); fallbackFloor.geometry.dispose(); fallbackFloor.material.dispose(); fallbackFloor = null; }
    applyHouse();
    if (mode === PLACING) cancelPlace();
    if (TEST) testLayout(); else { for (const p of placed) refit(p); saveHome(); }
    ctx.log?.('build: using village player house', house.halfX, house.halfZ);
    return true;
  }
  // world → house-local (isDir: rotate only)
  function toLocal(v, out, isDir) {
    const x = isDir ? v.x : v.x - house.ox, z = isDir ? v.z : v.z - house.oz;
    return out.set(x * house.c - z * house.s, isDir ? v.y : v.y - house.oy, x * house.s + z * house.c);
  }

  // ───────────────────────────── footprint maths ─────────────────────────────
  const extX = (def, r) => { const a = r * ROT; return (def.size[0] * Math.abs(Math.cos(a)) + def.size[1] * Math.abs(Math.sin(a))) / 2; };
  const extZ = (def, r) => { const a = r * ROT; return (def.size[0] * Math.abs(Math.sin(a)) + def.size[1] * Math.abs(Math.cos(a))) / 2; };
  function obbOverlap(ax, az, ahw, ahd, ar, bx, bz, bhw, bhd, br) { // 2D separating-axis test, rotation about +Y
    const ca = Math.cos(ar), sa = Math.sin(ar), cb = Math.cos(br), sb = Math.sin(br);
    const dx = bx - ax, dz = bz - az;
    // local X axis = (c, -s), local Z axis = (s, c)
    const c = Math.abs(ca * cb + sa * sb), s = Math.abs(ca * sb - sa * cb); // |cos|, |sin| of the relative angle
    if (Math.abs(dx * ca - dz * sa) > ahw + bhw * c + bhd * s) return false;
    if (Math.abs(dx * sa + dz * ca) > ahd + bhw * s + bhd * c) return false;
    if (Math.abs(dx * cb - dz * sb) > bhw + ahw * c + ahd * s) return false;
    if (Math.abs(dx * sb + dz * cb) > bhd + ahw * s + ahd * c) return false;
    return true;
  }
  const SLACK = 0.03; // lets grid-snapped neighbours touch
  function overlapsAny(def, x, z, r, ignore) {
    for (let i = 0; i < placed.length; i++) {
      const p = placed[i];
      if (p === ignore || p.def.layer !== def.layer) continue;
      if (obbOverlap(x, z, def.size[0] / 2 - SLACK, def.size[1] / 2 - SLACK, r * ROT, p.x, p.z, p.def.size[0] / 2 - SLACK, p.def.size[1] / 2 - SLACK, p.r * ROT)) return true;
    }
    return false;
  }
  function fits(def, r) { return house.halfX - extX(def, r) >= -1e-3 && house.halfZ - extZ(def, r) >= -1e-3; }
  const fit = { x: 0, z: 0, r: 0 };
  // clamp a pose into the room (wall items stick to their wall). Writes `fit`.
  function fitPose(def, x, z, r) {
    r = ((Math.round(r) % 8) + 8) % 8;
    if (def.layer === 'wall') {
      const hw = def.size[0] / 2;
      if (r === 2) { x = -house.halfX + WALL_GAP; z = clamp(z, -house.halfZ + hw, house.halfZ - hw); }
      else if (r === 6) { x = house.halfX - WALL_GAP; z = clamp(z, -house.halfZ + hw, house.halfZ - hw); }
      else { r = 0; z = -house.halfZ + WALL_GAP; x = clamp(x, -house.halfX + hw, house.halfX - hw); }
    } else {
      const ex = Math.max(0, house.halfX - extX(def, r)), ez = Math.max(0, house.halfZ - extZ(def, r));
      x = clamp(x, -ex, ex); z = clamp(z, -ez, ez);
    }
    fit.x = x; fit.z = z; fit.r = r;
    return fit;
  }
  function refit(p) { fitPose(p.def, p.x, p.z, p.r); p.x = fit.x; p.z = fit.z; p.r = fit.r; syncItem(p); }

  // ───────────────────────────── furniture instances ─────────────────────────────
  const furnMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  let warmCount = 0, touchCount = 0;
  function syncItem(p) { p.mesh.position.set(p.x, p.def.y0, p.z); p.mesh.rotation.y = p.r * ROT; }
  function addItem(def, x, z, r) {
    const model = getModel(def.id);
    const mesh = new THREE.Mesh(model.geo, furnMat); mesh.name = `furniture-${def.id}`;
    let extra = null;
    if (model.extra) { extra = new THREE.Mesh(model.extra.geo, glowMat); extra.position.fromArray(model.extra.pos); mesh.add(extra); }
    const p = { def, x, z, r, mesh, extra, model, kind: model.extra ? model.extra.kind : null, pop: 0, phase: Math.random() * 6.28, touchT: 0 };
    syncItem(p); root.add(mesh); placed.push(p);
    if (model.warm) warmCount++;
    if (model.touch) touchCount++;
    return p;
  }
  function removeItem(p) {
    const i = placed.indexOf(p); if (i < 0) return;
    placed.splice(i, 1); root.remove(p.mesh);
    if (p.model.warm) warmCount--;
    if (p.model.touch) touchCount--;
  }
  function clearItems() { while (placed.length) removeItem(placed[placed.length - 1]); }
  function loadHome() {
    let arr = null;
    try { arr = JSON.parse(store.get('lumen-home') || '[]'); } catch { arr = null; }
    if (!Array.isArray(arr)) return;
    for (const e of arr.slice(0, 80)) {
      const def = e && BY_ID[e.t];
      if (!def || !Number.isFinite(e.x) || !Number.isFinite(e.z)) continue;
      fitPose(def, e.x, e.z, e.r | 0);
      addItem(def, fit.x, fit.z, fit.r);
    }
  }
  function testLayout() { // ?buildtest: a furnished room for screenshots (relative to whatever interior we have)
    clearItems();
    const hx = house.halfX, hz = house.halfZ;
    const put = (id, x, z, r) => { const def = BY_ID[id]; fitPose(def, x, z, r); if (!overlapsAny(def, fit.x, fit.z, fit.r, null)) addItem(def, fit.x, fit.z, fit.r); };
    put('bed', -hx, -hz, 0); put('wardrobe', hx, -hz, 0); put('bookshelf', -hx + 1.75, -hz, 0);
    put('painting', 0.6, -hz, 0); put('fireplace', -hx, 0.8, 2); put('rug', 0.1, 0.5, 0);
    put('table', 0.1, 0.5, 0); put('chair', 0.1, 1.25, 4); put('chair', -0.85, 0.5, 2);
    put('sofa', hx, 0.4, 6); put('lamp', hx, -hz + 1.0, 0); put('aquarium', hx - 1.7, -hz, 0);
    put('piano', hx - 0.8, hz, 4); put('plant', -hx, hz, 0); put('trophy', -hx + 0.8, hz, 4); put('plant', hx, hz - 0.7, 0);
  }

  // ───────────────────────────── canvas art ─────────────────────────────
  function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  function drawToolbox(g, x, y, s) { // fits a box s wide, ~0.8 s tall, top-left at (x, y)
    g.lineWidth = s * 0.07; g.strokeStyle = '#5b3b2a'; g.lineCap = 'round';
    g.beginPath(); g.moveTo(x + s * 0.32, y + s * 0.3); g.lineTo(x + s * 0.32, y + s * 0.14); g.quadraticCurveTo(x + s * 0.5, y + s * 0.02, x + s * 0.68, y + s * 0.14); g.lineTo(x + s * 0.68, y + s * 0.3); g.stroke();
    rr(g, x + s * 0.04, y + s * 0.28, s * 0.92, s * 0.5, s * 0.07); g.fillStyle = '#d9543a'; g.fill();
    rr(g, x + s * 0.04, y + s * 0.28, s * 0.92, s * 0.2, s * 0.07); g.fillStyle = '#f0704e'; g.fill();
    g.fillStyle = '#8f2f22'; g.fillRect(x + s * 0.04, y + s * 0.46, s * 0.92, s * 0.035);
    rr(g, x + s * 0.42, y + s * 0.4, s * 0.16, s * 0.15, s * 0.03); g.fillStyle = '#ffd35a'; g.fill();
  }
  function drawCoin(g, x, y, r) {
    g.beginPath(); g.arc(x, y, r, 0, 6.3); g.fillStyle = '#ffb829'; g.fill();
    g.beginPath(); g.arc(x, y, r * 0.72, 0, 6.3); g.fillStyle = '#ffe27a'; g.fill();
    g.beginPath(); g.arc(x, y, r * 0.38, 0, 6.3); g.strokeStyle = '#ff9a1f'; g.lineWidth = r * 0.22; g.stroke(); // a little ring: ring-toss money
  }
  // icon atlas: one 128² thumbnail per catalog item (drawn once, lazily)
  const ICON = 128;
  let atlas = null;
  function iconAtlas() {
    if (atlas) return atlas;
    atlas = document.createElement('canvas'); atlas.width = ICON * CATALOG.length; atlas.height = ICON;
    const g = atlas.getContext('2d');
    CATALOG.forEach((def, i) => {
      const m = getModel(def.id);
      try { drawIcon(g, m.geo, i * ICON + ICON / 2, ICON / 2, ICON - 14, m.extra?.geo, m.extra?.pos); } catch (e) { console.warn('[build] icon', def.id, e); }
    });
    return atlas;
  }

  // ───────────────────────────── state ─────────────────────────────
  let mode = IDLE, msg = '', msgT = 0, uiDirty = true, hudPulse = 0;
  const place = { def: null, from: null, x: 0, z: 0, r: 0, valid: false, hit: false, armed: true, wasValid: false };
  function say(text, secs = 3.5) { msg = text; msgT = secs; uiDirty = true; }

  // ───────────────────────────── VR HUD (head-locked, lower-left) ─────────────────────────────
  const HW = 384, HH = 128, HUD_W = 0.2, HUD_H = HUD_W * HH / HW;
  const hudCv = document.createElement('canvas'); hudCv.width = HW; hudCv.height = HH;
  const hg = hudCv.getContext('2d');
  const hudTex = new THREE.CanvasTexture(hudCv); hudTex.colorSpace = THREE.SRGBColorSpace;
  const hud = new THREE.Mesh(new THREE.PlaneGeometry(HUD_W, HUD_H),
    new THREE.MeshBasicMaterial({ map: hudTex, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
  hud.name = 'toolbox-hud'; hud.renderOrder = 9500; hud.frustumCulled = false; hud.visible = false;
  hud.position.set(-0.2, -0.2, -0.6);
  hud.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), hud.position.clone().negate().normalize());
  camera.add(hud);
  let hudHover = false;
  function drawHud() {
    const g = hg; g.clearRect(0, 0, HW, HH);
    rr(g, 3, 3, HW - 6, HH - 6, 30); g.fillStyle = hudHover ? 'rgba(52,40,92,0.92)' : 'rgba(22,20,48,0.78)'; g.fill();
    g.lineWidth = hudHover ? 5 : 3; g.strokeStyle = hudHover ? '#ffffff' : 'rgba(255,196,110,0.8)'; g.stroke();
    drawToolbox(g, 14, 12, 104);
    drawCoin(g, 152, 48, 24);
    g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillStyle = '#fff3cf'; g.font = '700 50px system-ui, sans-serif';
    g.fillText(String(coins), 186, 51);
    g.fillStyle = 'rgba(214,226,255,0.92)'; g.font = '600 21px system-ui, sans-serif';
    const hint = mode === PLACING ? (place.from ? 'Trig set  A sell  B back' : 'Trig place   B cancel') : mode === CATALOG_OPEN ? 'B  close toolbox' : 'B  open toolbox';
    g.fillText(hint, 128, 101);
    hudTex.needsUpdate = true;
  }

  // ───────────────────────────── VR catalog panel ─────────────────────────────
  const PW = 1024, PH = 904, PANEL_W = 0.96, PANEL_H = PANEL_W * PH / PW;
  const COLS = 5, CELL_W = 188, CELL_H = 174, GAP = 10, GX = (PW - COLS * CELL_W - (COLS - 1) * GAP) / 2, GY = 118;
  const NCELLS = CATALOG.length + 1; // last cell = Close
  let panelCv = null, pg = null, panelTex = null, panel = null, cursor = null, hoverCell = -1, panelPlaced = false;
  function ensurePanel() {
    if (panel) return;
    panelCv = document.createElement('canvas'); panelCv.width = PW; panelCv.height = PH; pg = panelCv.getContext('2d');
    panelTex = new THREE.CanvasTexture(panelCv); panelTex.colorSpace = THREE.SRGBColorSpace; panelTex.anisotropy = 4;
    panel = new THREE.Mesh(new THREE.PlaneGeometry(PANEL_W, PANEL_H),
      new THREE.MeshBasicMaterial({ map: panelTex, transparent: true, fog: false, toneMapped: false, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }));
    panel.name = 'toolbox-panel'; panel.renderOrder = 9400; panel.visible = false; scene.add(panel);
    cursor = new THREE.Mesh(new THREE.CircleGeometry(0.008, 12), new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false, toneMapped: false, depthTest: false, transparent: true }));
    cursor.renderOrder = 9402; cursor.visible = false; panel.add(cursor);
  }
  function cellRect(i, out) { out.x = GX + (i % COLS) * (CELL_W + GAP); out.y = GY + ((i / COLS) | 0) * (CELL_H + GAP); return out; }
  const _rect = { x: 0, y: 0 };
  function drawPanel() {
    const g = pg; g.clearRect(0, 0, PW, PH);
    const bg = g.createLinearGradient(0, 0, 0, PH); bg.addColorStop(0, 'rgba(38,28,70,0.95)'); bg.addColorStop(1, 'rgba(14,20,44,0.95)');
    rr(g, 4, 4, PW - 8, PH - 8, 40); g.fillStyle = bg; g.fill(); g.lineWidth = 4; g.strokeStyle = 'rgba(255,196,110,0.85)'; g.stroke();
    drawToolbox(g, 28, 14, 96);
    g.textBaseline = 'middle'; g.textAlign = 'left';
    g.fillStyle = '#ffd89a'; g.font = '600 50px Georgia, "Times New Roman", serif'; g.fillText('Toolbox', 140, 50);
    g.fillStyle = 'rgba(205,218,255,0.8)'; g.font = '500 24px system-ui, sans-serif'; g.fillText('Trigger: buy & place     Point at furniture: move it     B: close', 142, 92);
    g.textAlign = 'right'; g.fillStyle = '#fff3cf'; g.font = '700 54px system-ui, sans-serif'; g.fillText(String(coins), PW - 40, 56);
    drawCoin(g, PW - 60 - g.measureText(String(coins)).width - 14, 54, 26);
    const at = iconAtlas();
    for (let i = 0; i < NCELLS; i++) {
      const r = cellRect(i, _rect), def = CATALOG[i], hov = hoverCell === i, can = !def || coins >= def.price;
      rr(g, r.x, r.y, CELL_W, CELL_H, 20);
      g.fillStyle = hov ? 'rgba(255,255,255,0.24)' : 'rgba(255,255,255,0.09)'; g.fill();
      g.lineWidth = hov ? 5 : 2; g.strokeStyle = hov ? '#ffffff' : 'rgba(255,255,255,0.22)'; g.stroke();
      g.textAlign = 'center';
      if (!def) { g.fillStyle = '#ffffff'; g.font = '600 34px system-ui, sans-serif'; g.fillText('Close', r.x + CELL_W / 2, r.y + CELL_H / 2); continue; }
      g.globalAlpha = can ? 1 : 0.38;
      g.drawImage(at, i * ICON, 0, ICON, ICON, r.x + (CELL_W - 104) / 2, r.y + 6, 104, 104);
      g.globalAlpha = 1;
      g.fillStyle = can ? '#ffffff' : 'rgba(255,255,255,0.55)'; g.font = '600 25px system-ui, sans-serif'; g.fillText(def.name, r.x + CELL_W / 2, r.y + 124);
      g.font = '700 24px system-ui, sans-serif';
      const pw = g.measureText(String(def.price)).width;
      drawCoin(g, r.x + CELL_W / 2 - pw / 2 - 10, r.y + 153, 11);
      g.fillStyle = can ? '#ffe27a' : '#ff8d8d'; g.fillText(String(def.price), r.x + CELL_W / 2 + 12, r.y + 154);
    }
    g.textAlign = 'center'; g.font = '500 23px system-ui, sans-serif';
    g.fillStyle = msgT > 0 ? '#ffd0a0' : 'rgba(205,218,255,0.75)';
    g.fillText(msgT > 0 ? msg : 'Earn coins: throw the golden orbs through the rings by the lake', PW / 2, PH - 34);
    panelTex.needsUpdate = true;
  }
  const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _m1 = new THREE.Matrix4(), _q1 = new THREE.Quaternion();
  function placePanel() {
    const pl = player(); if (!pl) return;
    pl.headPosition(_v1); _v2.copy(pl.headForward(_v3));
    panel.position.copy(_v1).addScaledVector(_v2, 1.05); panel.position.y = _v1.y - 0.12;
    panel.lookAt(_v1.x, _v1.y - 0.02, _v1.z); panel.updateMatrixWorld(true); panelPlaced = true;
  }

  // ───────────────────────────── rays ─────────────────────────────
  const rayO = new THREE.Vector3(), rayD = new THREE.Vector3(), lo = new THREE.Vector3(), ld = new THREE.Vector3();
  const raycaster = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const hitR = { t: -1, u: 0, v: 0, x: 0, y: 0 };
  function planeHit(mesh, w, h) { // current ray vs a w×h plane mesh (unit scale). Fills hitR; true when inside.
    _m1.copy(mesh.matrixWorld).invert();
    _v1.copy(rayO).applyMatrix4(_m1); _v2.copy(rayD).transformDirection(_m1);
    hitR.t = -1;
    if (Math.abs(_v2.z) < 1e-5) return false;
    const t = -_v1.z / _v2.z; if (t <= 0) return false;
    _v1.addScaledVector(_v2, t);
    if (Math.abs(_v1.x) > w / 2 || Math.abs(_v1.y) > h / 2) return false;
    hitR.t = t; hitR.x = _v1.x; hitR.y = _v1.y; hitR.u = _v1.x / w + 0.5; hitR.v = 0.5 - _v1.y / h;
    return true;
  }
  // nearest placed item under the ray (slab test in item-local space). lo/ld must hold the house-local ray.
  function pickItem() {
    let best = null, bestT = 1e9;
    for (let i = 0; i < placed.length; i++) {
      const p = placed[i], a = p.r * ROT, c = Math.cos(a), s = Math.sin(a);
      const dx = lo.x - p.x, dz = lo.z - p.z;
      const ox = dx * c - dz * s, oz = dx * s + dz * c, oy = lo.y - p.def.y0;
      const ex = ld.x * c - ld.z * s, ez = ld.x * s + ld.z * c, ey = ld.y;
      const hw = p.def.size[0] / 2, hd = p.def.size[1] / 2;
      let t0 = 0, t1 = 30, ok = true;
      for (let k = 0; k < 3 && ok; k++) {
        const o = k === 0 ? ox : k === 1 ? oy : oz, d = k === 0 ? ex : k === 1 ? ey : ez;
        const mn = k === 0 ? -hw : k === 1 ? 0 : -hd, mx = k === 0 ? hw : k === 1 ? p.def.h : hd;
        if (Math.abs(d) < 1e-6) { if (o < mn || o > mx) ok = false; continue; }
        let a0 = (mn - o) / d, a1 = (mx - o) / d; if (a0 > a1) { const tmp = a0; a0 = a1; a1 = tmp; }
        if (a0 > t0) t0 = a0; if (a1 < t1) t1 = a1; if (t0 > t1) ok = false;
      }
      if (ok && t0 < bestT) { bestT = t0; best = p; }
    }
    pickItem.t = bestT;
    return best;
  }

  // ───────────────────────────── ghost, footprint, laser, coin pop ─────────────────────────────
  const COL_OK = 0x5dff8a, COL_BAD = 0xff5566, COL_SEL = 0xffe27a;
  const ghostMat = new THREE.MeshBasicMaterial({ color: COL_OK, transparent: true, opacity: 0.55, depthWrite: false, fog: false, toneMapped: false });
  const ghost = new THREE.Mesh(getModel('chair').geo, ghostMat); ghost.name = 'build-ghost'; ghost.visible = false; ghost.renderOrder = 60; root.add(ghost);
  const footGeo = new THREE.PlaneGeometry(1, 1); footGeo.rotateX(-Math.PI / 2);
  const footMat = new THREE.MeshBasicMaterial({ color: COL_OK, transparent: true, opacity: 0.32, depthWrite: false, fog: false, toneMapped: false });
  const foot = new THREE.Mesh(footGeo, footMat); foot.name = 'build-footprint'; foot.visible = false; foot.renderOrder = 59; root.add(foot);
  function showFoot(def, x, z, r, color) {
    foot.visible = def.layer !== 'wall'; if (!foot.visible) return;
    foot.position.set(x, 0.035, z); foot.rotation.y = r * ROT; foot.scale.set(def.size[0] + 0.06, 1, def.size[1] + 0.06); footMat.color.setHex(color);
  }
  const laserGeo = new THREE.CylinderGeometry(0.0015, 0.0015, 1, 5, 1, true); laserGeo.rotateX(Math.PI / 2); laserGeo.translate(0, 0, -0.5);
  const laserMat = new THREE.MeshBasicMaterial({ color: 0xffe6a0, fog: false, toneMapped: false, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
  const laser = new THREE.Mesh(laserGeo, laserMat); laser.name = 'build-laser'; laser.visible = false; laser.renderOrder = 9401; laser.frustumCulled = false;
  let laserOn = null; // the ray group it is attached to
  function setLaser(len) {
    const r = player()?.right?.ray;
    if (!r || !(len > 0)) { laser.visible = false; return; }
    if (laserOn !== r) { r.add(laser); laserOn = r; }
    laser.visible = true; laser.scale.z = Math.min(len, 12);
  }
  const popCv = document.createElement('canvas'); popCv.width = 256; popCv.height = 128;
  const popG = popCv.getContext('2d');
  const popTex = new THREE.CanvasTexture(popCv); popTex.colorSpace = THREE.SRGBColorSpace;
  const pop = new THREE.Sprite(new THREE.SpriteMaterial({ map: popTex, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
  pop.name = 'coin-pop'; pop.visible = false; pop.renderOrder = 9300; scene.add(pop);
  let popT = 0, popSize = 1;
  function coinPop(n, pos) {
    const g = popG; g.clearRect(0, 0, 256, 128);
    g.font = '800 76px system-ui, sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'left';
    const txt = (n > 0 ? '+' : '') + n, w = g.measureText(txt).width, x0 = (256 - w - 66) / 2;
    drawCoin(g, x0 + 28, 64, 28);
    g.lineWidth = 9; g.strokeStyle = 'rgba(60,30,0,0.85)'; g.lineJoin = 'round'; g.strokeText(txt, x0 + 66, 68);
    g.fillStyle = n > 0 ? '#ffe27a' : '#ffb0a0'; g.fillText(txt, x0 + 66, 68);
    popTex.needsUpdate = true;
    pop.position.copy(pos); pop.position.y += 0.55;
    const pl = player(); popSize = pl ? clamp(pl.headPosition(_v1).distanceTo(pos) * 0.13, 0.35, 2.2) : 1;
    pop.visible = true; popT = 1.5;
  }

  // ───────────────────────────── coins ─────────────────────────────
  function addCoins(n, pos, quiet) {
    n = Math.round(n) || 0; if (!n) return coins;
    coins = Math.max(0, coins + n); saveCoins(); uiDirty = true; hudPulse = 1;
    if (!quiet && n > 0) { // coin clink: two quick glassy notes
      tone(1568, { position: pos, duration: 0.3, type: 'glass', volume: 0.55, reverb: 0.2 });
      setTimeout(() => tone(2093, { position: pos, duration: 0.45, type: 'glass', volume: 0.5, reverb: 0.2 }), 85);
      haptic('both', 0.35, 30);
    }
    if (pos) coinPop(n, pos);
    return coins;
  }
  ctx.on('score', (d) => {
    const name = d?.object?.name;
    if (typeof name !== 'string' || !name.startsWith('toss-orb')) return; // only the golden toss orbs pay
    const pts = Math.round(d.points) || 0; if (pts <= 0) return;
    addCoins(pts, d.position || null);
  });

  // ───────────────────────────── modes ─────────────────────────────
  function setMode(m) {
    if (m === mode) return;
    const prev = mode; mode = m; uiDirty = true; hoverCell = -1; hoverItem = null;
    ghost.visible = false; foot.visible = false;
    const xr = xrOn();
    if (m === CATALOG_OPEN && xr) {
      ensurePanel();
      const pl = player();
      if (prev === IDLE || !panelPlaced || (pl && pl.headPosition(_v1).distanceTo(panel.position) > 2.2)) placePanel();
    }
    if (panel) { panel.visible = m === CATALOG_OPEN && xr; if (!panel.visible) cursor.visible = false; }
    if (prev === IDLE || m === IDLE) { sfx('ui', { volume: 0.45, pitch: m === IDLE ? 0.85 : 1.15 }); ctx.emit('toolbox', { open: m !== IDLE }); }
    refreshDom();
  }
  function startPlacing(def, from) {
    if (!def) return false;
    if (!from && coins < def.price) {
      say(`Need ${def.price - coins} more coins for the ${def.name} — toss golden orbs through the rings by the lake`);
      sfx('impact', { volume: 0.3, pitch: 0.6 }); haptic('right', 0.25, 70);
      return false;
    }
    place.def = def; place.from = from || null; place.valid = false; place.hit = false; place.armed = false; place.wasValid = false;
    if (from) { place.x = from.x; place.z = from.z; place.r = from.r; from.mesh.visible = false; }
    else { place.r = def.layer === 'wall' ? 0 : place.r & 6; fitPose(def, 0, 0, place.r); place.x = fit.x; place.z = fit.z; place.r = fit.r; }
    ghost.geometry = getModel(def.id).geo;
    setMode(PLACING);
    ghost.visible = true;
    say(xrOn() ? 'Point at the floor of your house. Stick: rotate. Trigger: place.' : 'Click to place · T / wheel: rotate · Esc: cancel' + (from ? ' · X: sell' : ''), 6);
    sfx('pickup', { volume: 0.4 });
    return true;
  }
  function endPlacing() { place.def = null; place.from = null; setMode(CATALOG_OPEN); }
  function cancelPlace() {
    if (mode !== PLACING) return;
    if (place.from) place.from.mesh.visible = true; // moving: back where it was. Buying: nothing was charged yet.
    endPlacing();
  }
  function confirmPlace() {
    if (mode !== PLACING) return false;
    const def = place.def;
    if (!place.valid) { sfx('impact', { volume: 0.3, pitch: 0.6 }); haptic('right', 0.3, 80); say(place.hit ? "It doesn't fit there" : 'Aim at the floor inside your house', 2); return false; }
    let it = place.from;
    if (it) { it.x = place.x; it.z = place.z; it.r = place.r; it.mesh.visible = true; syncItem(it); }
    else {
      if (coins < def.price) { cancelPlace(); return false; }
      coins -= def.price; saveCoins();
      it = addItem(def, place.x, place.z, place.r);
    }
    it.pop = 1; saveHome();
    _v1.set(it.x, 0.5, it.z); root.localToWorld(_v1);
    sfx('impact', { position: _v1, volume: 0.5, pitch: 1.3 }); sfx('chime', { position: _v1, volume: 0.45, pitch: 1.2 });
    haptic('right', 0.9, 45);
    say(place.from ? `${def.name} moved` : `${def.name} placed  (−${def.price})`, 2.5);
    ctx.emit('furniture-placed', { type: def.id, item: it });
    endPlacing();
    return true;
  }
  function sellMoving() {
    if (mode !== PLACING || !place.from) return false;
    const it = place.from, back = Math.floor(it.def.price * SELL);
    _v1.set(it.x, 1.0, it.z); root.localToWorld(_v1);
    removeItem(it); saveHome(); addCoins(back, _v1);
    say(`Sold the ${it.def.name} for ${back}`, 2.5);
    endPlacing();
    return true;
  }
  function rotatePlacing(dir) {
    if (mode !== PLACING || place.def.layer === 'wall') return;
    place.r = (place.r + dir + 8) % 8; sfx('ui', { volume: 0.25, pitch: 1.4 }); haptic('right', 0.25, 12);
  }

  // player.js has no hook to suppress the right stick, so take its turn back within the same frame
  function turnRigAroundHead(angle) {
    const pl = player(); if (!pl) return;
    const h = pl.headPosition(_v1), hx = h.x, hz = h.z;
    rig.rotation.y += angle;
    const c = Math.cos(rig.rotation.y), s = Math.sin(rig.rotation.y), ox = camera.position.x, oz = camera.position.z;
    rig.position.x = hx - (ox * c + oz * s); rig.position.z = hz - (-ox * s + oz * c);
    rig.updateMatrixWorld(true);
  }
  ctx.on('snapturn', (d) => { if (mode === PLACING && xrOn() && Number.isFinite(d?.angle)) turnRigAroundHead(-d.angle); });

  // ───────────────────────────── desktop DOM ─────────────────────────────
  const dom = { root: null, btn: null, coins: null, panel: null, hint: null, cells: [], sell: null };
  const inp = { click: false, toggle: false, rot: 0, sell: false, cancel: false };
  const mouse = { x: 0, y: 0, downX: 0, downY: 0, down: false };
  function buildDom() {
    const css = document.createElement('style');
    css.textContent = `
      #lb-root { position: fixed; left: 14px; bottom: 14px; z-index: 20; font: 600 15px system-ui, -apple-system, sans-serif; color: #fff; user-select: none; display: flex; flex-direction: column; align-items: flex-start; gap: 8px; pointer-events: none; }
      #lb-root > * { pointer-events: auto; }
      #lb-btn { display: flex; align-items: center; gap: 8px; padding: 6px 16px 6px 8px; border-radius: 16px; border: 2px solid rgba(255,196,110,.8); background: rgba(22,20,48,.82); color: #fff3cf; font: 700 24px system-ui, sans-serif; cursor: pointer; box-shadow: 0 6px 24px rgba(0,0,0,.35); }
      #lb-btn:hover, #lb-btn.open { background: rgba(52,40,92,.94); border-color: #fff; }
      #lb-btn canvas { width: 54px; height: 44px; }
      #lb-panel { width: min(700px, calc(100vw - 28px)); max-height: min(80vh, 660px); overflow: auto; padding: 12px; border-radius: 18px; border: 2px solid rgba(255,196,110,.8); background: linear-gradient(rgba(38,28,70,.95), rgba(14,20,44,.95)); box-shadow: 0 10px 40px rgba(0,0,0,.45); box-sizing: border-box; }
      #lb-panel h3 { margin: 0 0 8px; font: 600 22px Georgia, serif; color: #ffd89a; }
      #lb-panel small { display: block; margin-top: 8px; font-weight: 500; color: rgba(205,218,255,.8); }
      #lb-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: 8px; }
      .lb-cell { display: flex; flex-direction: column; align-items: center; padding: 4px 2px 6px; border-radius: 12px; border: 2px solid rgba(255,255,255,.2); background: rgba(255,255,255,.08); color: #fff; font: 600 13px system-ui, sans-serif; cursor: pointer; }
      .lb-cell:hover { background: rgba(255,255,255,.22); border-color: #fff; }
      .lb-cell canvas { width: 72px; height: 72px; }
      .lb-cell b { color: #ffe27a; font-size: 14px; }
      .lb-cell.poor { opacity: .55; } .lb-cell.poor b { color: #ff8d8d; }
      #lb-hint { padding: 6px 12px; border-radius: 10px; background: rgba(14,20,44,.85); color: #ffd0a0; font-weight: 500; max-width: 600px; }
      #lb-hint:empty { display: none; }
      #lb-sell { margin-left: 8px; padding: 3px 10px; border-radius: 8px; border: 1px solid #ffb0a0; background: rgba(255,90,90,.25); color: #fff; cursor: pointer; font: inherit; }`;
    document.head.appendChild(css);
    const el = (tag, id, parent) => { const e = document.createElement(tag); if (id) e.id = id; (parent || document.body).appendChild(e); return e; };
    dom.root = el('div', 'lb-root');
    dom.panel = el('div', 'lb-panel', dom.root); dom.panel.hidden = true;
    el('h3', null, dom.panel).textContent = 'Toolbox — furnish your house';
    const grid = el('div', 'lb-grid', dom.panel);
    CATALOG.forEach((def, i) => {
      const b = el('button', null, grid); b.className = 'lb-cell'; b.title = `${def.name} — ${def.price} coins`;
      const cv = el('canvas', null, b); cv.width = cv.height = ICON;
      el('span', null, b).textContent = def.name; el('b', null, b).textContent = `◉ ${def.price}`;
      b.addEventListener('click', () => { if (!cv.dataset.drawn) return; startPlacing(def, null); });
      dom.cells.push({ b, cv, def, i });
    });
    el('small', null, dom.panel).textContent = 'Earn coins by throwing the golden orbs through the rings by the lake. With the toolbox open, click furniture in your house to move or sell it.';
    dom.hint = el('div', 'lb-hint', dom.root);
    dom.btn = el('button', 'lb-btn', dom.root); dom.btn.title = 'Toolbox (B)';
    const icv = el('canvas', null, dom.btn); icv.width = 108; icv.height = 88; drawToolbox(icv.getContext('2d'), 2, 0, 104);
    const ccv = el('canvas', null, dom.btn); ccv.width = 44; ccv.height = 44; ccv.style.cssText = 'width:26px;height:26px'; drawCoin(ccv.getContext('2d'), 22, 22, 20);
    dom.coins = el('span', null, dom.btn);
    dom.btn.addEventListener('click', () => { inp.toggle = true; dom.btn.blur(); });

    const cvEl = renderer.domElement;
    const track = (e) => { mouse.x = (e.clientX / innerWidth) * 2 - 1; mouse.y = -(e.clientY / innerHeight) * 2 + 1; };
    addEventListener('pointermove', track);
    cvEl.addEventListener('pointerdown', (e) => { track(e); mouse.down = true; mouse.downX = e.clientX; mouse.downY = e.clientY; });
    addEventListener('pointerup', (e) => {
      if (mouse.down && e.button === 0 && Math.abs(e.clientX - mouse.downX) + Math.abs(e.clientY - mouse.downY) < 6 && !renderer.xr.isPresenting) { track(e); inp.click = true; }
      mouse.down = false;
    });
    cvEl.addEventListener('wheel', (e) => { if (mode === PLACING) inp.rot = e.deltaY > 0 ? 1 : -1; }, { passive: true });
    cvEl.addEventListener('contextmenu', (e) => { if (mode === PLACING) { e.preventDefault(); inp.cancel = true; } });
    addEventListener('keydown', (e) => {
      if (e.repeat || e.metaKey || e.ctrlKey || renderer.xr.isPresenting) return;
      if (e.code === 'KeyB') inp.toggle = true;
      else if (e.code === 'KeyT' && mode === PLACING) inp.rot = 1;
      else if (e.code === 'Escape' && mode !== IDLE) inp.cancel = true;
      else if ((e.code === 'KeyX' || e.code === 'Delete' || e.code === 'Backspace') && mode === PLACING) inp.sell = true;
    });
  }
  let domIcons = false;
  function refreshDom() {
    if (!dom.root) return;
    const xr = xrOn();
    dom.root.style.display = xr ? 'none' : '';
    if (xr) return;
    dom.coins.textContent = String(coins);
    dom.btn.classList.toggle('open', mode !== IDLE);
    const open = mode === CATALOG_OPEN;
    if (open && !domIcons) { // thumbnails are drawn the first time the catalog opens
      const at = iconAtlas(); domIcons = true;
      for (const c of dom.cells) { c.cv.getContext('2d').drawImage(at, c.i * ICON, 0, ICON, ICON, 0, 0, ICON, ICON); c.cv.dataset.drawn = '1'; }
    }
    dom.panel.hidden = !open;
    for (const c of dom.cells) c.b.classList.toggle('poor', coins < c.def.price);
    dom.hint.textContent = msgT > 0 ? msg : (mode === PLACING ? 'Click to place · T / wheel: rotate · Esc: cancel' + (place.from ? ' · X: sell' : '') : '');
  }

  // ───────────────────────────── per-frame ─────────────────────────────
  let hoverItem = null, pollT = 0, dimT = 0, dim = 1, dimTarget = 1, lastXR = xrOn(), tuneT = 0;
  const TUNE = [[523.25, 0], [659.25, 180], [783.99, 360], [1046.5, 540], [880, 800], [783.99, 980], [659.25, 1160], [587.33, 1340], [523.25, 1600], [783.99, 1600]];
  function playTune(p) {
    if (tuneT > 0) return; tuneT = 3.2;
    const pos = new THREE.Vector3(p.x, 0.9, p.z); root.localToWorld(pos);
    for (const [f, ms] of TUNE) setTimeout(() => tone(f, { position: pos, duration: 1.1, type: 'bell', volume: 0.5 }), ms);
    p.pop = 0.5; haptic('both', 0.3, 40);
  }

  function gatherRay(xr) { // fills rayO/rayD (world) and lo/ld (house-local); returns false when there is no pointer
    if (xr) {
      const r = player()?.right?.ray; if (!r || !r.visible) return false;
      r.getWorldPosition(rayO); r.getWorldQuaternion(_q1); rayD.set(0, 0, -1).applyQuaternion(_q1);
    } else {
      ndc.set(mouse.x, mouse.y); camera.updateWorldMatrix(true, false); raycaster.setFromCamera(ndc, camera);
      rayO.copy(raycaster.ray.origin); rayD.copy(raycaster.ray.direction);
    }
    toLocal(rayO, lo, false); toLocal(rayD, ld, true);
    return true;
  }

  function updatePlacing(xr, haveRay) {
    const def = place.def, hx = house.halfX, hz = house.halfZ;
    let hit = false, len = 4;
    if (haveRay) {
      if (def.layer === 'wall') { // nearest of the three walls without the door
        let bt = 1e9, wall = -1;
        if (ld.z < -1e-4) { const t = (-hz - lo.z) / ld.z; if (t > 0 && t < bt && Math.abs(lo.x + ld.x * t) <= hx + 0.3) { bt = t; wall = 0; } }
        if (ld.x < -1e-4) { const t = (-hx - lo.x) / ld.x; if (t > 0 && t < bt && Math.abs(lo.z + ld.z * t) <= hz + 0.3) { bt = t; wall = 2; } }
        if (ld.x > 1e-4) { const t = (hx - lo.x) / ld.x; if (t > 0 && t < bt && Math.abs(lo.z + ld.z * t) <= hz + 0.3) { bt = t; wall = 6; } }
        const y = lo.y + ld.y * bt;
        if (wall >= 0 && bt < 14 && y > -0.2 && y < 3.5) {
          hit = true; len = bt;
          fitPose(def, Math.round((lo.x + ld.x * bt) / GRID) * GRID, Math.round((lo.z + ld.z * bt) / GRID) * GRID, wall);
        }
      } else if (ld.y < -0.02) {
        const t = -lo.y / ld.y, x = lo.x + ld.x * t, z = lo.z + ld.z * t;
        if (t > 0 && t < 14) {
          len = t;
          if (Math.abs(x) < hx + 0.75 && Math.abs(z) < hz + 0.75) { hit = true; fitPose(def, Math.round(x / GRID) * GRID, Math.round(z / GRID) * GRID, place.r); }
        }
      }
    }
    if (hit) { place.x = fit.x; place.z = fit.z; place.r = fit.r; }
    place.hit = hit;
    place.valid = hit && fits(def, place.r) && !overlapsAny(def, place.x, place.z, place.r, place.from) && (!!place.from || coins >= def.price);
    if (place.valid !== place.wasValid) { place.wasValid = place.valid; if (place.valid) haptic('right', 0.15, 10); }
    const col = place.valid ? COL_OK : COL_BAD;
    ghostMat.color.setHex(col);
    ghost.position.set(place.x, def.y0 + 0.01, place.z); ghost.rotation.y = place.r * ROT;
    showFoot(def, place.x, place.z, place.r, col);
    if (xr) setLaser(haveRay ? len : 0);
  }

  function update(dt, t) {
    const xr = xrOn(), pl = player();
    if (xr !== lastXR) { // entering / leaving VR: drop whatever was in progress and swap HUD ↔ DOM
      lastXR = xr; if (mode === PLACING) cancelPlace(); setMode(IDLE); uiDirty = true; refreshDom();
    }
    if (!house.real && (pollT += dt) > 1) { pollT = 0; adoptVillage(); }

    // input → one frame of intent
    let click = inp.click, toggle = inp.toggle, rot = inp.rot, sell = inp.sell, cancel = inp.cancel;
    inp.click = inp.toggle = inp.sell = inp.cancel = false; inp.rot = 0;
    if (xr && pl) {
      const B = pl.right.buttons;
      click = B.trigger.justPressed && !pl.uiHover; toggle = B.secondary.justPressed; sell = B.primary.justPressed;
      if (mode === PLACING) {
        const sx = B.stickX;
        if (!place.armed) { if (Math.abs(sx) < 0.3) place.armed = true; }
        else if (Math.abs(sx) > 0.6) { rot = sx > 0 ? -1 : 1; place.armed = false; }
        // undo player.js smooth turning while the stick is ours (snap turns are undone via the 'snapturn' event)
        if (pl.settings?.turn === 'smooth' && Math.abs(sx) > 0.2 && Math.abs(sx) > Math.abs(B.stickY) && !pl.isTeleportAiming?.()) turnRigAroundHead(sx * 1.6 * dt);
      }
    }
    if (cancel) { if (mode === PLACING) cancelPlace(); else setMode(IDLE); }
    if (toggle) { if (mode === PLACING) cancelPlace(); else setMode(mode === IDLE ? CATALOG_OPEN : IDLE); }

    const haveRay = (xr || mode !== IDLE || click) ? gatherRay(xr) : false;
    hud.visible = xr;
    let laserLen = 0;

    if (mode === IDLE) {
      if (xr) {
        const hov = haveRay && planeHit(hud, HUD_W, HUD_H);
        if (hov !== hudHover) { hudHover = hov; uiDirty = true; if (hov) haptic('right', 0.12, 8); }
        if (hov) { laserLen = hitR.t; if (click) setMode(CATALOG_OPEN); }
      } else if (click && haveRay && touchCount > 0) { const p = pickItem(); if (p && p.model.touch) playTune(p); }
    } else if (mode === CATALOG_OPEN) {
      let cell = -1, onPanel = false;
      if (xr && panel && haveRay && planeHit(panel, PANEL_W, PANEL_H)) {
        onPanel = true; laserLen = hitR.t;
        cursor.visible = true; cursor.position.set(hitR.x, hitR.y, 0.003);
        const px = hitR.u * PW, py = hitR.v * PH, cx = Math.floor((px - GX) / (CELL_W + GAP)), cy = Math.floor((py - GY) / (CELL_H + GAP));
        if (cx >= 0 && cx < COLS && cy >= 0 && px - GX - cx * (CELL_W + GAP) <= CELL_W && py - GY - cy * (CELL_H + GAP) <= CELL_H && cy * COLS + cx < NCELLS) cell = cy * COLS + cx;
      } else if (cursor) cursor.visible = false;
      if (cell !== hoverCell) { hoverCell = cell; uiDirty = true; if (cell >= 0) haptic('right', 0.12, 8); }
      let it = null;
      if (!onPanel && haveRay) { it = pickItem(); if (it && xr) laserLen = pickItem.t; }
      if (it !== hoverItem) { hoverItem = it; if (it && xr) haptic('right', 0.1, 8); }
      if (it) showFoot(it.def, it.x, it.z, it.r, COL_SEL); else foot.visible = false;
      if (click) {
        if (cell >= 0) { haptic('right', 0.5, 20); if (cell < CATALOG.length) startPlacing(CATALOG[cell], null); else setMode(IDLE); }
        else if (it) startPlacing(it.def, it);
      }
    } else if (mode === PLACING) {
      if (rot) rotatePlacing(rot);
      updatePlacing(xr, haveRay);
      if (sell && place.from) sellMoving();
      else if (click) confirmPlace();
    }
    if (mode !== PLACING) setLaser(xr ? laserLen : 0);

    // timers + redraws
    if (msgT > 0) { msgT -= dt; if (msgT <= 0) uiDirty = true; }
    if (tuneT > 0) tuneT -= dt;
    if (hudPulse > 0) { hudPulse = Math.max(0, hudPulse - dt * 2.5); hud.scale.setScalar(1 + 0.25 * Math.sin(hudPulse * Math.PI)); }
    if (uiDirty) {
      uiDirty = false;
      if (xr) { drawHud(); if (panel && panel.visible) drawPanel(); } else refreshDom();
    }
    if (pop.visible) {
      popT -= dt; pop.position.y += dt * 0.5;
      const k = popT > 1.25 ? 1 + (popT - 1.25) * 2 : 1;
      pop.scale.set(popSize * k, popSize * 0.5 * k, 1); pop.material.opacity = Math.min(1, popT * 1.6);
      if (popT <= 0) pop.visible = false;
    }

    // furniture life: placement pop, flames, fish, piano touch, evening dimming
    let touchL = false;
    if (touchCount > 0 && xr && pl && tuneT <= 0) {
      touchL = true;
      pl.left.grip.getWorldPosition(_v1); toLocal(_v1, _v2, false);
      pl.right.grip.getWorldPosition(_v1); toLocal(_v1, _v3, false);
    }
    for (let i = 0; i < placed.length; i++) {
      const p = placed[i];
      if (p.pop > 0) { p.pop = Math.max(0, p.pop - dt * 2.6); const s = 1 + 0.16 * Math.sin(p.pop * Math.PI * 2) * p.pop; p.mesh.scale.set(s, 1 + (s - 1) * 1.6, s); }
      if (p.kind === 'flames') {
        const e = p.extra, a = t * 11 + p.phase;
        e.scale.set(1 + 0.12 * Math.sin(a * 0.7), 1 + 0.2 * Math.sin(a) + 0.12 * Math.sin(a * 1.73), 1 + 0.1 * Math.sin(a * 1.31));
        e.rotation.y = Math.sin(a * 0.43) * 0.5;
      } else if (p.kind === 'fish') {
        const e = p.extra, a = t * 0.55 + p.phase;
        e.position.x = Math.sin(a) * 0.2; e.position.y = p.model.extra.pos[1] + Math.sin(a * 2.3) * 0.035;
        const target = Math.cos(a) >= 0 ? 0 : Math.PI;
        e.rotation.y += (target - e.rotation.y) * Math.min(1, dt * 5);
      }
      if (touchL && p.model.touch) {
        const a = p.r * ROT, tc = p.model.touch, tx = p.x + tc[2] * Math.sin(a), tz = p.z + tc[2] * Math.cos(a);
        const d1 = (_v2.x - tx) * (_v2.x - tx) + (_v2.y - tc[1]) * (_v2.y - tc[1]) + (_v2.z - tz) * (_v2.z - tz);
        const d2 = (_v3.x - tx) * (_v3.x - tx) + (_v3.y - tc[1]) * (_v3.y - tc[1]) + (_v3.z - tz) * (_v3.z - tz);
        if (Math.min(d1, d2) < 0.3 * 0.3) playTune(p);
      }
    }
    if ((dimT -= dt) <= 0) {
      dimT = 0.5;
      let night = false; try { night = !!ctx.get('sky')?.isNight?.(); } catch { night = false; }
      dimTarget = night ? (warmCount > 0 ? 0.92 : 0.66) : 1;
    }
    if (Math.abs(dim - dimTarget) > 0.004) { dim += (dimTarget - dim) * Math.min(1, dt * 2); furnMat.color.setScalar(dim); }
  }

  // ───────────────────────────── boot ─────────────────────────────
  useFallbackHouse();
  if (!TEST) loadHome();
  buildDom();
  if (!adoptVillage() && TEST) testLayout();
  ctx.on('service', (name) => { if (name === 'village') adoptVillage(); });
  refreshDom();
  ctx.onUpdate(update);

  const api = {
    addCoins: (n = 100) => addCoins(n, null, true),
    buy: (type) => { if (mode === PLACING) cancelPlace(); return startPlacing(BY_ID[type], null); },
    placeAt(type, x = 0, z = 0, rotDeg = 0) { // free, direct placement (house-local metres); false if it would overlap
      const def = BY_ID[type]; if (!def) return false;
      fitPose(def, x, z, Math.round(rotDeg / 45));
      if (!fits(def, fit.r) || overlapsAny(def, fit.x, fit.z, fit.r, null)) return false;
      addItem(def, fit.x, fit.z, fit.r).pop = 1; saveHome(); return true;
    },
    openToolbox(on = true) { if (mode === PLACING) cancelPlace(); setMode(on ? CATALOG_OPEN : IDLE); },
    confirm: confirmPlace, cancel: cancelPlace, sell: sellMoving, rotate: rotatePlacing,
    clear() { clearItems(); saveHome(); },
    state: () => ({
      coins, mode: ['idle', 'catalog', 'placing'][mode], placing: place.def ? { type: place.def.id, x: place.x, z: place.z, rot: place.r * 45, valid: place.valid, moving: !!place.from } : null,
      house: { real: house.real, origin: [house.ox, house.oy, house.oz].map((n) => +n.toFixed(2)), yaw: +house.yaw.toFixed(3), halfX: house.halfX, halfZ: house.halfZ },
      items: placed.map((p) => ({ type: p.def.id, x: p.x, z: p.z, rot: p.r * 45 })),
    }),
    catalog: CATALOG, coins: () => coins,
  };
  window.__lumenBuild = api;
  ctx.provide('build', api);

  if (TEST) {
    const v = params.get('buildtest'); // deferred so main.js has applied ?cam first (the panel opens in front of the head)
    setTimeout(() => {
      if (v === 'panel') setMode(CATALOG_OPEN);
      else if (v === 'kitchen') {
        clearItems();
        const z = -house.halfZ + 0.34;
        [['fridge', -2.72], ['counter', -1.84], ['stove', -0.94], ['sink', 0.0], ['counter', 1.04]].forEach(([id, x]) => api.placeAt(id, x, id === 'fridge' ? z + 0.03 : z, 0));
        api.placeAt('spiceshelf', -1.0, -house.halfZ, 0);
      } else if (v === 'place') { setMode(CATALOG_OPEN); startPlacing(BY_ID.sofa, null); }
    }, 600);
  }
}
