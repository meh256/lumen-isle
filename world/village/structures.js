// world/village/structures.js — all static village geometry (houses, square, props, signs). OWNER: village agent.
// Everything is flat-shaded vertex-coloured triangle soup (env/util.js `paint`) merged into a handful of meshes.
import * as THREE from 'three';
import { paint, merge, rng, C } from '../env/util.js';
import { V, HOUSES, ROAD, PLAYER_HOUSE } from './layout.js';

const rand = rng(9091);
const R = (a, b) => a + (b - a) * rand();
const pick = (arr) => arr[(rand() * arr.length) | 0];
const DEG = Math.PI / 180;

const WOOD = 0x9a744c, WOOD2 = 0x6b4a32, STONE = 0x9a948a, STONE2 = 0x7f7a74, PAVE = 0xb0a388, LAMP = 0xffc36a, GOLD = 0xffcf4a;
const FLOWERS = [0xffffff, 0xffe066, 0xff8fc8, 0x8fd0ff, 0xc09bff, 0xff7a5c];

// per-face colour with a little variation
const tone = (hex, vary = 0.06) => { const c = C(hex); return (cx, cy, cz, nx, ny, nz, o) => { o.copy(c).multiplyScalar(1 - vary + 2 * vary * rand()); }; };
const fnOf = (col, vary) => (typeof col === 'function' ? col : tone(col, vary));

function xf(g, x, y, z, o) {
  if (o.rx) g.rotateX(o.rx); if (o.rz) g.rotateZ(o.rz); if (o.ry) g.rotateY(o.ry);
  g.translate(x, y, z); return g;
}
function box(w, h, d, x, y, z, col, o = {}) { return paint(xf(new THREE.BoxGeometry(w, h, d), x, y, z, o), fnOf(col, o.vary), o.glow || 0, 0); }
function cyl(rt, rb, h, seg, x, y, z, col, o = {}) { return paint(xf(new THREE.CylinderGeometry(rt, rb, h, seg, 1, !!o.open), x, y, z, o), fnOf(col, o.vary), o.glow || 0, 0); }
function octa(r, x, y, z, col, o = {}) { const g = new THREE.OctahedronGeometry(r, 0); if (o.sy) g.scale(1, o.sy, 1); return paint(xf(g, x, y, z, o), fnOf(col, o.vary), o.glow || 0, 0); }
function place(list, x, y, z, yaw = 0) { for (const g of list) { if (yaw) g.rotateY(yaw); g.translate(x, y, z); } return list; }

// Gable prism, ridge along X, base at y = 0. colour: roof on the slopes, `end` on the gable ends.
function prism(w, h, d, roofCol, endCol, o = {}) {
  const a = [-w / 2, 0, d / 2], b = [w / 2, 0, d / 2], c = [w / 2, h, 0], dd = [-w / 2, h, 0], e = [-w / 2, 0, -d / 2], f = [w / 2, 0, -d / 2];
  const P = [a, b, c, a, c, dd, f, e, dd, f, dd, c, e, a, dd, b, f, c, a, e, f, a, f, b].flat();
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  const rc = C(roofCol), ec = C(endCol), under = C(WOOD2);
  xf(g, 0, 0, 0, o);
  return paint(g, (cx, cy, cz, nx, ny, nz, out) => {
    if (ny < -0.9) out.copy(under); else if (ny < 0.2) out.copy(ec).multiplyScalar(0.92 + 0.1 * rand()); else out.copy(rc).multiplyScalar(0.9 + 0.2 * rand());
  }, 0, 0);
}
function star(r, depth, x, y, z, o = {}) {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 + Math.PI / 2, rr = i % 2 ? r * 0.45 : r; if (i) s.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); else s.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); }
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false }); g.translate(0, 0, -depth / 2);
  return paint(xf(g, x, y, z, o), tone(GOLD, 0.05), o.glow ?? 1, 0);
}

