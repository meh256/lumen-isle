// world/village/villagers.js — the villagers: one merged mesh for all of them (limbs animated in the vertex
// shader via per-villager uniforms → 1 draw call), a waypoint graph, a daily routine, greetings + speech bubbles.
// OWNER: village agent.
import * as THREE from 'three';
import { paint, merge, rng, C } from '../env/util.js';
import { V, HOUSES, ROAD, TRAIL_LAGOON, TRAIL_PLAZA, SHOPS, UNITS, SQUARE, PARK } from './layout.js';

const rand = rng(31337);
const R = (a, b) => a + (b - a) * rand();
const DEG = Math.PI / 180;
const tone = (hex, vary = 0.05) => { const c = C(hex); return (cx, cy, cz, nx, ny, nz, o) => { o.copy(c).multiplyScalar(1 - vary + 2 * vary * rand()); }; };

export const VILLAGERS = [
  { name: 'Mira', job: 'baker', scale: 1.0, wide: 1.05, skin: 0xf2c9a0, tunic: 0xf4efe6, legs: 0x9a5a4a, hair: 0x7a4a2a, hat: 'toque', hatCol: 0xffffff, accent: '#c8553d', pitch: 0.42, speed: 1.15,
    haunts: ['k:shop-bakery', 'k:shop-bakery', 'k:shop-bakery', 'm0', 's1', 'door'],
    lines: ['Morning, neighbour! My bakery on Market Street has cookies and cupcakes.', 'Pick a cookie up from the table by the window, then hold it to your mouth. Yum!', 'Ring toss by the lagoon pays coins. Spend them on furniture for your house!', 'Your home is the big one with the blue roof and the gold star.', 'A warm kitchen makes a happy village.'] },
  { name: 'Tobble', job: 'fisher', scale: 1.08, wide: 1.0, skin: 0xd9a577, tunic: 0x3f7fa8, legs: 0x4a4a5a, hair: 0x3a2a20, hat: 'straw', hatCol: 0xe6c66e, accent: '#3f7fa8', pitch: 0.3, speed: 1.2,
    haunts: ['lagoon', 'lagoon', 's4', 'm1', 'door'],
    lines: ['Grab the rod on the pier and cast far. The fish are biting!', 'I once hooked a golden fish out there. Keep casting, you will too.', 'Pull when the float dips. Not before!', 'Lumi likes to watch me fish. Cheeky little wisp.', 'See the lighthouse past the park? Its beam guides the sky whales home at night.'] },
  { name: 'Wren', job: 'gardener', scale: 0.95, wide: 0.95, skin: 0xe8b890, tunic: 0x5fa04e, legs: 0x6a5a3a, hair: 0xc8642a, hat: 'flower', hatCol: 0xff8fc8, accent: '#4f8a3e', pitch: 0.5, speed: 1.1,
    haunts: ['s0', 's3', 'r2', 'r4', 'r7', 'sqS', 'door', 'door'],
    lines: ['Hello! Mind the flower boxes, they are my pride and joy.', 'Hold a glowing orb up high and Lumi will come dancing over.', 'The blossoms glow at night. Stay up and see!', 'There is a vegetable garden behind the flats. The pumpkins are enormous this year!', 'A rug is a start, but your house wants furniture. Go win some coins!'] },
  { name: 'Old Fen', job: 'elder', scale: 0.92, wide: 1.0, skin: 0xe6c0a0, tunic: 0x7d5a8c, legs: 0x4a3a5a, hair: 0xececec, hat: 'wizard', hatCol: 0x5a4a9a, accent: '#6a4a8c', pitch: 0.24, speed: 0.8,
    haunts: ['plaza', 's5', 's5', 's2', 'sqW', 'door'],
    lines: ['Welcome home, young one. We built that house just for you.', 'Strike the gong in the plaza and the whole island hums along.', 'The standing stones are older than I am. Barely.', 'They say twelve golden stars are hidden around the town. Sharp eyes find them.', 'Lumi the wisp has watched over this isle since before the village.'] },
  { name: 'Pip', job: 'kid', scale: 0.68, wide: 1.0, skin: 0xf6d2ac, tunic: 0xffa63a, legs: 0x4a6a9a, hair: 0x5a3a20, hat: 'cap', hatCol: 0xd9463a, accent: '#e0762a', pitch: 0.62, speed: 1.75,
    haunts: ['s0', 's2', 's4', 'r0', 'r6', 'm0', 'plaza', 'play', 'play', 'pk', 'pk', 'sqN', 'k:shop-toys', 'door'],
    lines: ['Hi hi hi! Have you been on the Ferris wheel yet? You can see EVERYTHING!', 'The park is past the fountain. Pop the balloons and you win coins!', 'I got THREE rings in a row at ring toss! Coins everywhere!', 'Lumi let me pet her once. She purrs!', 'Bet you can not skip a stone five times on the lagoon.'] },
  { name: 'Juno', job: 'tinkerer', scale: 1.02, wide: 0.95, skin: 0xc68e62, tunic: 0x3f8f8a, legs: 0x5a4a3a, hair: 0xe07a2a, hat: 'goggles', hatCol: 0x3a3a44, accent: '#2f7f7a', pitch: 0.36, speed: 1.25,
    haunts: ['m1', 's3', 's0', 'r0', 'cr2', 'pk', 'door', 'door'],
    lines: ['Oh, hello! I was just tinkering with the lanterns.', 'Open the toolbox and you can build things inside your home.', 'Every ring you hit at ring toss is coin in your pocket.', 'The crystal xylophone is tuned to the gong. Try them together!', 'Open the menu on your wrist to hop straight to the shops or the park.'] },
  { name: 'Bram', job: 'trader', scale: 1.15, wide: 1.2, skin: 0xe0b088, tunic: 0x9a5a3a, legs: 0x3a4a3a, hair: 0x2a2018, hat: 'beret', hatCol: 0x3f7a4a, accent: '#8a4a2a', pitch: 0.2, speed: 0.95,
    haunts: ['m1', 'm1', 'm1', 'm0', 's4', 'mk1', 'door'],
    lines: ['Odds and ends, finest on the isle! Chairs, lamps, you name it.', 'Earn coins at the ring toss, then furnish that lovely house of yours.', 'A table by the window, a lamp in the corner. Trust me.', 'Tobble says the fishing is grand off the pier today.', 'The windmill on the meadow grinds every loaf Mira bakes. Follow the stepping stones from Condo Row.'] },
  { name: 'Sunni', job: 'stargazer', scale: 0.98, wide: 0.95, skin: 0xa8744e, tunic: 0xf0c83c, legs: 0x5a4a7a, hair: 0x2a2030, hat: 'bun', hatCol: 0xffcf4a, accent: '#b8860b', pitch: 0.48, speed: 1.2,
    haunts: ['s1', 's4', 'lagoon', 'plaza', 'r5', 'sqE', 'door'],
    lines: ['Lovely light today, is it not?', 'When night falls, look up. The aurora is worth staying awake for.', 'Ring the gong at sunset. It is tradition!', 'Lumi glows brightest by the lagoon after dark.'] },
  // ---- the townsfolk: they live in the flats on Condo Row and keep the Market Street shops
  { name: 'Nilo', job: 'tinkerer', scale: 1.0, wide: 1.0, skin: 0xe8b890, tunic: 0xd9463a, legs: 0x3a4a6a, hair: 0x4a3222, hat: 'cap', hatCol: 0x3f8fd9, accent: '#c2382c', pitch: 0.44, speed: 1.2,
    haunts: ['k:shop-toys', 'k:shop-toys', 'k:shop-toys', 'k:shop-toys', 'sqN', 'door'],
    lines: ['Welcome to the Toy Box! Pick up anything on the table by the window.', 'A bouncy ball is five coins. It really bounces!', 'Balloons float away if you let go. Hold on tight!', 'The teddy bears are my best work. Fifteen coins and he is yours.'] },
  { name: 'Tess', job: 'baker', scale: 0.96, wide: 1.0, skin: 0xf2c9a0, tunic: 0xff8fc8, legs: 0x8a3c66, hair: 0xf0d27a, hat: 'toque', hatCol: 0xffd6ea, accent: '#c94f8c', pitch: 0.55, speed: 1.15,
    haunts: ['k:shop-sweets', 'k:shop-sweets', 'k:shop-sweets', 'k:shop-sweets', 'sqS', 'door'],
    lines: ['Sugar Cloud is open! Lollipops and ice cream on the table.', 'Hold an ice cream up to your mouth and... gone! Delicious.', 'Three coins for a lollipop. Best deal on the isle.', 'I churn the ice cream with snow from the high peaks.'] },
  { name: 'Odo', job: 'elder', scale: 0.98, wide: 1.05, skin: 0xd9a577, tunic: 0x4a5a9a, legs: 0x3a3a4a, hair: 0xd8d8d8, hat: 'goggles', hatCol: 0x6a4a2a, accent: '#3a4a8a', pitch: 0.26, speed: 0.9,
    haunts: ['k:shop-books', 'k:shop-books', 'k:shop-books', 'k:shop-books', 'sqW', 'door'],
    lines: ['Owl Books. Hoo are you looking for today? Hoo hoo!', 'Take a story book home, five coins. The armchair is free.', 'A reading lantern makes any corner cosy.', 'I have read every book in here. Twice.'] },
  { name: 'Faye', job: 'gardener', scale: 0.97, wide: 0.95, skin: 0xc68e62, tunic: 0x5fb46a, legs: 0x4a6a3a, hair: 0x2a2018, hat: 'flower', hatCol: 0xffe066, accent: '#3f8a4a', pitch: 0.5, speed: 1.1,
    haunts: ['k:shop-flowers', 'k:shop-flowers', 'k:shop-flowers', 'k:shop-flowers', 'sqE', 'door'],
    lines: ['Petal and Pot! Sunflowers are three coins, tulips come in a pot.', 'Flowers make a house a home. Put one on your table!', 'I water the tubs around the fountain every morning.', 'Smell that? Fresh blossoms. Lovely.'] },
];
// what anyone says when you walk into their home (they never mind a visitor)
const HOME_LINES = ['Come in, come in! Make yourself at home.', 'Oh, a visitor! How lovely. Have a look around.', 'Stay as long as you like, neighbour.', 'Mind the rug! Just kidding. Wander wherever you like.', 'You are always welcome here. The door is never locked.'];
const linesOf = (v) => (v.atHome ? HOME_LINES : v.def.lines);

