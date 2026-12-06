// world/townlife/stars.js — the golden-star hunt: 12 little glowing stars hidden round the town and the old village
// (one InstancedMesh, spin / bob / halo in the shader) and the counter board by the Market Street arch.
// OWNER: townlife agent.
import * as THREE from 'three';
import { V, SQUARE, SHOPS, CONDOS, HOUSES, toWorld } from '../village/layout.js';

const Y = V.y, KEY = 'lumen-stars', DEG = Math.PI / 180;

// id, where (for the grown-ups), x, height above the ground, z
function starSpots() {
  const F = SQUARE, list = [];
  const add = (id, where, x, h, z) => list.push({ id, where, x, h, z });
  const books = SHOPS.find((b) => b.id === 'shop-books'), pip = HOUSES.find((h) => h.owner === 'Pip') || HOUSES[0];
  add('arch', 'hanging under the Market Street arch', 38.9, 1.5, 30.0);
  add('barrel', 'behind the barrels beside the Toy Box', 44.3, 0.5, 26.95);
  add('fountain', 'on the rim of the fountain (north-east side)', F.x + Math.cos(-60 * DEG) * 1.8, 0.85, F.z + Math.sin(-60 * DEG) * 1.8);
  add('sandpit', 'on the sandcastle in the playground sandpit', 54.0, 0.5, 19.6);
  { const p = CONDOS[1] ? toWorld(CONDOS[1], 4.85, CONDOS[1].d / 2 + 0.42) : [61, 3.85]; add('windowbox', 'over the window box of the last flat of Lagoon View', p[0], 1.2, p[1]); }
  { const c = CONDOS[2], p = c ? toWorld(c, -4 + 0.75, 0.3) : [55.7, -14.3]; add('flat', 'inside Lark\'s flat (Starlight Flats, left door)', p[0], 1.15, p[1]); }
  { const p = books ? toWorld(books, -1.3, 0.2) : [54.8, 34.9]; add('books', 'inside Owl Books, by the armchair', p[0], 0.95, p[1]); }
  add('well', 'on the rim of the village well', V.x + Math.cos(100 * DEG) * 1.02, 1.0, V.z + Math.sin(100 * DEG) * 1.02);
  add('stall', 'tucked behind the north market stall on the village green', V.x + 1.5, 0.55, V.z - 7.05);
  { const p = toWorld(pip, 0.9, -0.5); add('pip', 'inside Pip\'s house (orange roof)', p[0], 1.1, p[1]); }
  add('crate', 'on top of the crate beside Sugar Cloud', 38.6, 0.9, 33.0);
  add('tub', 'behind the flower tub at the end of Park Avenue (north side)', 66.7, 0.5, 27.1);
  return list;
}

function starGeometry() {
  const pos = [], col = [], ah = [];
  const R = 0.125, r = 0.054, T = 0.036, tip = [1.0, 0.66, 0.1], mid = [1.0, 0.93, 0.5];
  const P = [];
  for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? r : R; P.push([Math.cos(a) * q, Math.sin(a) * q]); }
  for (const s of [1, -1]) for (let i = 0; i < 10; i++) {
    const a = P[i], b = P[(i + 1) % 10];
    pos.push(0, 0, T * s, a[0], a[1], 0, b[0], b[1], 0);
    col.push(...mid, ...(i % 2 ? [1, 0.82, 0.28] : tip), ...(i % 2 ? tip : [1, 0.82, 0.28]));
    for (let k = 0; k < 3; k++) ah.push(0, 0);
  }
  for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) { pos.push(0, 0, 0); col.push(1, 1, 1); ah.push(x, y); }   // the halo: a camera-facing quad
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('ah', new THREE.Float32BufferAttribute(ah, 2));
  return g;
}