// ---------------------------------------------------------------- sign atlas (one 1024x512 canvas texture)
const CELLS = {
  village: [0, 0, 512, 128], home: [512, 0, 512, 128], notice: [0, 192, 512, 320],
  stallA: [512, 192, 256, 64], stallB: [768, 192, 256, 64],
};
function makeSignAtlas(names) {
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 512;
  const g = cv.getContext('2d');
  g.fillStyle = '#ecd9ab'; g.fillRect(0, 0, 1024, 512);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const frame = (x, y, w, h, bg = '#f0e0b4') => { g.fillStyle = bg; g.fillRect(x, y, w, h); g.strokeStyle = '#7a5530'; g.lineWidth = 6; g.strokeRect(x + 5, y + 5, w - 10, h - 10); };
  frame(0, 0, 512, 128); g.fillStyle = '#5a3a1c'; g.font = '700 62px Georgia, serif'; g.fillText('Lumen Village', 256, 66);
  frame(512, 0, 512, 128, '#fff3cf'); g.fillStyle = '#b3541e'; g.font = '700 64px Georgia, serif'; g.fillText('★ Your Home ★', 768, 66);
  names.forEach((n, i) => {
    CELLS['name' + i] = [i * 128, 128, 128, 64];
    frame(i * 128, 128, 128, 64); g.fillStyle = '#4a3018'; g.font = `700 ${n.length > 6 ? 24 : 30}px Georgia, serif`; g.fillText(n, i * 128 + 64, 162);
  });
  frame(512, 192, 256, 64, '#ffe9c2'); g.fillStyle = '#a0461c'; g.font = '700 30px Georgia, serif'; g.fillText('Fresh Bread', 640, 226);
  frame(768, 192, 256, 64, '#d9f0e4'); g.fillStyle = '#1f6a5a'; g.fillText('Odds & Ends', 896, 226);
  // notice board
  frame(0, 192, 512, 320, '#f6ecd0');
  g.fillStyle = '#7a2c1c'; g.font = '700 40px Georgia, serif'; g.fillText('VILLAGE NOTICES', 256, 236);
  g.fillStyle = '#3c2a18'; g.font = '600 25px Georgia, serif';
  ['★ Ring toss by the lagoon pays coins!', 'Spend them furnishing your new home', '(the big house with the blue roof).',
    '• Fish are biting off the pier.', '• Lumi the wisp loves a held-up orb.', '• Ring the plaza gong at sunset!']
    .forEach((l, i) => g.fillText(l, 256, 286 + i * 38));
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return tex;
}
// a w x h quad facing +Z showing an atlas cell
function signQuad(cell, w, h, x, y, z, yaw = 0) {
  const [cx, cy, cw, ch] = CELLS[cell], g = new THREE.PlaneGeometry(w, h);
  const u0 = cx / 1024, u1 = (cx + cw) / 1024, v1 = 1 - cy / 512, v0 = 1 - (cy + ch) / 512, uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) > 0.5 ? u1 : u0, uv.getY(i) > 0.5 ? v1 : v0);
  if (yaw) g.rotateY(yaw); g.translate(x, y, z);
  return g;
}

// ---------------------------------------------------------------- villager houses (closed, cheap)
function villagerHouse(h, nameCell, signs) {
  const L = [], S = [], { w, d } = h, H = h.h, base = 0.25, y0 = base + H, trim = h.trim;
  L.push(box(w + 0.3, 0.6, d + 0.3, 0, -0.05, 0, STONE, { vary: 0.08 }));
  L.push(box(w, H, d, 0, base + H / 2, 0, h.wall, { vary: 0.035 }));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) L.push(box(0.2, H, 0.2, sx * w / 2, base + H / 2, sz * d / 2, trim));
  L.push(box(w + 0.14, 0.16, d + 0.14, 0, y0 - 0.08, 0, trim));
  let chY = y0 + 1.0;
  if (h.roof === 'gableX') L.push(prism(w + 0.8, 1.5, d + 0.9, h.roofCol, h.wall, { }), null);
  else if (h.roof === 'tall') { L.push(prism(w + 0.7, 2.5, d + 0.8, h.roofCol, h.wall), null); chY = y0 + 1.5; }
  else if (h.roof === 'gableZ') L.push(prism(d + 0.8, 1.6, w + 0.9, h.roofCol, h.wall, { ry: Math.PI / 2 }), null);
  else { // hip
    const g = new THREE.ConeGeometry(1, 1.7, 4, 1); g.rotateY(Math.PI / 4); g.scale((w / 2 + 0.45) / 0.7071, 1, (d / 2 + 0.45) / 0.7071); g.translate(0, 0.85, 0);
    const rc = C(h.roofCol), un = C(WOOD2);
    L.push(paint(g, (cx, cy, cz, nx, ny, nz, o) => { if (ny < -0.9) o.copy(un); else o.copy(rc).multiplyScalar(0.88 + 0.22 * rand()); }, 0, 0), null);
  }
  L.pop(); L[L.length - 1].translate(0, y0, 0);
  // door (shut) + step + name plate
  L.push(box(0.95, 1.75, 0.1, 0, base + 0.875, d / 2 + 0.04, WOOD2, { vary: 0.1 }));
  L.push(box(1.2, 0.12, 0.16, 0, base + 1.8, d / 2 + 0.05, trim), box(0.12, 1.8, 0.14, -0.54, base + 0.9, d / 2 + 0.05, trim), box(0.12, 1.8, 0.14, 0.54, base + 0.9, d / 2 + 0.05, trim));
  L.push(box(0.07, 0.07, 0.06, 0.32, base + 0.85, d / 2 + 0.11, GOLD, { glow: 0.4 }));
  L.push(box(1.4, 0.25, 0.7, 0, 0.125, d / 2 + 0.35, STONE2, { vary: 0.08 }));
  L.push(box(0.92, 0.3, 0.05, 0, base + 2.03, d / 2 + 0.08, WOOD));
  S.push(signQuad(nameCell, 0.8, 0.24, 0, base + 2.03, d / 2 + 0.11));
  // windows (warm panes that glow at night), shutters in the roof colour, flower boxes at the front
  const pane = (x, y, z, ry) => {
    L.push(box(0.72, 0.72, 0.08, x, y, z, 0xffe9b0, { ry, glow: 1, vary: 0.03 }));
    L.push(box(0.76, 0.05, 0.1, x, y, z, trim, { ry }), box(0.05, 0.76, 0.1, x, y, z, trim, { ry }));
  };
  const wx = w / 2 - 0.95, wy = base + 1.3;
  for (const sx of w >= 4.6 ? [-1, 1] : [1]) {
    const x = sx * wx; pane(x, wy, d / 2 + 0.02, 0);
    L.push(box(0.2, 0.8, 0.05, x - 0.48, wy, d / 2 + 0.04, h.roofCol), box(0.2, 0.8, 0.05, x + 0.48, wy, d / 2 + 0.04, h.roofCol));
    L.push(box(0.95, 0.18, 0.22, x, wy - 0.5, d / 2 + 0.13, WOOD, { vary: 0.1 }), box(0.85, 0.1, 0.16, x, wy - 0.38, d / 2 + 0.13, 0x4f9e3c, { vary: 0.15 }));
    for (let i = 0; i < 4; i++) L.push(octa(0.075, x - 0.33 + i * 0.22, wy - 0.28 + R(-0.02, 0.03), d / 2 + 0.13, pick(FLOWERS), { glow: 0.25 }));
  }
  pane(w / 2 + 0.02, wy, 0, Math.PI / 2); pane(-w / 2 - 0.02, wy, 0, Math.PI / 2); pane(0, wy, -d / 2 - 0.02, 0);
  // chimney
  const cx = w * 0.24, cz = -d * 0.14;
  L.push(box(0.5, 1.9, 0.5, cx, chY - 0.2, cz, 0xa8604a, { vary: 0.1 }), box(0.64, 0.1, 0.64, cx, chY + 0.78, cz, STONE2));
  return { L, S, smoke: [cx, chY + 0.9, cz] };
}

