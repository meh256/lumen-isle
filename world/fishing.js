// world/fishing.js — fishing on the pier (OWNER: fishing agent).
// A rod rests on a stand near the end of the pier. Grab it (squeeze), flick it forward (or tap the trigger) to
// cast, wait for the bite, pull the trigger (or yank the rod up) to hook, hold the trigger to reel, then grab the
// dangling fish with the other hand and throw it back. A board on the pier logs the catches.
//
// Draw calls: stand+board frame (1), rod (1), bobber (1), line (1), fish (1), board face (1) = 6.
// No per-frame allocations: everything below works on module-level scratch objects.
//
// Events emitted: 'fish-caught' {species, size, rare, position}, 'fish-released' {species, position},
//   'splash' {position}, 'note' {freq, position} (Lumi dances to it).
// Test hooks: window.__lumenFishing { simulateCast(), simulateBite(), simulateReel(on), state() },
//   ?fishdemo runs cast → bite → hook → reel → catch → release in a loop; ?fishdemo=<state> parks the loop in
//   that state (idle|cast|float|bite|hooked|landed); ?fishrare forces the golden fish.

export async function init(ctx) {
  const { THREE, scene, rig, params } = ctx;
  const V3 = THREE.Vector3, Q = THREE.Quaternion;
  const terrain = ctx.get('terrain');
  if (!terrain || !terrain.pier || !terrain.isWater) { console.warn('[fishing] no pier/terrain: fishing disabled'); return; }
  const interact = ctx.get('interact') || null;

  const TAU = Math.PI * 2, G = 9.81;
  const rand = Math.random, rr = (a, b) => a + rand() * (b - a);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const WL = terrain.waterLevel ?? -0.35;
  const PIER = terrain.pier, LAG = terrain.lagoon || { x: 0, z: -25, radius: 12 };
  const isWater = (x, z) => !!terrain.isWater(x, z);
  const groundH = (x, z) => { const h = terrain.getHeight(x, z); return h === h ? h : -1e3; };
  const WATERC = 0xbfefff, GOLD = 0xffd76a;

  // ───────────────────────── small service wrappers (all optional) ─────────────────────────
  const SFXO = { position: null, volume: 1, pitch: 1 };
  const TONEO = { position: null, duration: 0.5, type: 'glass', volume: 0.4 };
  function sfx(name, pos, volume = 0.5, pitch = 1) {
    const a = ctx.get('audio'); if (!a || !a.play) return;
    SFXO.position = pos; SFXO.volume = volume; SFXO.pitch = pitch;
    try { a.play(name, SFXO); } catch { /* audio optional */ }
  }
  function tone(freq, pos, volume = 0.4, duration = 0.5, type = 'glass') {
    const a = ctx.get('audio'); if (!a || !a.tone) return;
    TONEO.position = pos; TONEO.volume = volume; TONEO.duration = duration; TONEO.type = type;
    try { a.tone(freq, TONEO); } catch { /* audio optional */ }
  }
  function haptic(hand, intensity, ms) {
    if (!hand) return;
    const p = ctx.get('player');
    try { p && p.haptic && p.haptic(hand, intensity, ms); } catch { /* best effort */ }
  }
  const burst = (pos, color, n, speed, up, life, size, grav) => { if (interact && interact.burst) interact.burst(pos, color, n, speed, up, life, size, grav); };
  const ring = (pos, r0, r1, life) => { if (interact && interact.ring) interact.ring(pos, null, WATERC, r0, r1, life); };

  // ───────────────────────── merged vertex-coloured geometry helper ─────────────────────────
  function builder() {
    const pos = [], nor = [], col = [];
    const m = new THREE.Matrix4(), base = new THREE.Matrix4(), e = new THREE.Euler(), q = new Q(), p = new V3(), s = new V3(1, 1, 1), c = new THREE.Color();
    return {
      base(x, y, z, yaw = 0) { base.compose(p.set(x, y, z), q.setFromEuler(e.set(0, yaw, 0)), s); return this; },
      add(geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, colorFn = null) {
        const g = geo.index ? geo.toNonIndexed() : geo;
        m.compose(p.set(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), s).premultiply(base);
        const P0 = g.attributes.position.array.slice();           // local positions for colorFn
        g.applyMatrix4(m);
        const P = g.attributes.position.array, N = g.attributes.normal.array;
        for (let i = 0; i < P.length; i += 3) {
          c.set(colorFn ? colorFn(P0[i], P0[i + 1], P0[i + 2]) : color);
          pos.push(P[i], P[i + 1], P[i + 2]); nor.push(N[i], N[i + 1], N[i + 2]); col.push(c.r, c.g, c.b);
        }
        if (g !== geo) g.dispose(); geo.dispose();
        return this;
      },
      build() {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        return g;
      },
    };
  }
  const propMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const WOOD = 0x8a5a36, WOOD_D = 0x5f3d26, BRASS = 0xd8b25a;

  // ───────────────────────── layout on the pier ─────────────────────────
  const deckY = PIER.y, endZ = PIER.zEnd;
  const STAND = new V3(PIER.x + 0.55, deckY, endZ + 1.55);
  const BOARD = new V3(PIER.x - 0.62, deckY, endZ + 3.3), BOARD_YAW = 1.05;       // faces across / up the pier
  const ROD_ELEV = 35 * Math.PI / 180, ROD_LEN = 1.42;
  const ROD_DIR = new V3(0, Math.sin(ROD_ELEV), -Math.cos(ROD_ELEV));              // rod axis in rod-local space
  const TIP_LOCAL = ROD_DIR.clone().multiplyScalar(ROD_LEN);
  const REEL_LOCAL = new V3(0, 0.2 * ROD_DIR.y - 0.045 * Math.cos(ROD_ELEV), 0.2 * ROD_DIR.z - 0.045 * Math.sin(ROD_ELEV));
  const HOME_POS = new V3(STAND.x, deckY + 0.86, STAND.z);
  const HOME_QUAT = new Q().setFromEuler(new THREE.Euler(0.6, -0.75, 0, 'YXZ'));   // leaning out over the water
  const DEMO_POS = new V3(PIER.x + 0.25, deckY + 1.12, endZ + 0.75);
  const DEMO_QUAT = new Q().setFromEuler(new THREE.Euler(0.12, -0.3, 0, 'YXZ'));

  // stand + board frame (static, one draw call)
  {
    const b = builder();
    b.base(STAND.x, STAND.y, STAND.z, -0.75);
    b.add(new THREE.CylinderGeometry(0.15, 0.18, 0.06, 8), WOOD_D, 0, 0.03, 0);
    b.add(new THREE.CylinderGeometry(0.032, 0.045, 0.76, 6), WOOD, 0, 0.42, 0.02);
    b.add(new THREE.BoxGeometry(0.03, 0.13, 0.05), WOOD_D, -0.04, 0.84, 0.02);     // cradle fork
    b.add(new THREE.BoxGeometry(0.03, 0.13, 0.05), WOOD_D, 0.04, 0.84, 0.02);
    b.add(new THREE.BoxGeometry(0.11, 0.03, 0.05), WOOD_D, 0, 0.79, 0.02);
    b.base(BOARD.x, BOARD.y, BOARD.z, BOARD_YAW);
    b.add(new THREE.CylinderGeometry(0.03, 0.04, 1.62, 6), WOOD, -0.36, 0.81, -0.055);
    b.add(new THREE.CylinderGeometry(0.03, 0.04, 1.62, 6), WOOD, 0.36, 0.81, -0.055);
    b.add(new THREE.BoxGeometry(0.84, 0.6, 0.035), WOOD_D, 0, 1.27, 0);
    b.add(new THREE.BoxGeometry(0.92, 0.05, 0.11), WOOD, 0, 1.6, 0, 0.25, 0, 0);     // little roof
    b.add(new THREE.ConeGeometry(0.045, 0.07, 5), BRASS, -0.36, 1.66, 0);
    b.add(new THREE.ConeGeometry(0.045, 0.07, 5), BRASS, 0.36, 1.66, 0);
    const mesh = new THREE.Mesh(b.build(), propMat);
    mesh.name = 'fishing-props'; mesh.matrixAutoUpdate = false; mesh.updateMatrix();
    scene.add(mesh);
  }

  // rod (grabbable). Local frame = controller ray frame: -Z is "pointing", the rod rises 35° above it.
  const rod = (() => {
    const b = builder(), rx = ROD_ELEV - Math.PI / 2, d = ROD_DIR;
    const along = (s, off = 0) => [0, d.y * s - off * Math.cos(ROD_ELEV), d.z * s - off * Math.sin(ROD_ELEV)];
    let p = along(0.02); b.add(new THREE.CylinderGeometry(0.017, 0.02, 0.27, 7), 0xcaa46e, p[0], p[1], p[2], rx);          // cork grip
    p = along(-0.125); b.add(new THREE.CylinderGeometry(0.023, 0.021, 0.025, 7), BRASS, p[0], p[1], p[2], rx);            // butt cap
    p = along(0.165); b.add(new THREE.CylinderGeometry(0.019, 0.019, 0.03, 7), BRASS, p[0], p[1], p[2], rx);
    p = along(0.18 + (ROD_LEN - 0.18) / 2); b.add(new THREE.CylinderGeometry(0.0035, 0.0095, ROD_LEN - 0.18, 5), 0x2f5d6b, p[0], p[1], p[2], rx);   // blank
    p = along(0.2, 0.05); b.add(new THREE.CylinderGeometry(0.04, 0.04, 0.032, 10), BRASS, p[0], p[1], p[2], 0, 0, Math.PI / 2);                  // reel
    b.add(new THREE.CylinderGeometry(0.03, 0.03, 0.04, 8), 0x7b4a2c, p[0], p[1], p[2], 0, 0, Math.PI / 2);
    b.add(new THREE.BoxGeometry(0.03, 0.012, 0.06), 0x3b2a20, p[0] + 0.03, p[1], p[2]);                                                      // crank
    b.add(new THREE.SphereGeometry(0.012, 6, 4), 0xff7755, p[0] + 0.045, p[1], p[2] + 0.028);
    for (const s of [0.55, 0.9, 1.18]) { p = along(s, 0.012); b.add(new THREE.TorusGeometry(0.009, 0.0025, 4, 6), BRASS, p[0], p[1], p[2], rx + Math.PI / 2); }
    p = along(ROD_LEN); b.add(new THREE.SphereGeometry(0.009, 6, 4), 0xffe9a0, p[0], p[1], p[2]);
    const mesh = new THREE.Mesh(b.build(), propMat);
    mesh.name = 'fishing-rod'; mesh.frustumCulled = false;
    mesh.position.copy(HOME_POS); mesh.quaternion.copy(HOME_QUAT);
    scene.add(mesh);
    return mesh;
  })();
  let rodBody = null;
  try { if (interact && interact.addGrabbable) rodBody = interact.addGrabbable(rod, { kind: 'rod', radius: 0.03, grabRadius: 0.2, snap: true, mass: 0.4, pitch: 1.3, throwBoost: 0, color: 0xffe9a0 }); }
  catch (e) { console.warn('[fishing] rod not grabbable', e); }

  // bobber
  const bobber = (() => {
    const b = builder();
    b.add(new THREE.SphereGeometry(0.036, 8, 6), 0xffffff, 0, 0, 0, 0, 0, 0, (x, y) => (y > 0.004 ? 0xff4a3a : 0xfff6e8));
    b.add(new THREE.CylinderGeometry(0.004, 0.004, 0.06, 4), 0xffe36a, 0, 0.05, 0);
    const mesh = new THREE.Mesh(b.build(), propMat);
    mesh.name = 'fishing-bobber'; mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  })();

  // line
  const LN = 24;
  const linePos = new Float32Array(LN * 3);
  const lineAttr = new THREE.BufferAttribute(linePos, 3); lineAttr.setUsage(THREE.DynamicDrawUsage);
  const lineGeo = new THREE.BufferGeometry(); lineGeo.setAttribute('position', lineAttr);
  const lineMat = new THREE.LineBasicMaterial({ color: 0xf2f8ff });
  const line = new THREE.Line(lineGeo, lineMat);
  line.name = 'fishing-line'; line.frustumCulled = false;
  scene.add(line);

  // fish (same silhouette + shading model as the lagoon school in life.js, single mesh)
  const fishMat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uPhase: { value: 0 }, uAmp: { value: 1 }, uGlow: { value: 1 }, uWater: { value: WL },
      uColor: { value: new THREE.Color(1, 0.5, 0.1) }, uDeep: { value: new THREE.Color(0.05, 0.4, 0.5) },
    }]),
    fog: true, side: THREE.DoubleSide, transparent: true,           // transparent only so it sorts after the lagoon surface
    vertexShader: /* glsl */`
      attribute float aShade;
      uniform float uPhase; uniform float uAmp; uniform float uGlow; uniform float uWater; uniform vec3 uColor; uniform vec3 uDeep;
      varying vec3 vCol;
      #include <fog_pars_vertex>
      void main() {
        vec3 p = position;
        float tail = smoothstep(0.16, -0.3, p.z);
        p.x += sin(uPhase - p.z * 9.0) * (0.012 + 0.07 * tail) * uAmp;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        float under = clamp((uWater - wp.y) * 0.7, 0.0, 0.8);
        vec3 c = uColor * aShade * uGlow * mix(vec3(1.0), vec3(0.5, 0.85, 0.95), under);
        vCol = mix(c, uDeep, under * 0.5);
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vCol;
      #include <common>
      #include <fog_pars_fragment>
      void main() {
        gl_FragColor = vec4(vCol, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const FISH_NOSE = 0.22, FISH_LEN = 0.49;       // metres at scale 1
  const fish = (() => {
    const pos = [], sh = [];
    const tri = (a, b, c, k) => { pos.push(...a, ...b, ...c); sh.push(k, k, k); };
    const N = [0, 0, 0.22], T = [0, 0, -0.15], U = [0, 0.08, 0.04], D = [0, -0.065, 0.04], Lf = [-0.058, 0, 0.04], Rt = [0.058, 0, 0.04];
    tri(N, U, Rt, 1); tri(N, Lf, U, 1); tri(N, Rt, D, 0.8); tri(N, D, Lf, 0.8);
    tri(T, Rt, U, 1); tri(T, U, Lf, 1); tri(T, D, Rt, 0.8); tri(T, Lf, D, 0.8);
    tri([0, 0, -0.12], [0, 0.07, -0.27], [0, -0.03, -0.22], 1.35); tri([0, 0, -0.12], [0, -0.03, -0.22], [0, -0.07, -0.27], 1.2);
    tri([0.01, -0.01, 0.06], [0.11, -0.03, -0.02], [0.03, -0.01, -0.02], 1.25); tri([-0.01, -0.01, 0.06], [-0.03, -0.01, -0.02], [-0.11, -0.03, -0.02], 1.25);
    tri([0, 0.06, 0.07], [0, 0.11, -0.03], [0, 0.055, -0.06], 1.3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aShade', new THREE.Float32BufferAttribute(sh, 1));
    const mesh = new THREE.Mesh(g, fishMat);
    mesh.name = 'fishing-fish'; mesh.frustumCulled = false; mesh.renderOrder = 2.6; mesh.visible = false;
    mesh.position.set(LAG.x, WL - 0.6, LAG.z);
    scene.add(mesh);
    return mesh;
  })();
  let fishBody = null;
  try {
    if (interact && interact.addGrabbable) {
      fishBody = interact.addGrabbable(fish, { kind: 'fish', radius: 0.07, grabRadius: 0.13, mass: 0.3, restitution: 0.25, rollDamp: 5, density: 0.8, throwBoost: 1, pitch: 1.5, color: 0xffb060 });
      fishBody.frozen = true;
    }
  } catch (e) { console.warn('[fishing] fish not grabbable', e); }

  // ───────────────────────── species + catch log board ─────────────────────────
  const SPECIES = [
    { name: 'Sunfin', color: [1.0, 0.36, 0.06], min: 18, max: 46 },
    { name: 'Amber Darter', color: [1.0, 0.68, 0.1], min: 14, max: 34 },
    { name: 'Pearl Koi', color: [1.0, 0.95, 0.88], min: 30, max: 68 },
    { name: 'Ember Tetra', color: [0.95, 0.18, 0.12], min: 12, max: 28 },
    { name: 'Glimmer Minnow', color: [0.3, 0.95, 1.0], min: 10, max: 24 },
    { name: 'Dusk Betta', color: [0.7, 0.5, 1.0], min: 20, max: 44 },
  ];
  const RARE = { name: 'Golden Lumenfish', color: [1.0, 0.6, 0.07], min: 42, max: 78, rare: true };
  const LOG_KEY = 'lumen-fishing-log', PERSIST = !params.has('fishdemo');
  const log = { total: 0, best: 0, items: [] };            // items: newest first, {n, s, r}
  if (PERSIST) {
    try {
      const j = JSON.parse(localStorage.getItem(LOG_KEY) || 'null');
      if (j && Array.isArray(j.items)) { log.total = j.total | 0; log.best = +j.best || 0; log.items = j.items.slice(0, 5).filter((i) => i && typeof i.n === 'string'); }
    } catch { /* no storage */ }
  }
  const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 360;
  const g2 = canvas.getContext('2d');
  const boardTex = new THREE.CanvasTexture(canvas);
  boardTex.colorSpace = THREE.SRGBColorSpace; boardTex.generateMipmaps = false; boardTex.minFilter = THREE.LinearFilter;
  function drawBoard() {
    if (!g2) return;
    g2.fillStyle = '#f3e3bf'; g2.fillRect(0, 0, 512, 360);
    g2.strokeStyle = '#8a5a36'; g2.lineWidth = 6; g2.strokeRect(7, 7, 498, 346);
    g2.fillStyle = '#4a2f1c'; g2.textBaseline = 'middle';
    g2.font = 'bold 40px Georgia, serif'; g2.textAlign = 'left'; g2.fillText('Catch Log', 26, 44);
    g2.font = 'bold 30px Georgia, serif'; g2.textAlign = 'right'; g2.fillText(`Total: ${log.total}`, 486, 46);
    g2.fillStyle = '#8a5a36'; g2.fillRect(24, 74, 464, 3);
    if (!log.items.length) {
      g2.fillStyle = '#7a6248'; g2.font = 'italic 26px Georgia, serif'; g2.textAlign = 'center';
      g2.fillText('Grab the rod, flick to cast,', 256, 150); g2.fillText('trigger to hook and reel.', 256, 190);
    }
    for (let i = 0; i < log.items.length && i < 5; i++) {
      const it = log.items[i], y = 108 + i * 44;
      if (it.r) { g2.fillStyle = 'rgba(255,200,60,0.4)'; g2.fillRect(18, y - 20, 476, 40); }
      g2.fillStyle = it.r ? '#a86a00' : '#4a2f1c';
      g2.font = `${i === 0 ? 'bold ' : ''}28px Georgia, serif`;
      g2.textAlign = 'left'; g2.fillText((it.r ? '★ ' : '') + it.n, 28, y);
      g2.textAlign = 'right'; g2.fillText(`${it.s} cm`, 484, y);
    }
    g2.fillStyle = '#7a6248'; g2.font = '22px Georgia, serif'; g2.textAlign = 'center';
    if (log.best > 0) g2.fillText(`Biggest so far: ${log.best} cm`, 256, 334);
    boardTex.needsUpdate = true;
  }
  drawBoard();
  {
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.78, 0.548), new THREE.MeshBasicMaterial({ map: boardTex, color: 0xd9d9d9 }));
    face.name = 'fishing-board';
    face.position.set(BOARD.x + Math.sin(BOARD_YAW) * 0.02, BOARD.y + 1.27, BOARD.z + Math.cos(BOARD_YAW) * 0.02);
    face.rotation.y = BOARD_YAW; face.matrixAutoUpdate = false; face.updateMatrix();
    scene.add(face);
  }

  // ───────────────────────── state ─────────────────────────
  const S = {
    state: 'idle', t: 0,            // idle | cast | float | bite | hooked | landed | retrieve
    L: 0.35,                        // free line length while the bobber hangs from the tip
    wait: 0, nib: 0, dip: 0,
    r: 0, ang: 0, tension: 0, run: 0, nextRun: 2, fightT: 0, fightPh: 0,
    clickT: 0, hapT: 0, ringT: 0, armed: false, peak: 0, heldT: 0, hand: null, pendingBite: false, casts: 0,
  };
  const F = { mode: 'hidden', t: 0, sp: SPECIES[0], rare: false, size: 20, scale: 0.5, yaw: 0, phase: 0, landT: 0, splashed: false, flopT: 0, sparkT: 0 };
  const IN = { held: false, trig: false, trigDown: false, crank: 0, hand: null, real: false, prevTrig: false };
  const SIM = { held: params.has('fishdemo'), trig: false, trigDown: false };
  const DEMO = params.has('fishdemo'), DEMO_HOLD = params.get('fishdemo') || '', FORCE_RARE = params.has('fishrare');
  const NIB_AT = [1.7, 1.05, 0.45];

  const tip = new V3(), tipPrevL = new V3(), tipVel = new V3(), peakVel = new V3(), point = new V3();
  const P = new V3(), pv = new V3(), prevP = new V3();           // bobber / line end
  const fpos = new V3(), fprev = new V3();                        // fish position while it is on the line
  const reelW = new V3();
  const _a = new V3(), _b = new V3(), _c = new V3(), _q = new Q(), _q2 = new Q();
  const UP = new V3(0, 1, 0), ZP = new V3(0, 0, 1), YP = new V3(0, 1, 0);
  let skyT = 0, dim = 1, dimTo = 1;
  let tipOk = 0;                                                  // frames of valid tip history
  P.copy(TIP_LOCAL).applyQuaternion(HOME_QUAT).add(HOME_POS); P.y -= 0.35;

  const enter = (s) => { S.state = s; S.t = 0; };
  ctx.on('teleport', () => { tipOk = 0; });
  ctx.on('snapturn', () => { tipOk = 0; });
  ctx.on('splash', (d) => { if (d && d.object === fish) F.splashed = true; });

  // jingle queue (fixed size, no allocations)
  const JQ = []; for (let i = 0; i < 10; i++) JQ.push({ t: -1, f: 0, v: 0 });
  let now = 0;
  function queueTone(delay, f, v) { for (let i = 0; i < JQ.length; i++) if (JQ[i].t < 0) { JQ[i].t = now + delay; JQ[i].f = f; JQ[i].v = v; return; } }

  // ───────────────────────── fish helpers ─────────────────────────
  function setFishScale(k) { fish.scale.setScalar(F.scale * k); }
  function hideFish() { F.mode = 'hidden'; fish.visible = false; if (fishBody) { fishBody.frozen = true; fishBody.asleep = true; fishBody.vel.set(0, 0, 0); } }
  function spawnFish() {
    const rare = FORCE_RARE || rand() < 0.05;
    const sp = rare ? RARE : SPECIES[(rand() * SPECIES.length) | 0];
    F.sp = sp; F.rare = rare;
    F.size = Math.round(sp.min + (sp.max - sp.min) * Math.pow(rand(), 1.6));
    F.scale = F.size / (FISH_LEN * 100);
    fishMat.uniforms.uColor.value.setRGB(sp.color[0], sp.color[1], sp.color[2]);
    // start a few metres out, on the lagoon side of the bobber
    let a = Math.atan2(LAG.x - P.x, LAG.z - P.z) + rr(-1.2, 1.2), d = 3.4;
    for (let k = 0; k < 6 && !isWater(P.x + Math.sin(a) * d, P.z + Math.cos(a) * d); k++) { d *= 0.7; a += 0.5; }
    fpos.set(P.x + Math.sin(a) * d, WL - 0.7, P.z + Math.cos(a) * d); fprev.copy(fpos);
    F.yaw = a + Math.PI; F.mode = 'line'; F.t = 0; F.landT = 0;
    fish.visible = true; setFishScale(1);
    if (fishBody) { fishBody.frozen = true; fishBody.asleep = true; fishBody.radius = fishBody.foot = fishBody.half = fishBody.bound = Math.max(0.035, 0.085 * F.scale); }
  }
  function faceFish(dt, rate) {       // turn toward the direction of travel
    const dx = fpos.x - fprev.x, dz = fpos.z - fprev.z;
    if (dx * dx + dz * dz > 1e-8) {
      let dy = Math.atan2(dx, dz) - F.yaw;
      dy -= Math.round(dy / TAU) * TAU;
      F.yaw += dy * Math.min(1, rate * dt);
    }
    fprev.copy(fpos);
    fish.position.copy(fpos);
    fish.quaternion.setFromAxisAngle(UP, F.yaw);
  }
  function fishEscape(sound) {        // fish on the line swims away
    if (F.mode !== 'line') return;
    F.mode = 'swimoff'; F.t = 0;
    _a.set(fpos.x - tip.x, 0, fpos.z - tip.z);
    F.yaw = Math.atan2(_a.x, _a.z) + rr(-0.6, 0.6);
    if (sound) sfx('bubble', fpos, 0.5, 0.8);
  }
  function freeFish(vx, vy, vz) {     // hand the fish to the physics sim (dropped / unhooked)
    F.mode = 'free'; F.t = 0; F.landT = 0; F.splashed = false;
    if (!fishBody) { F.mode = 'swimoff'; fpos.copy(fish.position); fpos.y = Math.min(fpos.y, WL - 0.1); return; }
    fishBody.frozen = false; fishBody.asleep = false; fishBody.still = 0; fishBody.inWater = false;
    fishBody.vel.set(vx, vy, vz); fishBody.angVel.set(0, 0, 0);
  }
  function hopToWater() {             // flop from dry land back into the lagoon
    const b = fishBody, x = b.pos.x, z = b.pos.z;
    let tx = LAG.x, tz = LAG.z, found = false;
    for (let r = 0.6; r < 14 && !found; r += 0.6) {
      for (let k = 0; k < 8; k++) {
        const a = k * TAU / 8, px = x + Math.sin(a) * (r + 0.6), pz = z + Math.cos(a) * (r + 0.6);
        if (isWater(px, pz) && isWater(x + Math.sin(a) * (r + 1.2), z + Math.cos(a) * (r + 1.2))) { tx = px; tz = pz; found = true; break; }
      }
    }
    const dx = tx - x, dz = tz - z, d = Math.hypot(dx, dz), T = clamp(d / 3.5, 0.75, 1.7);
    b.asleep = false; b.still = 0; b.frozen = false;
    b.vel.set(dx / T, (WL - b.pos.y + 0.5 * G * T * T) / T, dz / T);
    sfx('throw', b.pos, 0.4, 1.4);
  }

  // ───────────────────────── catch ─────────────────────────
  function celebrate() {
    const sp = F.sp;
    log.total++; log.best = Math.max(log.best, F.size);
    log.items.unshift({ n: sp.name, s: F.size, r: !!F.rare }); if (log.items.length > 5) log.items.length = 5;
    drawBoard();
    if (PERSIST) { try { localStorage.setItem(LOG_KEY, JSON.stringify(log)); } catch { /* no storage */ } }
    const seq = F.rare ? [523.25, 659.25, 783.99, 1046.5, 1318.5, 1568, 2093] : [523.25, 659.25, 783.99, 1046.5];
    for (let i = 0; i < seq.length; i++) queueTone(0.05 + i * (F.rare ? 0.1 : 0.12), seq[i], 0.42);
    if (F.rare) {
      sfx('chime', P, 0.9, 1.2); sfx('sparkle', P, 0.8, 1);
      burst(P, GOLD, 26, 2.2, 0.6, 1.3, 0.02, 0.35);
      if (interact && interact.ring) interact.ring(P, null, GOLD, 0.05, 0.8, 1.0);
    } else burst(P, 0xfff0c8, 10, 1.4, 0.7, 0.7, 0.016, 0.6);
    haptic(S.hand, 1, 160);
    const position = P.clone();
    ctx.emit('fish-caught', { species: sp.name, size: F.size, rare: !!F.rare, position, total: log.total });
    ctx.emit('note', { freq: 783.99, position });            // Lumi dances over, the stones hum back
    try { const life = ctx.get('life'); if (life && life.attractTo) life.attractTo(position); } catch { /* optional */ }
  }

  // ───────────────────────── line actions ─────────────────────────
  function waterSplash(pos, k, emit) {
    _c.set(pos.x, WL + 0.02, pos.z);
    ring(_c, 0.06, 0.5 + 0.6 * k, 1.0); ring(_c, 0.04, 0.9 + 0.9 * k, 1.5);
    burst(_c, WATERC, 5 + ((k * 9) | 0), 1.2 + 1.6 * k, 0.95, 0.6, 0.016);
    sfx('splash', _c, clamp(0.25 + 0.5 * k, 0, 1), 1.5 - 0.5 * k);
    if (emit) ctx.emit('splash', { position: _c.clone() });
  }
  function launch(vx, vy, vz) {
    P.copy(tip); pv.set(vx, vy, vz);
    enter('cast'); S.casts++;
    sfx('whoosh', tip, 0.4, 1.6); haptic(S.hand, 0.7, 60);
  }
  function castPointing(speed) {      // medium cast straight along where the rod points
    _a.set(0, 0, -1).applyQuaternion(rod.quaternion); _a.y = 0;
    if (_a.lengthSq() < 1e-4) _a.set(0, 0, -1);
    _a.normalize();
    launch(_a.x * speed * 0.85, speed * 0.53, _a.z * speed * 0.85);
  }
  function startFloat(fresh) {
    enter('float');
    P.y = WL; pv.set(0, 0, 0);
    S.wait = S.pendingBite ? 0.6 : rr(3, 12); S.pendingBite = false; S.nib = 0; S.dip = fresh ? -0.07 : 0.05; S.tension = 0;
    _a.set(P.x - tip.x, 0, P.z - tip.z); S.r = _a.length();
  }
  function startBite() {
    if (F.mode !== 'line') {
      if (F.mode !== 'hidden') { S.wait = 1.5; return; }       // the one fish is still busy elsewhere
      spawnFish(); fpos.set(P.x, WL - 0.3, P.z); fprev.copy(fpos);
    }
    enter('bite');
    waterSplash(P, 0.35, false);
    haptic(S.hand, 1, 140); S.hapT = 0.18;
  }
  function hook() {
    enter('hooked');
    _a.set(P.x - tip.x, 0, P.z - tip.z);
    S.r = Math.max(2.2, _a.length()); S.ang = Math.atan2(_a.x, _a.z);
    S.tension = 0.2; S.run = 0.5; S.nextRun = rr(2, 3.5); S.fightT = 0; S.fightPh = rand() * TAU;
    sfx('pickup', tip, 0.6, 1.3); tone(659.25, tip, 0.3, 0.3, 'pluck');
    haptic(S.hand, 0.9, 90);
  }
  function land() {
    enter('landed');
    waterSplash(fpos, 0.7, true);
    P.copy(fpos); P.y = WL; prevP.copy(P);
    _a.copy(tip).sub(P); S.L = _a.length();
    _a.y = 0; _a.normalize();
    pv.set(_a.x * 1.2, 3.2, _a.z * 1.2);
    S.tension = 0; S.flop = 0;
    celebrate();
  }
  function unhook() {                 // let a dangling fish drop
    if (F.mode === 'line') freeFish(pv.x * 0.5, Math.min(pv.y, 0.5), pv.z * 0.5);
    S.L = Math.min(S.L, 0.6); enter('idle');
  }
  function dropLine() {               // rod let go / line lost: abandon whatever is on it
    if (S.state === 'landed') { unhook(); return; }
    if (S.state === 'bite' || S.state === 'hooked' || S.state === 'float') fishEscape(S.state !== 'float');
    if (S.state !== 'idle') enter('retrieve');
  }

  // pendulum: P hangs from the tip on a line of length L (position based, so rod motion swings it)
  function swing(dt, L) {
    prevP.copy(P);
    pv.y -= G * dt; pv.multiplyScalar(1 - Math.min(1, 1.4 * dt));
    P.addScaledVector(pv, dt);
    _a.copy(P).sub(tip);
    const d = _a.length();
    if (d > L) P.copy(tip).addScaledVector(_a, L / d);
    if (dt > 1e-5) { pv.copy(P).sub(prevP).multiplyScalar(1 / dt); const sp = pv.length(); if (sp > 14) pv.multiplyScalar(14 / sp); }
  }

  // ───────────────────────── input ─────────────────────────
  function readInput(dt) {
    const h = rodBody && rodBody.held ? rodBody.held : null;
    IN.real = !!h; IN.held = !!h || SIM.held; IN.crank = 0;
    let trig = false;
    if (h) {
      const player = ctx.get('player');
      const c = h.c || (player && player.controllers ? player.controllers[h.i] : null);
      IN.hand = h.key || (c && c.handedness) || null;
      const B = c && c.buttons;
      trig = !!(B && B.trigger && B.trigger.pressed) && !h.viaTrigger;
      // the other hand cranking beside the reel also reels
      const o = player && player.controllers ? player.controllers[1 - h.i] : null;
      if (o && o.grip && o.connected !== false && o.grip.visible !== false && o.velocity && c && c.velocity) {
        const e = o.grip.matrixWorld.elements;
        reelW.copy(REEL_LOCAL).applyQuaternion(rod.quaternion).add(rod.position);
        const dx = e[12] - reelW.x, dy = e[13] - reelW.y, dz = e[14] - reelW.z;
        if (dx * dx + dy * dy + dz * dz < 0.3 * 0.3) {
          const rel = _a.copy(o.velocity).sub(c.velocity).length();
          if (rel > 0.3) IN.crank = Math.min(1, rel / 1.1);
        }
      }
      if (h.pulling) S.heldT = 0; else S.heldT += dt;
    } else { IN.hand = null; S.heldT = SIM.held ? 1 : 0; }
    IN.trigDown = (trig && !IN.prevTrig) || SIM.trigDown;
    IN.prevTrig = trig; SIM.trigDown = false;
    IN.trig = trig || SIM.trig;
    S.hand = IN.hand;
  }

  // ───────────────────────── per-state updates ─────────────────────────
  function updateIdle(dt) {
    S.L = Math.max(0.35, S.L - 3 * dt);
    swing(dt, S.L);
    if (!IN.held || S.heldT < 0.35 || tipOk < 4) { S.armed = false; return; }
    if (IN.trigDown) {
      const pl = IN.real ? ctx.get('player') : null;
      if (!(pl && (pl.uiHover || pl.menuOpen))) { castPointing(8.5); return; }
    }
    // flick detection: tip speed peaks while moving toward where the rod points, cast as it starts to slow
    const sp = tipVel.length();
    point.set(0, 0, -1).applyQuaternion(rod.quaternion); point.y = 0; point.normalize();
    const fwd = tipVel.x * point.x + tipVel.z * point.z;
    if (!S.armed) {
      if (sp > 3.0 && fwd > 1.4) { S.armed = true; S.peak = sp; peakVel.copy(tipVel); }
    } else if (sp > S.peak && fwd > 0) { S.peak = sp; peakVel.copy(tipVel); }
    else if (sp < S.peak * 0.8) {
      S.armed = false;
      const hs = Math.hypot(peakVel.x, peakVel.z) || 1;
      const speed = clamp(S.peak * 1.35, 4.5, 12.5), el = clamp(0.5 + Math.atan2(peakVel.y, hs) * 0.35, 0.3, 0.8);
      const ch = Math.cos(el) * speed / hs;
      launch(peakVel.x * ch, Math.sin(el) * speed, peakVel.z * ch);
    }
  }
  function updateCast(dt) {
    pv.y -= G * dt; pv.multiplyScalar(1 - Math.min(1, 0.25 * dt));
    P.addScaledVector(pv, dt);
    _a.copy(P).sub(tip);
    const d = _a.length();
    if (d > 16) { P.copy(tip).addScaledVector(_a, 16 / d); pv.x *= 0.8; pv.z *= 0.8; }
    if (P.y <= WL + 0.02 && isWater(P.x, P.z)) { waterSplash(P, 0.3, true); haptic(S.hand, 0.3, 30); startFloat(true); }
    else if (P.y <= groundH(P.x, P.z) + 0.03 || P.y < WL - 3 || S.t > 6) { sfx('impact', P, 0.3, 1.6); enter('retrieve'); S.t = -0.35; }
  }
  function updateRetrieve(dt) {
    if (S.t < 0) return;                 // brief pause where it landed
    _a.copy(tip).sub(P);
    const d = _a.length(), step = Math.max(9, d * 4) * dt;
    if (d < 0.45 || d <= step) { enter('idle'); S.L = Math.max(0.35, Math.min(0.5, d)); pv.set(0, 0, 0); return; }
    P.addScaledVector(_a, step / d);
    P.y += Math.sin(Math.min(1, d / 4) * Math.PI) * 1.5 * dt;
  }
  function reelClicks(dt, pitch) {
    S.clickT -= dt;
    if (S.clickT <= 0) { S.clickT = 0.085; sfx('pop', rod.position, 0.14, pitch); }
  }
  function updateFloat(dt, t) {
    const reeling = IN.trig || IN.crank > 0.05;
    _a.set(tip.x - P.x, 0, tip.z - P.z);
    const d = _a.length();
    if (d > 19) { dropLine(); return; }
    if (reeling) {                       // wind an empty line back in
      if (F.mode === 'line') { fishEscape(false); }
      S.wait = Math.max(S.wait, 2.5); S.nib = 0;
      const step = 4.5 * (IN.trig ? 1 : IN.crank) * dt;
      reelClicks(dt, 2.2);
      if (d < 1.4) { enter('retrieve'); return; }
      P.x += _a.x / d * step; P.z += _a.z / d * step;
      if (!isWater(P.x, P.z)) { enter('retrieve'); return; }
      S.ringT -= dt; if (S.ringT <= 0) { S.ringT = 0.3; _c.set(P.x, WL + 0.02, P.z); ring(_c, 0.04, 0.3, 0.6); }
    } else {
      S.wait -= dt;
      if (S.wait < 3.2 && F.mode === 'hidden') spawnFish();
      if (S.nib < NIB_AT.length && S.wait < NIB_AT[S.nib] && F.mode === 'line') {
        S.nib++; S.dip = -0.055;
        haptic(S.hand, 0.22, 25);
        sfx('bubble', P, 0.45, 1.2);
        _c.set(P.x, WL + 0.02, P.z); ring(_c, 0.04, 0.3, 0.7);
      }
      if (S.wait <= 0) { startBite(); if (S.state !== 'float') return; }
    }
    S.dip += (0 - S.dip) * Math.min(1, 5 * dt);
    P.y = WL + 0.006 + Math.sin(t * 2.3) * 0.01 + S.dip;
    // the fish noses in toward the bait and circles it
    if (F.mode === 'line') {
      const k = clamp((3.2 - S.wait) / 1.4, 0, 1), a = t * 1.7;
      _b.set(P.x + Math.sin(a) * 0.3 * (1 - S.dip * -8), WL - 0.55 + 0.3 * k, P.z + Math.cos(a) * 0.3);
      fpos.lerp(_b, 1 - Math.exp(-(0.9 + 2.2 * k) * dt));
      F.phase += dt * 9;
      faceFish(dt, 5);
    }
  }
  function updateBite(dt, t) {
    P.y += (WL - 0.17 + Math.sin(t * 31) * 0.02 - P.y) * Math.min(1, 14 * dt);
    _b.set(P.x + Math.sin(t * 9) * 0.12, WL - 0.42, P.z + Math.cos(t * 7) * 0.12);
    fpos.lerp(_b, Math.min(1, 8 * dt));
    F.phase += dt * 30; faceFish(dt, 8);
    S.hapT -= dt; if (S.hapT <= 0) { S.hapT = 0.16; haptic(S.hand, 0.65, 70); }
    S.ringT -= dt; if (S.ringT <= 0) { S.ringT = 0.25; _c.set(P.x, WL + 0.02, P.z); ring(_c, 0.05, 0.5, 0.7); }
    const yank = tipOk > 3 && tipVel.y > 2.3 && IN.real;        // a sharp upward lift also sets the hook
    if (IN.trigDown || IN.trig && SIM.trig || yank) { hook(); return; }
    if (S.t > 1.5) {                                             // too slow: it steals the bait
      fishEscape(true); haptic(S.hand, 0.2, 40);
      startFloat(false);
    }
  }
  function updateHooked(dt, t) {
    S.fightT += dt;
    const reeling = IN.trig || IN.crank > 0.05, reelK = IN.trig ? 1 : IN.crank;
    // the fish makes runs: reeling against a run strains the line
    S.nextRun -= dt;
    if (S.run > 0) S.run -= dt;
    else if (S.nextRun <= 0) { S.run = rr(0.9, 1.6) * (0.8 + F.scale * 0.5); S.nextRun = S.run + rr(1.6, 3.2); haptic(S.hand, 0.9, 110); sfx('splash', fpos, 0.3, 1.7); }
    const running = S.run > 0;
    if (reeling) {
      S.r -= (running ? 0.35 : 1.75) * reelK * dt;
      S.tension += (running ? 0.62 : -0.25) * dt;
      reelClicks(dt, 2.2 + S.tension * 1.6);
    } else {
      S.r += (running ? 1.3 : 0.12) * dt;
      S.tension -= 0.8 * dt;
    }
    S.tension = clamp(S.tension, 0.12, 1.05);
    S.r = Math.min(S.r, 15);
    if (S.tension >= 1) {                                        // snapped free
      sfx('impact', tip, 0.6, 2.2); tone(196, tip, 0.3, 0.4, 'pluck');
      haptic(S.hand, 1, 60);
      fishEscape(true); S.tension = 0;
      if (isWater(P.x, P.z)) startFloat(false); else enter('retrieve');
      return;
    }
    if (S.r < 1.9) { land(); return; }
    // darting side to side around the bearing from the rod tip
    const A = Math.min(1.9, 0.42 * S.r) * (running ? 1.25 : 1);
    const lat = A * (Math.sin(S.fightT * 2.1 + S.fightPh) * 0.7 + Math.sin(S.fightT * 4.7 + S.fightPh * 2) * 0.3);
    const a = S.ang + lat / Math.max(1.5, S.r);
    const near = clamp((4 - S.r) / 2.5, 0, 1);
    fpos.set(tip.x + Math.sin(a) * S.r, WL - 0.34 + 0.2 * near + Math.sin(S.fightT * 3.3) * 0.08, tip.z + Math.cos(a) * S.r);
    F.phase += dt * (running ? 34 : 22);
    faceFish(dt, 9);
    // bobber is dragged along just under the surface, toward the rod
    _a.set(tip.x - fpos.x, 0, tip.z - fpos.z).normalize();
    P.set(fpos.x + _a.x * 0.3, WL - 0.03 + Math.sin(t * 17) * 0.015, fpos.z + _a.z * 0.3);
    S.ringT -= dt;
    if (S.ringT <= 0) {
      S.ringT = running ? 0.2 : 0.38;
      _c.set(P.x, WL + 0.02, P.z); ring(_c, 0.05, 0.45, 0.8);
      if (running || near > 0.5) burst(_c, WATERC, 3, 1.3, 0.95, 0.45, 0.013);
    }
    S.hapT -= dt;
    if (S.hapT <= 0) { S.hapT = running ? 0.07 : 0.12; haptic(S.hand, clamp(0.12 + 0.55 * S.tension + (running ? 0.25 : 0) + (reeling ? 0.08 : 0), 0, 1), running ? 60 : 45); }
  }
  function updateLanded(dt, t) {
    if (fishBody && fishBody.held) {                             // taken off the hook by a hand
      F.mode = 'held'; F.t = 0;
      S.L = Math.min(S.L, 0.6); enter('idle');
      return;
    }
    S.L = Math.max(0.62, S.L - 5 * dt);
    swing(dt, S.L);
    if ((IN.trigDown && S.t > 0.7) || S.t > 45) { unhook(); return; }
    // hang by the mouth and flop
    _a.copy(tip).sub(P);
    if (_a.lengthSq() < 1e-6) _a.set(0, 1, 0);
    _a.normalize();
    const flop = Math.pow(Math.max(0, Math.sin(S.t * 1.9 + 0.6)), 2);
    if (flop > 0.9 && S.flop <= 0.9) { haptic(S.hand, 0.3, 40); if (F.rare) burst(P, GOLD, 4, 0.8, 0.5, 0.8, 0.014, 0.3); }
    S.flop = flop;
    _q.setFromUnitVectors(ZP, _a);
    _q2.setFromAxisAngle(YP, Math.sin(S.t * 15) * (0.12 + 0.5 * flop)); _q.multiply(_q2);
    _q2.setFromAxisAngle(ZP, S.t * 0.9 + Math.sin(S.t * 2.3) * 0.5); _q.multiply(_q2);
    fish.quaternion.copy(_q);
    fish.position.copy(P).addScaledVector(_a, -FISH_NOSE * F.scale * 0.9);
    F.phase += dt * (10 + 34 * flop);
    if (fishBody) { fishBody.frozen = false; fishBody.asleep = true; fishBody.vel.set(0, 0, 0); }
  }

  // fish when it is not on the line
  function updateLooseFish(dt, t) {
    F.t += dt;
    const b = fishBody;
    if (F.mode === 'held') {
      if (!b || !b.held) { freeFish(b ? b.vel.x : 0, b ? b.vel.y : 0, b ? b.vel.z : 0); return; }
      const flop = Math.pow(Math.max(0, Math.sin(F.t * 1.6)), 6);
      F.phase += dt * (7 + 36 * flop);
      if (flop > 0.8 && F.flopT <= 0.8) haptic(b.held.key, 0.3, 35);
      F.flopT = flop;
    } else if (F.mode === 'free') {
      F.phase += dt * 26;
      if (b.held) { F.mode = 'held'; F.t = 0; return; }           // caught again mid-air
      const inW = b.inWater || (b.pos.y < WL + 0.03 && isWater(b.pos.x, b.pos.z));
      if (inW) {                                                  // back in the lagoon
        fpos.copy(b.pos); fpos.y = Math.min(fpos.y, WL - 0.05);
        if (!F.splashed) waterSplash(fpos, 0.5, true);
        tone(1046.5, fpos, 0.22, 0.35, 'glass');
        ctx.emit('fish-released', { species: F.sp.name, position: fpos.clone() });
        b.frozen = true; b.asleep = true; b.vel.set(0, 0, 0);
        F.mode = 'swimoff'; F.t = 0;
        F.yaw = Math.atan2(LAG.x - fpos.x, LAG.z - fpos.z) + rr(-0.7, 0.7);
      } else if (b.asleep || b.grounded || b.supported || b.vel.lengthSq() < 0.05) {   // stranded on land: flop, then leap home
        F.landT += dt;
        if (F.landT > 1.5) { F.landT = -1.2; hopToWater(); }
        else if (F.landT > 0 && b.vel.y <= 0.05 && Math.sin(F.landT * 11) > 0.93) { b.asleep = false; b.still = 0; b.vel.y = 1.3; b.vel.x += rr(-0.3, 0.3); b.vel.z += rr(-0.3, 0.3); sfx('impact', b.pos, 0.2, 2); }
      }
      if (F.t > 16 && F.mode === 'free') { burst(b.pos, WATERC, 8, 1, 0.6, 0.6); hideFish(); }
    } else if (F.mode === 'swimoff') {
      const sp = 2.4;
      fpos.x += Math.sin(F.yaw) * sp * dt; fpos.z += Math.cos(F.yaw) * sp * dt;
      fpos.y += (WL - 0.9 - fpos.y) * Math.min(1, 2 * dt);
      F.phase += dt * 24;
      fish.position.copy(fpos); fish.quaternion.setFromAxisAngle(UP, F.yaw);
      setFishScale(clamp((1.3 - F.t) / 0.5, 0, 1));
      if (F.t > 1.3 || !isWater(fpos.x, fpos.z)) hideFish();
    }
  }

  // ───────────────────────── line rendering ─────────────────────────
  function drawLine(t) {
    const ex = P.x, ey = P.y + (S.state === 'float' || S.state === 'bite' || S.state === 'hooked' ? 0.03 : 0), ez = P.z;
    const dx = ex - tip.x, dy = ey - tip.y, dz = ez - tip.z, d = Math.hypot(dx, dy, dz);
    let sag = 0, wave = 0;
    if (S.state === 'cast') { sag = 0.07 * d; wave = 0.03 * Math.min(1, d); }
    else if (S.state === 'float' || S.state === 'bite') sag = 0.11 * d;
    else if (S.state === 'hooked') sag = 0.05 * d * (1 - Math.min(1, S.tension * 1.3));
    else if (S.state === 'retrieve') sag = 0.04 * d;
    // never let the belly of the line sink below the water
    sag = Math.max(0, Math.min(sag, (tip.y + ey) * 0.5 - WL - 0.03));
    for (let i = 0; i < LN; i++) {
      const u = i / (LN - 1), o = i * 3, k = 4 * u * (1 - u);
      linePos[o] = tip.x + dx * u + (wave ? Math.sin(u * 9 + t * 14) * wave * k : 0);
      linePos[o + 1] = tip.y + dy * u - sag * k * (0.6 + 0.8 * u);
      linePos[o + 2] = tip.z + dz * u;
    }
    lineAttr.needsUpdate = true;
    const ten = S.state === 'hooked' ? clamp((S.tension - 0.45) / 0.55, 0, 1) : 0;
    lineMat.color.setRGB(0.9, 0.94 - 0.6 * ten, 1 - 0.7 * ten);
  }

  // ───────────────────────── demo driver (?fishdemo) ─────────────────────────
  function demoStep() {
    const hold = DEMO_HOLD;
    SIM.trig = false;
    switch (S.state) {
      case 'idle': if (hold !== 'idle' && F.mode === 'hidden' && S.t > 0.9) castPointing(9.5); break;
      case 'float': if (hold !== 'float' && S.wait > 2.4) S.wait = 2.4; else if (hold === 'float' && S.wait < 2.2) S.wait = 2.2; break;
      case 'bite': if (hold === 'bite') S.t = Math.min(S.t, 0.5); else if (S.t > 0.45) SIM.trigDown = true; break;
      case 'hooked': if (hold === 'hooked') { S.tension = Math.min(S.tension, 0.7); S.r = Math.max(S.r, 4.5); SIM.trig = S.run <= 0 && S.r > 4.6; } else SIM.trig = S.run <= 0; break;
      case 'landed': if (hold === 'landed') S.t = Math.min(S.t, 30); else if (S.t > 3.5) SIM.trigDown = true; break;
      default: break;
    }
  }

  // ───────────────────────── main update ─────────────────────────
  ctx.onUpdate((dt, t) => {
    now = t;
    if (!(dt > 0)) dt = 0;
    dt = Math.min(dt, 0.05);
    if (DEMO) demoStep();
    readInput(dt);

    // rod pose: hand (interactions drives it), demo pose, or drifting back to its stand
    if (!IN.real) {
      const k = 1 - Math.exp(-7 * dt);
      rod.position.lerp(SIM.held ? DEMO_POS : HOME_POS, SIM.held ? 1 : k);
      rod.quaternion.slerp(SIM.held ? DEMO_QUAT : HOME_QUAT, SIM.held ? 1 : k);
      if (rodBody) { rodBody.asleep = true; rodBody.vel.set(0, 0, 0); rodBody.angVel.set(0, 0, 0); }
    }
    tip.copy(TIP_LOCAL).applyQuaternion(rod.quaternion).add(rod.position);
    // tip velocity relative to the rig (immune to walking, snap turns and teleports), expressed in world axes
    _a.copy(tip); rig.worldToLocal(_a);
    if (tipOk > 0 && dt > 1e-4) {
      _b.copy(_a).sub(tipPrevL).multiplyScalar(1 / dt);
      if (_b.lengthSq() > 30 * 30) { tipOk = 0; tipVel.set(0, 0, 0); }
      else { _b.applyQuaternion(rig.quaternion); tipVel.lerp(_b, 0.45); }
    }
    tipPrevL.copy(_a); if (tipOk < 10) tipOk++;

    if (!IN.held && S.state !== 'idle' && S.state !== 'retrieve') dropLine();

    S.t += dt;
    switch (S.state) {
      case 'idle': updateIdle(dt); break;
      case 'cast': updateCast(dt); break;
      case 'float': updateFloat(dt, t); break;
      case 'bite': updateBite(dt, t); break;
      case 'hooked': updateHooked(dt, t); break;
      case 'landed': updateLanded(dt, t); break;
      case 'retrieve': updateRetrieve(dt); break;
      default: enter('idle');
    }
    if (F.mode !== 'hidden' && F.mode !== 'line') updateLooseFish(dt, t);

    // rare fish glitter
    if (F.mode !== 'hidden') {
      skyT -= dt;
      if (skyT <= 0) { skyT = 1; const sky = ctx.get('sky'); let night = false; try { night = !!(sky && sky.isNight && sky.isNight()); } catch { /* optional */ } dimTo = night ? 0.62 : 1; }
      dim += (dimTo - dim) * Math.min(1, 2 * dt);
      fishMat.uniforms.uGlow.value = dim;
    }
    if (F.rare && F.mode !== 'hidden') {
      fishMat.uniforms.uGlow.value = (1.3 + 0.25 * Math.sin(t * 6)) * (0.5 + 0.5 * dim);
      F.sparkT -= dt;
      if (F.sparkT <= 0) { F.sparkT = 0.14; burst(fish.position, GOLD, 1, 0.35, 0.7, 0.7, 0.012, 0.15); }
    }
    fishMat.uniforms.uPhase.value = F.phase % (TAU * 64);
    fishMat.uniforms.uAmp.value = F.mode === 'line' && (S.state === 'float') ? 1 : 1.5;

    bobber.position.copy(P);
    if (S.state === 'landed') { _a.copy(tip).sub(P).normalize(); bobber.position.addScaledVector(_a, 0.16); }
    drawLine(t);

    for (let i = 0; i < JQ.length; i++) {
      const j = JQ[i];
      if (j.t >= 0 && now >= j.t) { j.t = -1; tone(j.f, P, j.v, 0.6, 'glass'); }
    }
  });

  // ───────────────────────── service + test hooks ─────────────────────────
  const round = (v) => +v.toFixed(2);
  const api = {
    simulateCast(speed = 9.5) {
      if (!IN.real) { SIM.held = true; rod.position.copy(DEMO_POS); rod.quaternion.copy(DEMO_QUAT); tip.copy(TIP_LOCAL).applyQuaternion(rod.quaternion).add(rod.position); }
      if (S.state !== 'idle') return false;
      castPointing(speed); return true;
    },
    simulateBite() {
      if (S.state === 'idle') { S.pendingBite = true; return api.simulateCast(); }
      if (S.state === 'cast') { S.pendingBite = true; return true; }
      if (S.state === 'float') { S.wait = Math.min(S.wait, 0.05); return true; }
      return false;
    },
    simulateReel(on = true) { SIM.trig = !!on; if (on) SIM.trigDown = true; return S.state; },
    simulateRelease() { SIM.held = false; SIM.trig = false; },
    state() {
      return {
        state: S.state, t: round(S.t), rodHeld: IN.held, hand: IN.hand, wait: round(S.wait), lineLength: round(S.r), tension: round(S.tension), running: S.run > 0,
        fish: F.mode, species: F.mode === 'hidden' ? null : F.sp.name, size: F.size, rare: F.rare, casts: S.casts,
        bobber: [round(P.x), round(P.y), round(P.z)], tip: [round(tip.x), round(tip.y), round(tip.z)], fishPos: [round(fish.position.x), round(fish.position.y), round(fish.position.z)],
        total: log.total, log: log.items.map((i) => `${i.r ? '*' : ''}${i.n} ${i.s}cm`),
      };
    },
    rod, fish, bobber,
  };
  ctx.provide('fishing', api);
  if (typeof window !== 'undefined') window.__lumenFishing = api;
}