// ---------------------------------------------------------------- model
function buildModel(def, vi) {
  const parts = [];
  const add = (g, part = 0, px = 0, py = 0) => {
    const n = g.attributes.position.count, a = new Float32Array(n * 4);
    for (let k = 0; k < n; k++) { a[k * 4] = vi; a[k * 4 + 1] = part; a[k * 4 + 2] = px; a[k * 4 + 3] = py; }
    g.setAttribute('vdata', new THREE.BufferAttribute(a, 4)); parts.push(g);
  };
  const bx = (w, h, d, x, y, z, col) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return paint(g, tone(col), 0, 0); };
  const W = def.wide, dress = def.job === 'baker' || def.job === 'gardener' || def.job === 'stargazer' || def.job === 'elder';
  for (const s of [-1, 1]) {
    const part = s < 0 ? 3 : 4, x = s * 0.1 * W;
    add(bx(0.13, 0.34, 0.15, x, 0.17, 0, def.legs), part, x, 0.34); add(bx(0.14, 0.07, 0.21, x, 0.035, 0.03, 0x3a2a22), part, x, 0.34);
    const ap = s < 0 ? 1 : 2, ax = s * (0.215 * W + 0.085);
    add(bx(0.1, 0.34, 0.11, ax, 0.6, 0, def.job === 'baker' ? 0xd9a05a : def.tunic), ap, ax, 0.76); add(bx(0.09, 0.09, 0.09, ax, 0.39, 0, def.skin), ap, ax, 0.76);
  }
  { const g = new THREE.CylinderGeometry(0.19, dress ? 0.33 : 0.27, dress ? 0.56 : 0.5, 7, 1); g.scale(W, 1, 1); g.translate(0, dress ? 0.54 : 0.57, 0); add(paint(g, tone(def.tunic), 0, 0)); }
  if (def.job === 'trader' || def.job === 'tinkerer' || def.job === 'fisher') { const g = new THREE.CylinderGeometry(0.245, 0.255, 0.06, 7, 1); g.scale(W, 1, 1); g.translate(0, 0.44, 0); add(paint(g, tone(0x4a3222), 0, 0)); }
  { const g = new THREE.IcosahedronGeometry(0.23, 1); g.scale(1, 0.95, 0.97); g.translate(0, 1.02, 0); add(paint(g, tone(def.skin, 0.025), 0, 0)); }
  for (const s of [-1, 1]) { add(bx(0.045, 0.07, 0.03, s * 0.085, 1.05, 0.213, 0x2a2020)); add(bx(0.05, 0.035, 0.02, s * 0.145, 0.975, 0.175, 0xf09a8a)); }
  { const g = new THREE.SphereGeometry(0.248, 7, 3, 0, Math.PI * 2, 0, Math.PI * 0.5); g.rotateX(-0.42); g.translate(0, 1.035, -0.012); add(paint(g, tone(def.hair), 0, 0)); }
  const hc = def.hatCol;
  const cy = (rt, rb, h, seg, x, y, z, col) => { const g = new THREE.CylinderGeometry(rt, rb, h, seg, 1); g.translate(x, y, z); return paint(g, tone(col), 0, 0); };
  if (def.hat === 'toque') { add(cy(0.17, 0.16, 0.16, 7, 0, 1.3, 0, hc)); const g = new THREE.IcosahedronGeometry(0.21, 0); g.scale(1, 0.7, 1); g.translate(0, 1.44, 0); add(paint(g, tone(hc), 0, 0)); }
  else if (def.hat === 'straw') { add(cy(0.43, 0.45, 0.03, 9, 0, 1.2, 0, hc)); add(cy(0.17, 0.2, 0.17, 7, 0, 1.29, 0, hc)); add(cy(0.205, 0.21, 0.04, 7, 0, 1.235, 0, 0xc8553d)); }
  else if (def.hat === 'flower') { for (let i = 0; i < 6; i++) { const a = i * 1.047, g = new THREE.OctahedronGeometry(0.06, 0); g.translate(Math.cos(a) * 0.21, 1.2, Math.sin(a) * 0.21 - 0.02); add(paint(g, tone([0xff8fc8, 0xffe066, 0xffffff][i % 3]), 0, 0)); } }
  else if (def.hat === 'wizard') {
    add(cy(0.37, 0.37, 0.03, 8, 0, 1.2, 0, hc)); const g = new THREE.ConeGeometry(0.25, 0.52, 7, 1); g.translate(0, 1.47, 0); add(paint(g, tone(hc), 0, 0));
    const b = new THREE.ConeGeometry(0.15, 0.34, 5, 1); b.rotateX(Math.PI); b.translate(0, 0.84, 0.17); add(paint(b, tone(0xf2f2f2), 0, 0));
  } else if (def.hat === 'cap') { const g = new THREE.SphereGeometry(0.258, 7, 3, 0, Math.PI * 2, 0, Math.PI * 0.42); g.translate(0, 1.06, 0); add(paint(g, tone(hc), 0, 0)); add(bx(0.24, 0.03, 0.17, 0, 1.13, 0.27, hc)); }
  else if (def.hat === 'goggles') { add(cy(0.245, 0.245, 0.06, 8, 0, 1.13, 0, hc)); for (const s of [-1, 1]) add(bx(0.09, 0.08, 0.04, s * 0.085, 1.14, 0.225, 0x8fe8ff)); }
  else if (def.hat === 'beret') { const g = new THREE.SphereGeometry(0.28, 7, 4); g.scale(1, 0.34, 1); g.translate(0.04, 1.25, 0); add(paint(g, tone(hc), 0, 0)); add(bx(0.2, 0.045, 0.04, 0, 0.955, 0.225, def.hair)); }
  else if (def.hat === 'bun') { const g = new THREE.IcosahedronGeometry(0.115, 0); g.translate(0, 1.31, -0.06); add(paint(g, tone(def.hair), 0, 0)); const s = new THREE.OctahedronGeometry(0.06, 0); s.translate(0.13, 1.2, 0.13); add(paint(s, tone(hc), 0, 0)); }
  return parts;
}