// ---------------------------------------------------------------- the player's house (enterable)
export const PH = { T: 0.22, H: 2.7, RISE: 1.6, DOOR_HALF: 0.8, DOOR_H: 2.1 };
// wall in wall-local coords: u along X, outward = +Z, thickness centred on z = 0
function wall(len, openings, extFn, frameCol) {
  const L = [], { T, H } = PH, seg = (u0, u1, y0, y1) => { if (u1 - u0 > 0.01 && y1 - y0 > 0.01) L.push(box(u1 - u0, y1 - y0, T, (u0 + u1) / 2, (y0 + y1) / 2, 0, extFn)); };
  let u = -len / 2;
  for (const o of [...openings].sort((a, b) => a.u0 - b.u0)) {
    seg(u, o.u0, 0, H); seg(o.u0, o.u1, 0, o.y0); seg(o.u0, o.u1, o.y1, H); u = o.u1;
    if (o.y0 > 0) { // window: sill + muntins
      const m = (o.u0 + o.u1) / 2, my = (o.y0 + o.y1) / 2;
      L.push(box(o.u1 - o.u0 + 0.2, 0.07, T + 0.14, m, o.y0, 0, frameCol, { glow: 0.5 }));
      L.push(box(0.05, o.y1 - o.y0, 0.05, m, my, 0, frameCol, { glow: 0.5 }), box(o.u1 - o.u0, 0.05, 0.05, m, my, 0, frameCol, { glow: 0.5 }));
    }
  }
  seg(u, len / 2, 0, H);
  return L;
}
function playerHouse(h, signs) {
  const I = [], X = [], { T, H, RISE, DOOR_HALF, DOOR_H } = PH, W = h.w, D = h.d;
  const EXT = C(h.wall), INT = C(0xf6e6c6), WD = C(WOOD), WD2 = C(0x7a5636);
  const extFn = (cx, cy, cz, nx, ny, nz, o) => { if (nz > 0.5) { o.copy(EXT).multiplyScalar(0.95 + 0.07 * rand()); return 0; } o.copy(INT).multiplyScalar(0.94 + 0.1 * rand()); return 1; };
  const woodIn = (cx, cy, cz, nx, ny, nz, o) => { o.copy(WD).lerp(WD2, rand() * 0.7); return 0.8; };
  const win = (a, b) => ({ u0: a, u1: b, y0: 0.95, y1: 1.95 });
  // walls
  I.push(...place(wall(W, [{ u0: -DOOR_HALF, u1: DOOR_HALF, y0: 0, y1: DOOR_H }, win(-2.8, -1.8), win(1.8, 2.8)], extFn, h.trim), 0, 0, D / 2 - T / 2, 0));
  I.push(...place(wall(W, [win(-2.3, -1.1), win(1.1, 2.3)], extFn, h.trim), 0, 0, -(D / 2 - T / 2), Math.PI));
  I.push(...place(wall(D - 2 * T, [win(-0.7, 0.7)], extFn, h.trim), W / 2 - T / 2, 0, 0, Math.PI / 2));
  I.push(...place(wall(D - 2 * T, [win(-0.7, 0.7)], extFn, h.trim), -(W / 2 - T / 2), 0, 0, -Math.PI / 2));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) I.push(box(0.27, H, 0.27, sx * W / 2, H / 2, sz * D / 2, h.trim));
  // door frame + open door leaf (swung flat against the outside wall)
  I.push(box(2 * DOOR_HALF + 0.3, 0.16, T + 0.12, 0, DOOR_H + 0.08, D / 2 - T / 2, h.trim, { glow: 0.4 }));
  for (const sx of [-1, 1]) I.push(box(0.12, DOOR_H, T + 0.1, sx * (DOOR_HALF + 0.03), DOOR_H / 2, D / 2 - T / 2, h.trim, { glow: 0.4 }));
  I.push(box(0.78, DOOR_H - 0.08, 0.07, -DOOR_HALF - 0.48, DOOR_H / 2, D / 2 + 0.06, h.roofCol, { vary: 0.05 }));
  I.push(box(0.07, 0.07, 0.06, -DOOR_HALF - 0.75, 1.0, D / 2 + 0.12, GOLD, { glow: 1 }));
  // floor: planks (top at y = 0.03) + stone threshold
  const fz = D - 2 * T, fx = W - 2 * T, n = 10;
  for (let i = 0; i < n; i++) I.push(box(fx, 0.3, fz / n - 0.012, 0, -0.12, -fz / 2 + (i + 0.5) * fz / n, woodIn));
  X.push(box(2 * DOOR_HALF + 0.5, 0.3, 1.0, 0, -0.125, D / 2 + 0.28, STONE2, { vary: 0.08 }));
  // rug
  I.push(box(2.6, 0.02, 1.7, 0, 0.04, 0, 0xb5413a, { glow: 0.8 }), box(2.25, 0.02, 1.35, 0, 0.046, 0, 0xf2dfb0, { glow: 0.8 }), box(1.8, 0.02, 0.9, 0, 0.052, 0, 0x3f7f8a, { glow: 0.8 }));
  // open-beam roof: two slabs (roof colour on top, glowing wood below), gable ends, beams
  const run = D / 2 + 0.5, th = Math.atan2(RISE, D / 2), len = run / Math.cos(th), RC = C(h.roofCol);
  const slabFn = (cx, cy, cz, nx, ny, nz, o) => { if (ny > 0.5) { o.copy(RC).multiplyScalar(0.9 + 0.2 * rand()); return 0; } o.copy(WD).lerp(WD2, 0.3 + 0.4 * rand()); return ny < -0.5 ? 0.7 : 0; };
  for (const s of [-1, 1]) {
    const g = new THREE.BoxGeometry(W + 0.9, 0.14, len, 6, 1, 1); // a few columns so the roof gets per-face variation
    const p = paint(g, slabFn, 0, 0); p.rotateX(s * th); p.translate(0, H + RISE - (run / 2) * Math.tan(th) + 0.08, s * run / 2); I.push(p);
  }
  for (const s of [-1, 1]) { // gable triangles: outside (wall colour) and inside (lit)
    const xo = s * W / 2, xi = s * (W / 2 - T), tri = (x, flip) => {
      const P = flip ? [x, H, D / 2, x, H, -D / 2, x, H + RISE, 0] : [x, H, -D / 2, x, H, D / 2, x, H + RISE, 0];
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); return g;
    };
    I.push(paint(tri(xo, s > 0), EXT, 0, 0), paint(tri(xi, s < 0), INT, 1, 0));
  }
  for (const x of [-2.1, 0, 2.1]) I.push(box(0.16, 0.16, D - 2 * T, x, H - 0.08, 0, woodIn));
  I.push(box(W - 2 * T, 0.14, 0.14, 0, H + RISE - 0.22, 0, woodIn));
  for (const x of [-2.1, 0, 2.1]) I.push(box(0.1, RISE - 0.2, 0.1, x, H + RISE / 2 - 0.1, 0, woodIn));
  // hanging lamp (the "light source")
  I.push(box(0.03, 0.5, 0.03, 0, H - 0.4, 0, WOOD2), box(0.26, 0.26, 0.26, 0, H - 0.75, 0, 0xffd890, { glow: 3.2, ry: 0.78 }), box(0.34, 0.05, 0.34, 0, H - 0.6, 0, WOOD2, { ry: 0.78 }));
  // ---- exterior extras (static mesh: lanterns glow at night)
  X.push(box(W + 0.34, 0.5, D + 0.34, 0, -0.245, 0, STONE, { vary: 0.08 }));                     // foundation skirt (top just under the plank floor)
  X.push(box(0.6, 2.2, 0.6, W * 0.3, H + 1.3, -D * 0.2, 0xa8604a, { vary: 0.1 }), box(0.76, 0.12, 0.76, W * 0.3, H + 2.4, -D * 0.2, STONE2));
  X.push(cyl(0.03, 0.03, 0.9, 5, 0, H + RISE + 0.5, 0, WOOD2), star(0.34, 0.08, 0, H + RISE + 1.15, 0));   // gold star on the ridge
  for (const sx of [-1, 1]) { // wall lanterns by the door
    X.push(box(0.06, 0.06, 0.3, sx * 1.3, 2.0, D / 2 + 0.15, WOOD2), box(0.18, 0.24, 0.18, sx * 1.3, 1.82, D / 2 + 0.28, LAMP, { glow: 1 }), box(0.24, 0.05, 0.24, sx * 1.3, 1.96, D / 2 + 0.28, WOOD2));
  }
  for (const sx of [-1, 1]) { // flower boxes under the front windows
    const x = sx * 2.3;
    X.push(box(1.1, 0.2, 0.24, x, 0.82, D / 2 + 0.14, WOOD, { vary: 0.1 }), box(1.0, 0.1, 0.18, x, 0.95, D / 2 + 0.14, 0x4f9e3c, { vary: 0.15 }));
    for (let i = 0; i < 5; i++) X.push(octa(0.08, x - 0.4 + i * 0.2, 1.05 + R(-0.02, 0.03), D / 2 + 0.14, pick(FLOWERS), { glow: 0.25 }));
  }
  // "Your Home" signpost + mailbox with a star, either side of the front path
  const sgx = -2.2, sgz = D / 2 + 2.0;
  X.push(box(0.1, 1.7, 0.1, sgx, 0.85, sgz, WOOD2), box(1.5, 0.46, 0.07, sgx, 1.55, sgz + 0.06, WOOD), prism(1.7, 0.16, 0.3, h.roofCol, WOOD, {}));
  X[X.length - 1].translate(sgx, 1.8, sgz + 0.04);
  signs.push(signQuad('home', 1.4, 0.36, sgx, 1.55, sgz + 0.1, 0));
  const mx = 2.1, mz = D / 2 + 1.8;
  X.push(box(0.09, 1.05, 0.09, mx, 0.52, mz, WOOD2), box(0.3, 0.26, 0.48, mx, 1.15, mz, h.roofCol, { vary: 0.04 }), box(0.03, 0.22, 0.12, mx + 0.17, 1.3, mz + 0.05, 0xd9463a, { glow: 0.3 }));
  X.push(cyl(0.015, 0.015, 0.3, 4, mx, 1.42, mz - 0.1, WOOD2), star(0.15, 0.05, mx, 1.68, mz - 0.1));
  X.push(box(1.1, 0.03, 0.6, 0, 0.04, D / 2 + 1.05, 0xc77b4a, { vary: 0.1 }));     // doormat
  return { I, X, smoke: [W * 0.3, H + 2.55, -D * 0.2] };
}