export function createStars(ctx, { colliders, fx, uTime, signAt }) {
  const { scene } = ctx;
  const spots = starSpots(), N = spots.length;
  const geo = starGeometry();
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime },
    vertexShader: `
attribute vec2 ah; attribute vec3 color; attribute float aon;
uniform float uTime;
varying vec3 vCol; varying vec2 vH; varying float vHalo;
void main() {
  vec3 ic = instanceMatrix[3].xyz;
  float ph = ic.x * 1.7 + ic.z * 2.3;
  float halo = step(0.5, dot(ah, ah));
  float a = uTime * 1.7 + ph, c = cos(a), s = sin(a);
  vec3 p = position * aon; p.xz = vec2(c * p.x + s * p.z, c * p.z - s * p.x);
  vec3 wc = ic + vec3(0.0, sin(uTime * 2.1 + ph) * 0.045, 0.0);
  vec4 mv = viewMatrix * vec4(wc + p, 1.0);
  mv.xy += ah * (0.27 * aon * (1.0 + 0.14 * sin(uTime * 3.1 + ph)));
  gl_Position = projectionMatrix * mv;
  vCol = color * (0.86 + 0.14 * abs(c)); vH = ah; vHalo = halo;
}`,
    fragmentShader: `
varying vec3 vCol; varying vec2 vH; varying float vHalo;
void main() {
  if (vHalo > 0.5) { float g = max(0.0, 1.0 - length(vH)); gl_FragColor = vec4(vec3(1.0, 0.78, 0.3) * (g * g * 0.36), 0.0); }
  else gl_FragColor = vec4(vCol, 1.0);
  #include <colorspace_fragment>
}`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, N);
  const aon = new THREE.InstancedBufferAttribute(new Float32Array(N).fill(1), 1); aon.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aon', aon);
  const m4 = new THREE.Matrix4();
  spots.forEach((s, i) => { m4.makeTranslation(s.x, Y + s.h, s.z); mesh.setMatrixAt(i, m4); });
  mesh.name = 'townlife-stars'; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.renderOrder = 3; scene.add(mesh);

  // ---- the counter board (drawn on both faces of the post that the animal mesh carries)
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128;
  const g2 = cv.getContext('2d'), tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const sg = new THREE.PlaneGeometry(0.68, 0.34); { const b = sg.clone(); b.rotateY(Math.PI); sg.translate(0, 0, 0.027); b.translate(0, 0, -0.027); sg.setAttribute('position', new THREE.Float32BufferAttribute([...sg.attributes.position.array, ...b.attributes.position.array], 3)); sg.setAttribute('normal', new THREE.Float32BufferAttribute([...sg.attributes.normal.array, ...b.attributes.normal.array], 3)); sg.setAttribute('uv', new THREE.Float32BufferAttribute([...sg.attributes.uv.array, ...b.attributes.uv.array], 2)); sg.setIndex([0, 2, 1, 2, 3, 1, 4, 6, 5, 6, 7, 5]); }
  const sign = new THREE.Mesh(sg, new THREE.MeshLambertMaterial({ map: tex }));
  sign.position.set(signAt.x, Y + 1.16, signAt.z); sign.rotation.y = signAt.yaw; sign.updateMatrix(); sign.matrixAutoUpdate = false; sign.name = 'townlife-star-sign'; scene.add(sign);
  function drawStar(g, x, y, R, fill) { g.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? R * 0.45 : R; g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } g.closePath(); g.fillStyle = fill; g.fill(); }
  function drawSign() {
    const n = found.size, g = g2;
    g.fillStyle = '#f6e7c4'; g.fillRect(0, 0, 256, 128);
    g.strokeStyle = '#8a5a34'; g.lineWidth = 8; g.strokeRect(4, 4, 248, 120);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#7a4a2c'; g.font = '700 19px Georgia, serif'; g.fillText(n >= N ? 'ALL FOUND! More at sunrise' : 'GOLDEN STAR HUNT', 128, 27, 226);
    drawStar(g, 62, 78, 30, '#8a5a34'); drawStar(g, 62, 78, 25, n >= N ? '#ffb020' : '#ffcf4a');
    g.fillStyle = '#3a2c20'; g.font = '700 50px Georgia, serif'; g.fillText(`${n} / ${N}`, 164, 82);
    tex.needsUpdate = true;
  }

  // ---- state
  const found = new Set();
  let done = false;
  try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && Array.isArray(s.found)) { for (const id of s.found) if (spots.some((p) => p.id === id)) found.add(id); done = found.size >= N; } } catch { /* fresh hunt */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ found: [...found], done })); } catch { /* private mode */ } };
  const scale = new Float32Array(N), want = new Float32Array(N);
  spots.forEach((s, i) => { scale[i] = want[i] = found.has(s.id) ? 0 : 1; aon.array[i] = scale[i]; });
  drawSign();

  const _v = new THREE.Vector3(), _h = new THREE.Vector3();
  const arp = (pos, base, n = 3, gap = 95, vol = 0.5) => { const R = [1, 1.26, 1.498, 2, 2.52, 3]; for (let k = 0; k < n; k++) setTimeout(() => fx.tone(base * R[k], pos, k === n - 1 ? 0.9 : 0.35, 'crystal', vol), k * gap); };
  function collect(i, hand) {
    const s = spots[i]; if (found.has(s.id)) return false;
    found.add(s.id); want[i] = 0;
    const n = found.size, pos = new THREE.Vector3(s.x, Y + s.h, s.z);
    fx.sparkle(pos, 0xffd24a, 16, 1.5); fx.sparkle(pos, 0xffffff, 6, 0.8);
    arp(pos, 659.25 * Math.pow(2, (n - 1) / 12));
    fx.haptic(hand || 'both', 0.5, 60);
    fx.coins(10);
    fx.pop(`★ ${n} / ${N}`, pos, '#ffd24a');
    if (n >= N) {
      done = true;
      setTimeout(() => { arp(pos, 523.25, 6, 120, 0.6); fx.sparkle(pos, 0xffd24a, 30, 2.6); fx.sfx('sparkle', pos, 0.8, 1); fx.coins(100); fx.pop('ALL 12!  +100', pos, '#ffd24a'); fx.haptic('both', 0.8, 200); }, 900);
    }
    save(); drawSign(); ctx.emit('star-found', { id: s.id, count: n, total: N });
    return true;
  }
  function reset(sparkle) {
    found.clear(); done = false; save(); drawSign();
    for (let i = 0; i < N; i++) { want[i] = 1; if (sparkle) { _v.set(spots[i].x, Y + spots[i].h, spots[i].z); fx.sparkle(_v, 0xffd24a, 5, 0.6); } }
  }
  ctx.on('daybreak', () => { if (done) reset(true); });

  function update(dt, head, hands) {
    let dirty = false;
    for (let i = 0; i < N; i++) {
      if (scale[i] !== want[i]) { const d = want[i] - scale[i], st = dt * (d > 0 ? 1.5 : 5); scale[i] = Math.abs(d) <= st ? want[i] : scale[i] + Math.sign(d) * st; aon.array[i] = scale[i] > 0 && d < 0 ? scale[i] * (1 + 0.6 * (1 - scale[i])) : scale[i]; dirty = true; }
      if (want[i] < 1 || scale[i] < 0.9) continue;
      const s = spots[i], sy = Y + s.h, dx = head.x - s.x, dz = head.z - s.z;
      if (dx * dx + dz * dz > 9) continue;
      let hit = null;
      if (dx * dx + dz * dz < 0.75 * 0.75 && head.y - sy > -0.4 && head.y - sy < 1.9) hit = 'both';   // walking up to it works too (desktop)
      else if (hands) for (let k = 0; k < hands.length; k++) {
        const h = hands[k]; if (!h || !h.connected || !h.grip) continue;
        h.grip.getWorldPosition(_h);
        const ex = _h.x - s.x, ey = _h.y - sy, ez = _h.z - s.z;
        if (ex * ex + ey * ey + ez * ez < 0.22 * 0.22) hit = h.handedness || 'right';
      }
      if (hit) collect(i, hit);
    }
    if (dirty) aon.needsUpdate = true;
  }
  // can a 0.3 m-wide player stand within reach of each star? (debug)
  function check() {
    return spots.map((s) => {
      let reach = false;
      for (let r = 0; r <= 0.68 && !reach; r += 0.085) for (let a = 0; a < 16 && !reach; a++) { const px = s.x + Math.cos(a * Math.PI / 8) * r, pz = s.z + Math.sin(a * Math.PI / 8) * r; if (!colliders.hits(px, pz, 0.3)) reach = true; }
      return { id: s.id, pos: [+s.x.toFixed(2), s.h, +s.z.toFixed(2)], blocked: colliders.hits(s.x, s.z, 0.03), reach };
    });
  }
  return {
    mesh, sign, spots, update, collect, reset, check, tris: 22 * N,
    collectAll() { let k = 0; spots.forEach((s, i) => { if (collect(i)) k++; }); return k; },
    state: () => ({ found: [...found], count: found.size, total: N, done }),
    setVisible(v) { mesh.visible = v; sign.visible = v; },
  };
}