function makeMaterial(uVA, uVB) {
  const NV = uVA.length;
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uVA = { value: uVA }; sh.uniforms.uVB = { value: uVB };
    sh.vertexShader = `
attribute vec4 vdata;
uniform vec4 uVA[${NV}];   // x, y, z, yaw
uniform vec4 uVB[${NV}];   // limb swing (rad), right-arm raise (rad), scale, bob
vec3 vilP; vec3 vilN;
void vilXf() {
  int vi = int(vdata.x + 0.5);
  vec4 A = uVA[vi]; vec4 B = uVB[vi];
  vec3 p = position; vec3 n = normal;
  float part = vdata.y;
  if (part > 0.5) {
    float sgn = (part < 1.5 || part > 3.5) ? 1.0 : -1.0;
    float ang = B.x * sgn * (part > 2.5 ? 1.0 : 0.8);
    float c = cos(ang), s = sin(ang);
    p.y -= vdata.w;
    p.yz = vec2(c * p.y - s * p.z, s * p.y + c * p.z); n.yz = vec2(c * n.y - s * n.z, s * n.y + c * n.z);
    if (part > 1.5 && part < 2.5) {
      float cw = cos(B.y), sw = sin(B.y);
      p.x -= vdata.z;
      p.xy = vec2(cw * p.x - sw * p.y, sw * p.x + cw * p.y); n.xy = vec2(cw * n.x - sw * n.y, sw * n.x + cw * n.y);
      p.x += vdata.z;
    }
    p.y += vdata.w;
  }
  if (part < 2.5) p.y += B.w;
  p *= B.z;
  float cy = cos(A.w), sy = sin(A.w);
  p.xz = vec2(cy * p.x + sy * p.z, -sy * p.x + cy * p.z); n.xz = vec2(cy * n.x + sy * n.z, -sy * n.x + cy * n.z);
  vilP = p + A.xyz; vilN = n;
}
` + sh.vertexShader
      .replace('#include <beginnormal_vertex>', 'vilXf();\nvec3 objectNormal = vilN;')
      .replace('#include <begin_vertex>', 'vec3 transformed = vilP;');
  };
  mat.customProgramCacheKey = () => 'lumen-villagers-' + NV;
  return mat;
}