// ---------------------------------------------------------------- props
function lantern(L, lamps, x, y, z, yaw = 0) {
  const P = [cyl(0.05, 0.075, 2.5, 5, 0, 1.25, 0, WOOD2), box(0.55, 0.06, 0.06, 0.22, 2.45, 0, WOOD2), box(0.03, 0.14, 0.03, 0.45, 2.36, 0, WOOD2),
    box(0.2, 0.26, 0.2, 0.45, 2.17, 0, LAMP, { glow: 1, vary: 0.03 }), box(0.28, 0.05, 0.28, 0.45, 2.31, 0, WOOD2), box(0.22, 0.04, 0.22, 0.45, 2.03, 0, WOOD2)];
  L.push(...place(P, x, y, z, yaw));
  lamps.push(new THREE.Vector3(x + 0.45 * Math.cos(yaw), y + 2.17, z - 0.45 * Math.sin(yaw)));
}
function fence(L, col, ax, az, bx, bz, y) {
  const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz), n = Math.max(1, Math.round(len / 1.15)), yaw = -Math.atan2(dz, dx), P = [];
  for (let i = 0; i <= n; i++) P.push(box(0.1, 0.9, 0.1, -len / 2 + (i / n) * len, 0.45, 0, 0xe9dcc0, { vary: 0.05 }));
  P.push(box(len, 0.07, 0.05, 0, 0.72, 0, 0xf2e6cc), box(len, 0.07, 0.05, 0, 0.4, 0, 0xf2e6cc));
  L.push(...place(P, (ax + bx) / 2, y, (az + bz) / 2, yaw));
  col.addBox((ax + bx) / 2, (az + bz) / 2, len / 2, 0.07, yaw, 'fence');
}
function stall(L, S, col, x, z, yaw, stripes, cell, y) {
  const P = [box(2.3, 0.1, 1.05, 0, 0.88, 0, WOOD, { vary: 0.1 }), box(2.3, 0.78, 0.06, 0, 0.45, 0.5, WOOD, { vary: 0.1 }), box(2.3, 0.78, 0.06, 0, 0.45, -0.5, WOOD2)];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) P.push(box(0.09, sz > 0 ? 2.0 : 2.4, 0.09, sx * 1.12, sz > 0 ? 1.0 : 1.2, sz * 0.5, WOOD2));
  for (let i = 0; i < 6; i++) P.push(box(0.42, 0.05, 1.55, -1.05 + i * 0.42, 2.24, 0.05, stripes[i % 2], { rx: 0.36, vary: 0.04 }));
  const goods = cell === 'stallA' ? [0xd9a05a, 0xe8c07a, 0xc98a4a] : [0xe0503a, 0x7fc24a, 0xffc94a, 0x9a6bd0];
  for (let c = 0; c < 3; c++) {
    const bx = -0.75 + c * 0.75; P.push(box(0.5, 0.16, 0.5, bx, 1.01, 0, WOOD2, { vary: 0.12 }));
    for (let i = 0; i < 5; i++) P.push(octa(0.1, bx + R(-0.15, 0.15), 1.14 + R(0, 0.06), R(-0.15, 0.15), goods[(c + (i % 2)) % goods.length], { sy: cell === 'stallA' ? 0.7 : 1, ry: R(0, 3) }));
  }
  P.push(cyl(0.26, 0.22, 0.6, 7, 1.6, 0.3, 0.2, 0x8a5a3a, { vary: 0.1 }), box(0.5, 0.4, 0.5, -1.65, 0.2, 0.1, WOOD, { vary: 0.12, ry: 0.3 }));
  L.push(...place(P, x, y, z, yaw));
  const q = signQuad(cell, 1.5, 0.375, 0, 0.5, 0.54); q.rotateY(yaw); q.translate(x, y, z); S.push(q);
  col.addBox(x, z, 1.2, 0.6, yaw, 'stall');
}

// ---------------------------------------------------------------- build everything
export function buildStructures({ getHeight, colliders, names }) {
  const L = [], I = [], S = [], smoke = [], lamps = [], Y = V.y;
  const tex = makeSignAtlas(names);
  const W2 = (h, lx, ly, lz) => new THREE.Vector3(h.cx + lx * h.c + lz * h.s, Y + ly, h.cz - lx * h.s + lz * h.c);

  // ---- houses
  let ni = 0;
  for (const h of HOUSES) {
    if (h.owner === 'player') {
      const r = playerHouse(h, S);
      // S entries pushed by playerHouse are house-local: transform the ones it added
      I.push(...place(r.I, h.cx, Y, h.cz, h.yaw)); L.push(...place(r.X, h.cx, Y, h.cz, h.yaw));
      const q = S[S.length - 1]; q.rotateY(h.yaw); q.translate(h.cx, Y, h.cz);
      smoke.push(W2(h, ...r.smoke));
      lamps.push(W2(h, 0, 1.8, h.d / 2 + 3.0));
      // colliders: back, sides, and the front wall either side of the doorway
      const T = PH.T, hw = h.w / 2, hd = h.d / 2, add = (lx, lz, ex, ez) => { const p = W2(h, lx, 0, lz); colliders.addBox(p.x, p.z, ex, ez, h.yaw, 'player-house'); };
      add(0, -(hd - T / 2), hw, T / 2); add(hw - T / 2, 0, T / 2, hd); add(-(hw - T / 2), 0, T / 2, hd);
      const fw = (hw - PH.DOOR_HALF) / 2; add(-(PH.DOOR_HALF + fw), hd - T / 2, fw, T / 2); add(PH.DOOR_HALF + fw, hd - T / 2, fw, T / 2);
      const sp = W2(h, -2.2, 0, hd + 2.0), mp = W2(h, 2.1, 0, hd + 1.8);
      colliders.addCircle(sp.x, sp.z, 0.12, 'sign'); colliders.addCircle(mp.x, mp.z, 0.15, 'mailbox');
    } else {
      const r = villagerHouse(h, 'name' + ni++, S);
      L.push(...place(r.L, h.cx, Y, h.cz, h.yaw));
      for (const q of r.S) { q.rotateY(h.yaw); q.translate(h.cx, Y, h.cz); S.push(q); }
      smoke.push(W2(h, ...r.smoke));
      colliders.addBox(h.cx, h.cz, h.w / 2 + 0.08, h.d / 2 + 0.08, h.yaw, h.id);
    }
  }

  // ---- well in the middle of the square
  {
    const P = [cyl(1.0, 1.1, 0.8, 10, 0, 0.4, 0, STONE, { vary: 0.12 }), cyl(0.78, 0.78, 0.04, 10, 0, 0.81, 0, 0x4fb8d8, { glow: 0.5, vary: 0.04 }),
      box(0.14, 2.3, 0.14, -0.92, 1.15, 0, WOOD2), box(0.14, 2.3, 0.14, 0.92, 1.15, 0, WOOD2), cyl(0.06, 0.06, 1.9, 5, 0, 1.75, 0, WOOD, { rz: Math.PI / 2 }),
      box(0.02, 0.6, 0.02, 0.1, 1.45, 0, 0xd8c8a0), cyl(0.14, 0.11, 0.22, 6, 0.1, 1.08, 0, WOOD, { vary: 0.1 }),
      box(0.04, 0.3, 0.04, 1.05, 1.75, 0, WOOD2), box(0.04, 0.04, 0.25, 1.05, 1.6, 0.12, WOOD2)];
    const roof = prism(2.5, 0.6, 1.6, 0xc8553d, WOOD); roof.translate(0, 2.25, 0); P.push(roof);
    L.push(...place(P, V.x, Y, V.z, 0.3));
    colliders.addCircle(V.x, V.z, 1.12, 'well');
  }
  const polar = (a, r) => [V.x + Math.cos(a * DEG) * r, V.z + Math.sin(a * DEG) * r];
  const faceCentre = (a) => Math.atan2(-Math.cos(a * DEG), -Math.sin(a * DEG));   // yaw so local +Z looks at the well
  // ---- benches, stalls, lanterns, notice board, arch
  for (const a of [30, 210]) {
    const [x, z] = polar(a, 4.4), yaw = faceCentre(a);
    L.push(...place([box(1.5, 0.07, 0.42, 0, 0.46, 0, WOOD, { vary: 0.1 }), box(1.5, 0.36, 0.06, 0, 0.78, -0.2, WOOD, { vary: 0.1 }),
      box(0.08, 0.46, 0.38, -0.62, 0.23, 0, WOOD2), box(0.08, 0.46, 0.38, 0.62, 0.23, 0, WOOD2)], x, Y, z, yaw));
    colliders.addBox(x, z, 0.75, 0.24, yaw, 'bench');
  }
  { const [x, z] = polar(90, 6.1); stall(L, S, colliders, x, z, faceCentre(90), [0xd9463a, 0xfff2dc], 'stallA', Y); }
  { const [x, z] = polar(270, 6.1); stall(L, S, colliders, x, z, faceCentre(270), [0x3f8f8a, 0xfff2dc], 'stallB', Y); }
  for (const a of [54, 126, 234, 306]) { const [x, z] = polar(a, 6.75); lantern(L, lamps, x, Y, z, -(a + 180) * DEG); colliders.addCircle(x, z, 0.1, 'lantern'); }
  for (const i of [1, 2, 3]) { // along the road from the plaza
    const [ax, az] = ROAD[i], [bx, bz] = ROAD[i + 1], dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz), s = i % 2 ? 1 : -1;
    const x = ax - (dz / l) * 1.7 * s, z = az + (dx / l) * 1.7 * s;
    lantern(L, lamps, x, getHeight(x, z) - 0.05, z, s > 0 ? Math.PI / 2 : -Math.PI / 2); colliders.addCircle(x, z, 0.1, 'lantern');
  }
  { // notice board: just inside the entrance, facing arrivals
    const [x, z] = polar(163, 6.5), yaw = -Math.PI / 2 - 0.25;
    const P = [box(0.1, 1.95, 0.1, -0.85, 0.97, 0, WOOD2), box(0.1, 1.95, 0.1, 0.85, 0.97, 0, WOOD2), box(1.8, 1.15, 0.06, 0, 1.35, 0, WOOD, { vary: 0.08 })];
    const roof = prism(2.1, 0.28, 0.5, 0x5f8a4e, WOOD); roof.translate(0, 1.95, 0); P.push(roof);
    L.push(...place(P, x, Y, z, yaw));
    const q = signQuad('notice', 1.62, 1.01, 0, 1.35, 0.04); q.rotateY(yaw); q.translate(x, Y, z); S.push(q);
    colliders.addBox(x, z, 0.95, 0.12, yaw, 'notice');
  }
  { // entrance arch over the road
    const [x, z] = polar(180, 11.6), yaw = Math.PI / 2;
    const P = [box(0.24, 3.3, 0.24, -1.9, 1.65, 0, WOOD2), box(0.24, 3.3, 0.24, 1.9, 1.65, 0, WOOD2), box(4.6, 0.24, 0.3, 0, 3.3, 0, WOOD, { vary: 0.08 }),
      box(2.7, 0.66, 0.08, 0, 2.8, 0, WOOD, { vary: 0.08 })];
    for (const sx of [-1, 1]) P.push(box(0.03, 0.3, 0.03, sx * 1.55, 3.05, 0, WOOD2), box(0.2, 0.26, 0.2, sx * 1.55, 2.78, 0, LAMP, { glow: 1 }), box(0.27, 0.05, 0.27, sx * 1.55, 2.93, 0, WOOD2));
    L.push(...place(P, x, Y, z, yaw));
    for (const s of [1, -1]) { const q = signQuad('village', 2.5, 0.6, 0, 2.8, 0.05 * s, s > 0 ? 0 : Math.PI); q.rotateY(yaw); q.translate(x, Y, z); S.push(q); }
    colliders.addCircle(x, z - 1.9, 0.18, 'arch'); colliders.addCircle(x, z + 1.9, 0.18, 'arch');
    lamps.push(new THREE.Vector3(x, Y + 2.78, z - 1.55), new THREE.Vector3(x, Y + 2.78, z + 1.55));
  }
  // ---- fences between neighbouring houses (two gaps left open as back gates) and up to the arch
  const edge = (h, side) => [h.cx + side * (h.w / 2) * h.c, h.cz - side * (h.w / 2) * h.s];
  for (let i = 0; i < HOUSES.length - 1; i++) {
    if (i === 1 || i === 6) continue;
    const a = HOUSES[i], b = HOUSES[i + 1], p = edge(a, 1), q = edge(b, -1);   // a house's local +X points at the next slot round the ring
    fence(L, colliders, p[0], p[1], q[0], q[1], Y);
  }
  { const a = HOUSES[0], b = HOUSES[HOUSES.length - 1], [ax, az] = polar(180, 11.6);
    const p = edge(a, -1), q = edge(b, 1); fence(L, colliders, ax, az - 2.0, p[0], p[1], Y); fence(L, colliders, ax, az + 2.0, q[0], q[1], Y); }

  // ---- cobbles: square rings, ring road, spokes to the doors, the road to the plaza
  const PV = C(PAVE), PV2 = C(0x8f8474), pv = (cx, cy, cz, nx, ny, nz, o) => { o.copy(PV).lerp(PV2, rand()).multiplyScalar(ny > 0.5 ? 1 : 0.75); };
  const paver = (x, z, r, y) => { const g = new THREE.CylinderGeometry(r, r * 1.1, 0.08, 6, 1); g.rotateY(rand() * 3); g.translate(x, (y ?? Y) + 0.0, z); L.push(paint(g, pv, 0, 0)); };
  for (const rr of [1.75, 2.6, 3.45, 4.3]) {
    const n = Math.round((2 * Math.PI * rr) / 0.92), off = rand() * 6;
    for (let i = 0; i < n; i++) { if (rand() < 0.08) continue; const a = off + (i / n) * 6.283; paver(V.x + Math.cos(a) * (rr + R(-0.08, 0.08)), V.z + Math.sin(a) * (rr + R(-0.08, 0.08)), R(0.3, 0.4)); }
  }
  for (const rr of [V.ringR - 0.45, V.ringR + 0.45]) {
    const n = Math.round((2 * Math.PI * rr) / 1.0), off = rand() * 6;
    for (let i = 0; i < n; i++) { if (rand() < 0.12) continue; const a = off + (i / n) * 6.283; paver(V.x + Math.cos(a) * (rr + R(-0.1, 0.1)), V.z + Math.sin(a) * (rr + R(-0.1, 0.1)), R(0.3, 0.42)); }
  }
  for (const h of HOUSES) for (let t = 0.3; t < 1; t += 0.33) paver(h.ringX + (h.doorX - h.ringX) * t + R(-0.12, 0.12), h.ringZ + (h.doorZ - h.ringZ) * t + R(-0.12, 0.12), R(0.3, 0.38));
  for (let a = 0; a < 360; a += 36) for (const rr of [5.6, 6.5, 7.3]) { if (a % 180 === 90) continue; const [x, z] = polar(a + R(-2, 2), rr); paver(x, z, R(0.28, 0.36)); }
  for (let i = 0; i < ROAD.length - 1; i++) {
    const [ax, az] = ROAD[i], [bx, bz] = ROAD[i + 1], dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz), n = Math.round(l / 0.95);
    for (let k = 0; k < n; k++) for (const s of [-1, 1]) {
      const t = (k + (s > 0 ? 0.5 : 0)) / n, x = ax + dx * t - (dz / l) * 0.5 * s + R(-0.1, 0.1), z = az + dz * t + (dx / l) * 0.5 * s + R(-0.1, 0.1);
      if (rand() < 0.1 || Math.hypot(x, z) < 9.2) continue;
      paver(x, z, R(0.3, 0.4), getHeight(x, z) - 0.02);
    }
  }
  return { statics: merge(L), interior: merge(I), signs: merge(S), signTexture: tex, smoke, lamps };
}