// ---------------------------------------------------------------- waypoint graph
function buildGraph() {
  const nodes = [], id = {};
  const add = (key, x, z, lx = V.x, lz = V.z) => { id[key] = nodes.length; nodes.push({ key, x, z, lx, lz, far: false }); return nodes.length - 1; };
  const polar = (a, r) => [V.x + Math.cos(a * DEG) * r, V.z + Math.sin(a * DEG) * r];
  const edges = [];
  const link = (a, b) => edges.push([id[a] ?? a, id[b] ?? b]);
  for (let j = 0; j < 6; j++) { const [x, z] = polar(j * 60, 3.2); add('s' + j, x, z); }
  for (let j = 0; j < 6; j++) link('s' + j, 's' + ((j + 1) % 6));
  { const [x, z] = polar(90, 4.7), [sx, sz] = polar(90, 6.1); add('m0', x, z, sx, sz); link('m0', 's1'); link('m0', 's2'); }
  { const [x, z] = polar(270, 4.7), [sx, sz] = polar(270, 6.1); add('m1', x, z, sx, sz); link('m1', 's4'); link('m1', 's5'); }
  for (let k = 0; k < 10; k++) { const [x, z] = polar(180 + 36 * k, V.ringR); add('r' + k, x, z); }
  for (let k = 0; k < 10; k++) {
    link('r' + k, 'r' + ((k + 1) % 10));
    const a = (180 + 36 * k) % 360; let best = 0, bd = 999;
    for (let j = 0; j < 6; j++) { const d = Math.abs(((a - j * 60 + 540) % 360) - 180); if (d < bd - 0.01) { bd = d; best = j; } }
    link('r' + k, 's' + best);
  }
  for (const h of HOUSES) { add('d' + h.slot, h.doorX, h.doorZ); link('d' + h.slot, 'r' + h.slot); add('h' + h.slot, h.inside[0], h.inside[1], h.doorX, h.doorZ); link('h' + h.slot, 'd' + h.slot); }
  // ---- the town: Gate Lane, Market Street, round the fountain, Park Avenue to the park gate, Condo Row
  { const [x, z] = polar(90, V.ringR); add('sg', x, z); link('sg', 'r7'); link('sg', 'r8'); }
  const town = [['gl', 37, 23.5], ['mk0', 37, 30], ['mk1', 44.5, 30], ['mk2', 50.5, 30], ['sqW', SQUARE.x - 3.8, SQUARE.z], ['sqN', SQUARE.x, SQUARE.z - 3.8], ['sqE', SQUARE.x + 3.8, SQUARE.z], ['sqS', SQUARE.x, SQUARE.z + 3.8],
    ['av', 65.5, 30], ['pk', PARK.gate.x + 2.6, PARK.gate.z], ['cr0', 59, 22.5], ['cr1', 59, 14.5], ['cr2', 59, 6.5], ['cr3', 59, -1.5], ['cr4', 59, -8.2], ['play', 57.2, 16.4]];
  for (const [k, x, z] of town) add(k, x, z, k === 'play' ? 54.4 : k === 'pk' ? PARK.x : SQUARE.x, k === 'play' ? 17.2 : SQUARE.z);
  [['sg', 'gl'], ['gl', 'mk0'], ['mk0', 'mk1'], ['mk1', 'mk2'], ['mk2', 'sqW'], ['sqW', 'sqN'], ['sqN', 'sqE'], ['sqE', 'sqS'], ['sqS', 'sqW'], ['sqE', 'av'], ['av', 'pk'],
    ['sqN', 'cr0'], ['cr0', 'cr1'], ['cr1', 'cr2'], ['cr2', 'cr3'], ['cr3', 'cr4'], ['cr1', 'play']].forEach(([a, b]) => link(a, b));
  const nearest = (x, z, keys) => { let best = keys[0], bd = 1e9; for (const k of keys) { const n = nodes[id[k]], d = Math.hypot(n.x - x, n.z - z); if (d < bd) { bd = d; best = k; } } return best; };
  for (const b of SHOPS) {
    add('sd:' + b.id, b.doorX, b.doorZ); link('sd:' + b.id, nearest(b.doorX, b.doorZ, ['mk0', 'mk1', 'mk2', 'sqW']));
    add('sm:' + b.id, b.mid[0], b.mid[1]); link('sm:' + b.id, 'sd:' + b.id);
    add('k:' + b.id, b.spot[0], b.spot[1], b.doorX, b.doorZ); link('k:' + b.id, 'sm:' + b.id);
  }
  for (const u of UNITS) {
    add('ud' + u.index, u.door[0], u.door[1]); link('ud' + u.index, nearest(u.door[0], u.door[1], ['cr0', 'cr1', 'cr2', 'cr3', 'cr4']));
    add('uh' + u.index, u.inside[0], u.inside[1], u.door[0], u.door[1]); link('uh' + u.index, 'ud' + u.index);
  }
  let prev = 'r0';
  for (let i = ROAD.length - 2; i >= 0; i--) { add('road' + i, ROAD[i][0], ROAD[i][1]); link(prev, 'road' + i); prev = 'road' + i; }
  prev = 'road1';
  for (let i = 1; i < TRAIL_LAGOON.length; i++) { const last = i === TRAIL_LAGOON.length - 1, k = last ? 'lagoon' : 'lag' + i; add(k, TRAIL_LAGOON[i][0], TRAIL_LAGOON[i][1], 0, -25); link(prev, k); prev = k; }
  add('plaza', TRAIL_PLAZA[1][0], TRAIL_PLAZA[1][1], -6.4, 0); link('road0', 'plaza');
  for (const n of nodes) n.far = Math.hypot(n.x - V.x, n.z - V.z) > V.rIn;
  // all-pairs next hop (Floyd–Warshall; ~110 nodes)
  const N = nodes.length, dist = new Float32Array(N * N).fill(1e9), next = new Int16Array(N * N).fill(-1);
  for (let i = 0; i < N; i++) { dist[i * N + i] = 0; next[i * N + i] = i; }
  for (const [a, b] of edges) { const d = Math.hypot(nodes[a].x - nodes[b].x, nodes[a].z - nodes[b].z); dist[a * N + b] = dist[b * N + a] = d; next[a * N + b] = b; next[b * N + a] = a; }
  for (let k = 0; k < N; k++) for (let i = 0; i < N; i++) { const ik = dist[i * N + k]; if (ik > 1e8) continue; for (let j = 0; j < N; j++) { const d = ik + dist[k * N + j]; if (d < dist[i * N + j]) { dist[i * N + j] = d; next[i * N + j] = next[i * N + k]; } } }
  return { nodes, id, N, next, dist };
}

// ---------------------------------------------------------------- speech bubbles (pool of 2 sprites)
function makeBubble(scene) {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 256;
  const g = cv.getContext('2d'), tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false }));
  sp.center.set(0.5, 0); sp.visible = false; sp.renderOrder = 60; sp.name = 'village-bubble'; scene.add(sp);
  function draw(name, text, accent) {
    g.clearRect(0, 0, 512, 256);
    const x = 8, y = 8, w = 496, h = 204, r = 34;
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.lineTo(290, y + h); g.lineTo(256, 250); g.lineTo(226, y + h);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
    g.fillStyle = 'rgba(255,252,240,0.96)'; g.fill(); g.lineWidth = 6; g.strokeStyle = accent; g.stroke();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = accent; g.font = '700 34px Georgia, serif'; g.fillText(name, 256, 44);
    g.fillStyle = '#3a2c20'; g.font = '500 34px system-ui, sans-serif';
    const words = text.split(' '), lines = []; let cur = '';
    for (const wd of words) { const t = cur ? cur + ' ' + wd : wd; if (g.measureText(t).width > 460 && cur) { lines.push(cur); cur = wd; } else cur = t; }
    if (cur) lines.push(cur);
    const lh = 40, y0 = 134 - ((lines.length - 1) * lh) / 2;
    lines.slice(0, 4).forEach((l, i) => g.fillText(l, 256, y0 + i * lh));
    tex.needsUpdate = true;
  }
  return { sprite: sp, draw, owner: null, pop: 0 };
}

// ---------------------------------------------------------------- the villagers
export function createVillagers(ctx, { colliders, getHeight }) {
  const { scene } = ctx;
  const G = buildGraph(), { nodes, id, N, next } = G;
  const uVA = [], uVB = [], geos = [];
  const list = VILLAGERS.map((def, i) => {
    uVA.push(new THREE.Vector4(V.x, -50, V.z, 0)); uVB.push(new THREE.Vector4(0, 0, 0, 0));
    geos.push(...buildModel(def, i));
    const house = HOUSES.find((h) => h.owner === def.name), unit = UNITS.find((u) => u.name === def.name);
    const door = house ? id['h' + house.slot] : id['uh' + unit.index];   // "door" = their spot inside their own home
    const haunts = def.haunts.map((k) => (k === 'door' ? door : id[k])).filter((n) => n !== undefined);
    return {
      name: def.name, job: def.job, def, i, house: house || unit.condo, door, home: door, haunts, position: new THREE.Vector3(nodes[door].x, V.y, nodes[door].z), yaw: 0, atHome: false,
      state: 'idle', visible: true, node: door, dest: door, hop: door, tx: 0, tz: 0, timer: R(0, 3), scale: 1, walk: 0, phase: R(0, 6), wave: 0, waveT: 0,
      goingHome: false, greetCd: 0, greetT: 0, line: (rand() * def.lines.length) | 0, lineT: 0, bubble: null, prevState: 'idle', stuck: 0,
    };
  });
  const mesh = new THREE.Mesh(merge(geos), makeMaterial(uVA, uVB));
  mesh.name = 'village-villagers'; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; scene.add(mesh);
  const bubbles = [makeBubble(scene), makeBubble(scene)];
  const head = new THREE.Vector3(), sfxPos = new THREE.Vector3();

  const groundY = (x, z) => { const dx = x - V.x, dz = z - V.z; return dx * dx + dz * dz < V.rIn * V.rIn ? V.y : getHeight(x, z); };
  const bedtime = (v, tod) => tod > 0.762 + v.i * 0.004 || tod < 0.232 + v.i * 0.004;
  function setTarget(v, n, final) { const nd = nodes[n]; v.hop = n; v.tx = nd.x + (final ? R(-0.45, 0.45) : R(-0.12, 0.12)); v.tz = nd.z + (final ? R(-0.45, 0.45) : R(-0.12, 0.12)); if (n === v.door) { v.tx = nd.x; v.tz = nd.z; } }
  function go(v, dest) {
    v.dest = dest; v.state = 'walk'; v.stuck = 0;
    if (v.node === dest) { setTarget(v, dest, true); return; }
    const h = next[v.node * N + dest]; setTarget(v, h < 0 ? v.node : h, h === dest);
  }
  function pickDest(v, tod) {
    const late = tod > 0.6 || tod < 0.25;
    for (let k = 0; k < 6; k++) { const n = v.haunts[(Math.random() * v.haunts.length) | 0]; if (n !== v.node && !(late && nodes[n].far)) return n; }
    return v.door;
  }
  function place(v, n) { const nd = nodes[n]; v.node = n; v.position.set(nd.x + R(-0.4, 0.4), 0, nd.z + R(-0.4, 0.4)); v.position.y = groundY(v.position.x, v.position.z); v.yaw = Math.atan2(nd.lx - nd.x, nd.lz - nd.z); }
  function releaseBubble(v) { if (v.bubble) { v.bubble.owner = null; v.bubble = null; } }

  // start state: out and about by day, tucked in at night
  const tod0 = ctx.get('sky')?.timeOfDay?.() ?? 0.5;
  for (const v of list) {
    if (bedtime(v, tod0)) { place(v, v.door); v.position.set(nodes[v.door].x, V.y, nodes[v.door].z); v.timer = R(2, 6); continue; }
    const local = v.haunts.filter((n) => !nodes[n].far || tod0 < 0.6);
    place(v, local[(rand() * local.length) | 0] ?? v.door); v.state = 'idle'; v.visible = true; v.scale = 1; v.timer = R(2, 12);
  }

  function update(dt, t) {
    dt = Math.min(dt, 0.1);
    const sky = ctx.get('sky'), tod = sky?.timeOfDay ? sky.timeOfDay() : 0.5;
    const player = ctx.get('player');
    if (player?.headPosition) player.headPosition(head); else ctx.camera.getWorldPosition(head);
    for (let i = 0; i < list.length; i++) {
      const v = list[i], p = v.position, bed = bedtime(v, tod);
      v.greetCd -= dt;
      let moving = false;
      {
        const dxp = head.x - p.x, dzp = head.z - p.z, dp2 = dxp * dxp + dzp * dzp;
        if (v.state === 'greet') {
          v.greetT += dt; v.lineT += dt; v.waveT -= dt;
          if (dp2 > 3.3 * 3.3 || v.greetT > 16) { v.state = v.prevState; v.greetCd = dp2 > 3.3 * 3.3 ? 5 : 12; releaseBubble(v); v.waveT = 0; }
          else {
            const ty = Math.atan2(dxp, dzp); let d = ty - v.yaw; d = ((d + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI; v.yaw += d * Math.min(1, dt * 7);
            if (v.lineT > 5.5) { const Ls = linesOf(v); v.lineT = 0; v.line = (v.line + 1) % Ls.length; v.waveT = 1.2; if (v.bubble) { v.bubble.draw(v.name, Ls[v.line], v.def.accent); v.bubble.pop = 0.6; } }
          }
        } else if (dp2 < 2.5 * 2.5 && v.greetCd <= 0 && Math.abs(head.y - p.y) < 4) {
          v.atHome = v.state === 'idle' && v.node === v.home;
          v.prevState = v.state; v.state = 'greet'; v.greetT = 0; v.lineT = 0; v.waveT = 2.6;
          const Ls = linesOf(v); v.line = (v.line + 1) % Ls.length;
          for (let b = 0; b < bubbles.length; b++) if (!bubbles[b].owner) { v.bubble = bubbles[b]; v.bubble.owner = v; v.bubble.pop = 0; v.bubble.draw(v.name, Ls[v.line], v.def.accent); break; }
          sfxPos.set(p.x, p.y + 1.1 * v.def.scale, p.z);
          const audio = ctx.get('audio');
          try { audio?.play?.('chirp', { position: sfxPos, volume: 0.55, pitch: v.def.pitch }); } catch { /* audio is optional */ }
          ctx.emit('villager-greet', v);
        } else if (v.state === 'idle') {
          v.timer -= dt;
          const nd = nodes[v.node], ty = Math.atan2(nd.lx - p.x, nd.lz - p.z); let d = ty - v.yaw; d = ((d + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI; v.yaw += d * Math.min(1, dt * 3);
          if (bed) { if (v.node === v.door) v.timer = 4; else { v.goingHome = true; go(v, v.door); } }   // night: stay in, awake and happy to chat
          else if (v.timer <= 0) { v.goingHome = false; go(v, pickDest(v, tod)); }
        } else if (v.state === 'walk') {
          if (bed && !v.goingHome) { v.goingHome = true; v.dest = v.door; }
          const dx = v.tx - p.x, dz = v.tz - p.z, dl = Math.sqrt(dx * dx + dz * dz), sp = v.def.speed * (v.goingHome ? 1.45 : 1) * dt;
          if (dl <= sp + 0.05 || v.stuck > 2.5) {
            v.node = v.hop; v.stuck = 0;
            if (v.node === v.dest) {
              v.goingHome = false; v.state = 'idle'; v.timer = v.node === v.door ? R(8, 20) : nodes[v.node].far ? R(14, 26) : R(4, 13);
            } else { const h = next[v.node * N + v.dest]; setTarget(v, h < 0 ? v.dest : h, h === v.dest); }
          } else {
            const ox = p.x, oz = p.z;
            p.x += (dx / dl) * sp; p.z += (dz / dl) * sp; moving = true;
            for (let j = 0; j < list.length; j++) { // loose separation
              if (j === i || !list[j].visible) continue;
              const q = list[j].position, sx = p.x - q.x, sz = p.z - q.z, s2 = sx * sx + sz * sz;
              if (s2 < 0.49 && s2 > 1e-6) { const s = Math.sqrt(s2), k = (0.7 - s) * 0.5 / s; p.x += sx * k; p.z += sz * k; }
            }
            colliders.resolve(p, 0.28);
            const mx = p.x - ox, mz = p.z - oz;
            if (mx * mx + mz * mz < sp * sp * 0.09) v.stuck += dt; else v.stuck = Math.max(0, v.stuck - dt);
            const ty = Math.atan2(dx, dz); let d = ty - v.yaw; d = ((d + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI; v.yaw += d * Math.min(1, dt * 8);
          }
        }
        p.y = groundY(p.x, p.z);
      }
      // ---- animation → uniforms
      v.walk += ((moving ? 1 : 0) - v.walk) * Math.min(1, dt * 8);
      if (moving) v.phase += dt * (5.2 + 2.6 * v.def.speed) / Math.sqrt(v.def.scale);
      const waving = v.state === 'greet' && v.waveT > 0;
      v.wave += ((waving ? 1 : 0) - v.wave) * Math.min(1, dt * 9);
      const A = uVA[i], B = uVB[i], sc = v.def.scale * v.scale;
      A.set(p.x, v.visible ? p.y : -80, p.z, v.yaw);
      B.set(Math.sin(v.phase) * 0.62 * v.walk + (1 - v.walk) * Math.sin(t * 1.3 + i) * 0.03,
        v.wave * (2.55 + 0.38 * Math.sin(t * 10.5)), sc,
        Math.abs(Math.sin(v.phase)) * 0.035 * v.walk + Math.sin(t * 2.1 + i * 1.7) * 0.006);
    }
    for (let b = 0; b < bubbles.length; b++) {
      const bb = bubbles[b], v = bb.owner, sp = bb.sprite;
      if (!v) { if (sp.visible) sp.visible = false; continue; }
      bb.pop = Math.min(1, bb.pop + dt * 5);
      const k = 1 - (1 - bb.pop) * (1 - bb.pop), dx = head.x - v.position.x, dz = head.z - v.position.z;
      const s = 0.44 + 0.085 * Math.sqrt(dx * dx + dz * dz);   // a touch bigger when further away so it stays readable
      sp.visible = true; sp.position.set(v.position.x, v.position.y + (v.def.hat === 'wizard' ? 1.8 : v.def.hat === 'toque' ? 1.66 : 1.5) * v.def.scale + 0.06, v.position.z); sp.scale.set(2 * s * k, s * k, 1);
    }
  }

  // a shopkeeper who is in their shop thanks you when you buy something
  const THANKS = ['Thank you! Enjoy your %s.', 'A fine choice! One %s, all yours.', 'Lovely! Come back soon.', 'That %s was waiting just for you.'];
  ctx.on('shop-buy', (d) => {
    const shop = SHOPS.find((b) => b.id === d?.shop), v = shop && list.find((x) => x.name === shop.keeper);
    if (!v || Math.hypot(v.position.x - shop.cx, v.position.z - shop.cz) > 4) return;
    const item = String(d.item || 'treat').replace('icecream', 'ice cream').replace('lolly', 'lollipop').replace('pot', 'tulip');
    const b = v.bubble || bubbles.find((x) => !x.owner) || bubbles[0];
    if (b.owner && b.owner !== v) b.owner.bubble = null;
    v.bubble = b; b.owner = v; b.pop = 0; b.draw(v.name, THANKS[(Math.random() * THANKS.length) | 0].replace('%s', item), v.def.accent);
    if (v.state !== 'greet') { v.atHome = false; v.prevState = v.state === 'walk' ? 'idle' : v.state; v.state = 'greet'; }
    v.greetT = 8; v.lineT = 0; v.waveT = 2.2;
  });

  return { list, update, mesh, graph: G, tris: mesh.geometry.attributes.position.count / 3 };
}
