// world/park/static.js — everything in Lumen Park that never moves, merged into ONE mesh (+ one textured sign mesh).
// Park-local coordinates (see plan.js). Returns geometry + the data park.js needs (colliders, light pools, balloon slots…).
import * as THREE from 'three';
import { merge } from '../env/util.js';
import { Kit, Soup, stripes, rand, RR } from './kit.js';
import { P, PAL, BULBS, BRIGHT } from './plan.js';
import { buildCoaster } from './rides.js';

const TAU = Math.PI * 2, DEG = Math.PI / 180;
const PASTEL = [0xfff1d6, 0xffc2d6, 0xbfe8ff, 0xfff0a0, 0xc8f0c0];
const FLOWERS = [0xffffff, 0xffe066, 0xff8fc8, 0x8fd0ff, 0xc09bff, 0xff7a5c];

// ---------------------------------------------------------------- sign atlas (1024 x 512)
const CELLS = {
  title: [0, 0, 1024, 224], map: [0, 224, 384, 288], pop: [384, 224, 640, 96],
  tickets: [384, 320, 320, 96], popcorn: [704, 320, 320, 96], ferris: [384, 416, 320, 96], carousel: [704, 416, 320, 96],
};
function makeAtlas() {
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 512;
  const g = cv.getContext('2d');
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  const fit = (txt, cx, cy, maxW, px, font = 'Georgia, serif', weight = 900) => {
    g.font = `${weight} ${px}px ${font}`; const w = g.measureText(txt).width;
    if (w > maxW) g.font = `${weight} ${Math.floor(px * maxW / w)}px ${font}`;
    return [txt, cx, cy];
  };
  const panel = (c, bg, border) => {
    const [x, y, w, h] = CELLS[c]; g.fillStyle = bg; g.fillRect(x, y, w, h);
    g.strokeStyle = border; g.lineWidth = 8; g.strokeRect(x + 6, y + 6, w - 12, h - 12);
    return [x, y, w, h];
  };
  { // LUMEN PARK
    const [x, y, w, h] = CELLS.title, gr = g.createLinearGradient(0, y, 0, y + h);
    gr.addColorStop(0, '#d8343c'); gr.addColorStop(1, '#a31f3a'); g.fillStyle = gr; g.fillRect(x, y, w, h);
    g.strokeStyle = '#ffd24a'; g.lineWidth = 12; g.strokeRect(x + 10, y + 10, w - 20, h - 20);
    const cols = ['#fff2c0', '#ff9fd0', '#8fe8ff', '#ffe066'];
    for (let i = 0; i < 30; i++) { g.fillStyle = cols[i % 4]; for (const yy of [y + 30, y + h - 30]) { g.beginPath(); g.arc(x + 40 + i * (w - 80) / 29, yy, 7, 0, TAU); g.fill(); } }
    const t = fit('★ LUMEN PARK ★', x + w / 2, y + h / 2 + 6, w - 110, 132);
    g.lineWidth = 18; g.strokeStyle = '#5a1020'; g.strokeText(...t);
    const tg = g.createLinearGradient(0, y + 50, 0, y + h - 50); tg.addColorStop(0, '#fff6c8'); tg.addColorStop(1, '#ffc23a');
    g.fillStyle = tg; g.fillText(...t);
  }
  const small = (c, txt, bg, border, fg, sub) => {
    const [x, y, w, h] = panel(c, bg, border);
    g.fillStyle = fg; g.fillText(...fit(txt, x + w / 2, y + (sub ? h * 0.4 : h / 2 + 3), w - 40, sub ? 44 : 56));
    if (sub) { g.fillText(...fit(sub, x + w / 2, y + h * 0.75, w - 40, 22, 'system-ui, sans-serif', 700)); }
  };
  small('pop', '🎈 POP THE BALLOONS! 🎈   5 coins each', '#fff2c8', '#d8343c', '#b3261e');
  small('tickets', 'TICKETS', '#fff6dc', '#2f8f88', '#1f6a64', 'all rides free today!');
  small('popcorn', 'POPCORN', '#ffe9a8', '#d8343c', '#b3261e', 'hot · sweet · salty');
  small('ferris', 'FERRIS WHEEL', '#e4f4ff', '#3f7fd9', '#2a4f9a', 'stand on the glowing star');
  small('carousel', 'CAROUSEL', '#ffe4f0', '#d8559a', '#a02c6a', 'stand on the glowing star');
  { // map
    const [x, y, w, h] = panel('map', '#f6ecd0', '#7a5530'), cx = x + 205, cy = y + 160, s = 6.6;
    g.fillStyle = '#7a2c1c'; g.fillText(...fit('PARK MAP', x + w / 2, y + 30, 300, 30));
    g.fillStyle = '#cfe8b0'; g.beginPath(); g.arc(cx, cy, 16 * s, 0, TAU); g.fill();
    g.strokeStyle = '#5a8a4a'; g.lineWidth = 3; g.stroke();
    g.strokeStyle = '#d8343c'; g.lineWidth = 4; g.beginPath(); g.arc(cx, cy, 13.8 * s, -100 * DEG, 100 * DEG); g.stroke();
    g.beginPath(); g.arc(cx, cy, 10.6 * s, -100 * DEG, 100 * DEG); g.stroke();
    const dot = (lx, lz, r, col, label, dy = 0) => {
      g.fillStyle = col; g.beginPath(); g.arc(cx + lx * s, cy + lz * s, r, 0, TAU); g.fill(); g.strokeStyle = '#3c2a18'; g.lineWidth = 2; g.stroke();
      if (label) { g.fillStyle = '#3c2a18'; g.font = '700 13px system-ui, sans-serif'; g.fillText(label, cx + lx * s, cy + lz * s + r + 9 + dy); }
    };
    dot(P.wheel.x, 0, 15, '#ff9fd0', 'Ferris wheel', 2); dot(P.carousel.x, P.carousel.z, 17, '#ffd24a', 'Carousel');
    dot(P.booth.x, P.booth.z, 9, '#7fb8ff', 'Balloon pop'); dot(P.fountain.x, 0, 8, '#8fe0e8', 'Fountain');
    g.fillStyle = '#b3261e'; g.font = '700 13px system-ui, sans-serif'; g.fillText('Coaster', cx + 12.2 * s, cy - 68);
    g.fillStyle = '#d8343c'; g.beginPath(); g.arc(cx - 15.5 * s, cy, 6, 0, TAU); g.fill();
    g.font = '700 12px system-ui, sans-serif'; g.fillText('YOU', x + 50, cy - 20); g.fillText('ARE HERE', x + 52, cy + 20);
  }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return tex;
}
// w x h quad showing an atlas cell; faces +Z before the yaw
function signQuad(cell, w, h, x, y, z, yaw = 0) {
  const [cx, cy, cw, ch] = CELLS[cell], g = new THREE.PlaneGeometry(w, h);
  const u0 = cx / 1024, u1 = (cx + cw) / 1024, v1 = 1 - cy / 512, v0 = 1 - (cy + ch) / 512, uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) > 0.5 ? u1 : u0, uv.getY(i) > 0.5 ? v1 : v0);
  if (yaw) g.rotateY(yaw); g.translate(x, y, z);
  return g;
}

export function buildStatic() {
  const K = new Kit(), S = new Soup(0.05), signs = [], cols = [], pools = [], deco = [];
  const box = (x, z, hx, hz, yaw = 0, tag = 'park') => cols.push({ t: 'box', x, z, hx, hz, yaw, tag });
  const circle = (x, z, r, tag = 'park') => cols.push({ t: 'circle', x, z, r, tag });
  const pool = (x, z, r, color) => pools.push({ x, z, r, color });
  // sign on a prop: prop origin (px, pz) + yaw, local position + local facing
  const sign = (cell, w, h, px, pz, yaw, lx, ly, lz, face = 0) => signs.push(signQuad(cell, w, h, px + lx * Math.cos(yaw) + lz * Math.sin(yaw), ly, pz - lx * Math.sin(yaw) + lz * Math.cos(yaw), yaw + face));

  // ---------------------------------------------------------------- perimeter fence, light poles, strings
  const RF = P.RF, N = P.NSEG, da = TAU / N, poleTop = {};
  for (let i = 0; i < N; i++) {
    const a0 = i * da, a1 = (i + 1) * da, x0 = Math.cos(a0) * RF, z0 = Math.sin(a0) * RF, x1 = Math.cos(a1) * RF, z1 = Math.sin(a1) * RF;
    const gate = i === 23 || i === 24, yaw = Math.atan2(-(z1 - z0), x1 - x0);
    if (i !== 24) {
      if (i % 4 === 2) {
        S.color(PAL.white).box(x0, 0.6, z0, 0.08, 0.6, 0.08, yaw); S.color(i % 8 === 2 ? PAL.red : PAL.blue).beam(x0, 1.2, z0, x0, 3.3, z0, 0.045, 4);
        S.color(PAL.gold, 0.6).gem(x0, 3.42, z0, 0.12, 0.14); poleTop[i] = [x0, 3.24, z0]; circle(x0, z0, 0.14);
      } else {
        S.color(PAL.white).box(x0, 0.55, z0, 0.07, 0.55, 0.07, yaw); S.color(BRIGHT[i % 8], 0.3).gem(x0, 1.2, z0, 0.09, 0.11);
      }
    }
    if (gate) continue;
    for (const y of [0.32, 0.82]) S.color(PAL.white).beam(x0, y, z0, x1, y, z1, 0.035, 4);
    for (let k = 0; k < 6; k++) {
      const t = (k + 0.5) / 6 * 0.88 + 0.06, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
      S.color(PASTEL[(i + k) % PASTEL.length]).box(x, 0.52, z, 0.06, 0.44, 0.018, yaw);
      S.tri2([x - Math.cos(yaw) * 0.06, 0.96, z + Math.sin(yaw) * 0.06], [x + Math.cos(yaw) * 0.06, 0.96, z - Math.sin(yaw) * 0.06], [x, 1.07, z]);
    }
    box((x0 + x1) / 2, (z0 + z1) / 2, Math.hypot(x1 - x0, z1 - z0) / 2, 0.1, yaw, 'park-fence');
  }
  for (let i = 2; i < N; i += 4) {
    if (i === 22) continue;                         // that span crosses the gate (the arch lives there)
    const a = poleTop[i], b = poleTop[(i + 4) % N];
    S.string(a[0], a[1], a[2], b[0], b[1], b[2], { n: 11, sag: 0.5, ci: i });
    S.bunting(a[0], a[1] - 0.45, a[2], b[0], b[1] - 0.45, b[2], { n: 12, sag: 0.55, cols: BRIGHT, size: 0.3 });
  }

  // ---------------------------------------------------------------- entrance arch
  {
    const ax = P.arch.x, hz = P.arch.half, PH = 3.4, litFrom = K.g.length;
    for (const sz of [-1, 1]) {
      const z = sz * hz;
      K.box(0.95, 0.3, 0.95, ax, 0.15, z, PAL.stone);
      for (let k = 0; k < 4; k++) K.box(0.7, 0.8, 0.7, ax, 0.3 + 0.4 + k * 0.8, z, k % 2 ? PAL.cream : PAL.red);
      K.box(0.9, 0.16, 0.9, ax, PH + 0.18, z, PAL.gold);
      K.ball(0.3, ax, PH + 0.55, z, PAL.gold, { glow: 0.5 });
      K.cyl(0.03, 0.03, 1.5, 4, ax, PH + 1.5, z, 0xdddddd);
      S.color(sz > 0 ? PAL.teal : PAL.pink, 0.15).tri2([ax, PH + 2.25, z], [ax, PH + 1.75, z], [ax + 0.75, PH + 2.0, z]);
      for (let k = 0; k < 6; k++) for (const sx of [-1, 1]) S.color(BULBS[k % 4], 1, (k % 4 + 0.5) / 4).gem(ax + sx * 0.4, 0.6 + k * 0.5, z - sz * 0.0, 0.06);
      box(ax, z, 0.48, 0.48, 0, 'park-arch');
      for (let k = 0; k < 4; k++) deco.push({ x: ax + RR(-0.3, 0.3), y: PH + 1.1 + RR(0, 0.5), z: z + sz * (0.5 + k * 0.22), ax, ay: PH + 0.3, az: z + sz * 0.4, c: BRIGHT[(k * 3 + (sz > 0 ? 1 : 4)) % 8] });
    }
    const AR = hz, n = 11, RAIN = [0xe23d3d, 0xff9a3c, 0xffd23a, 0x57b85a, 0x2fb5a8, 0x3f7fd9, 0x8a5fd0, 0x3f7fd9, 0x2fb5a8, 0xffd23a, 0xe23d3d];
    for (let k = 0; k < n; k++) {
      const ang = Math.PI * (k + 0.5) / n;
      K.box(0.5, 0.5, AR * Math.PI / n + 0.04, ax, PH + 0.3 + Math.sin(ang) * AR, Math.cos(ang) * AR, RAIN[k], { rx: Math.PI / 2 - ang });
    }
    for (let k = 0; k <= 20; k++) {
      const ang = Math.PI * k / 20, y = PH + 0.3 + Math.sin(ang) * (AR + 0.32), z = Math.cos(ang) * (AR + 0.32);
      for (const sx of [-1, 1]) S.color(BULBS[k % 4], 1, ((k % 5) + 0.5) / 5).gem(ax + sx * 0.2, y, z, 0.085);
    }
    for (const sx of [-1, 1]) S.color(PAL.gold, 1, 0.5).star(ax + sx * 0.3, PH + 0.3 + AR + 0.75, 0, 0.62, sx > 0 ? 'x' : '-x');
    K.box(0.12, 0.9, 0.12, ax, PH + 0.3 + AR + 0.45, 0, PAL.gold);
    // sign board across the arch (both faces)
    K.box(0.18, 1.12, 4.5, ax, PH + 0.42, 0, PAL.gold);
    K.lit(litFrom, 0.2);
    signs.push(signQuad('title', 4.34, 0.95, ax + 0.1, PH + 0.42, 0, Math.PI / 2), signQuad('title', 4.34, 0.95, ax - 0.1, PH + 0.42, 0, -Math.PI / 2));
    pool(ax + 1.2, 0, 4.2, 0xffb060);
    // welcome bunting fanning in from the pillars
    const p18 = poleTop[18], p30 = poleTop[30];
    S.bunting(ax, PH + 0.3, hz, p18[0], p18[1] - 0.1, p18[2], { n: 20, sag: 0.7, cols: BRIGHT, size: 0.34 });
    S.bunting(ax, PH + 0.3, -hz, p30[0], p30[1] - 0.1, p30[2], { n: 20, sag: 0.7, cols: BRIGHT, size: 0.34 });
  }

  // ---------------------------------------------------------------- small props
  const lamp = (x, z) => {
    K.cyl(0.13, 0.17, 0.3, 6, x, 0.15, z, 0x3c4658); K.cyl(0.045, 0.06, 2.75, 5, x, 1.67, z, 0x3c4658);
    K.box(0.3, 0.36, 0.3, x, 3.2, z, 0xffc36a, { glow: 1 }); K.cone(0.3, 0.22, 4, x, 3.49, z, 0x3c4658, { ry: Math.PI / 4 });
    K.box(0.36, 0.05, 0.36, x, 3.0, z, 0x3c4658);
    circle(x, z, 0.16); pool(x, z, 2.7, 0xffa040);
  };
  const bench = (x, z, yaw) => {
    K.at(x, 0, z, yaw, (k) => {
      for (let i = 0; i < 3; i++) k.box(1.5, 0.05, 0.13, 0, 0.46, -0.14 + i * 0.15, i % 2 ? PAL.cream : PAL.teal);
      k.box(1.5, 0.16, 0.05, 0, 0.72, -0.25, PAL.teal, { rx: -0.12 }); k.box(1.5, 0.16, 0.05, 0, 0.93, -0.28, PAL.cream, { rx: -0.12 });
      for (const s of [-0.65, 0.65]) { k.box(0.07, 0.46, 0.42, s, 0.23, 0, 0x3c4658); k.box(0.07, 0.62, 0.06, s, 0.76, -0.27, 0x3c4658, { rx: -0.12 }); }
    });
    box(x, z, 0.75, 0.26, yaw, 'park-bench');
  };
  const bin = (x, z) => { K.cyl(0.26, 0.21, 0.72, 8, x, 0.36, z, PAL.green); K.cyl(0.28, 0.28, 0.07, 8, x, 0.74, z, PAL.gold); K.cyl(0.2, 0.2, 0.02, 8, x, 0.78, z, 0x2a2a2e); circle(x, z, 0.28); };
  const tub = (x, z, r = 0.42) => {
    K.cyl(r, r * 0.82, 0.42, 8, x, 0.21, z, PAL.wood); K.cyl(r + 0.02, r + 0.02, 0.05, 8, x, 0.33, z, 0x55504a); K.cyl(r - 0.04, r - 0.04, 0.04, 8, x, 0.42, z, 0x4a3524);
    for (let i = 0; i < 8; i++) {
      const a = RR(0, TAU), rr = RR(0, r - 0.1), fx = x + Math.cos(a) * rr, fz = z + Math.sin(a) * rr, h = RR(0.18, 0.4);
      S.color(0x3f9a4a).beam(fx, 0.42, fz, fx, 0.42 + h, fz, 0.012, 3);
      S.color(FLOWERS[(rand() * FLOWERS.length) | 0], 0.25).gem(fx, 0.44 + h, fz, 0.075, 0.05);
    }
    for (let i = 0; i < 5; i++) { const a = RR(0, TAU); K.cone(0.09, 0.3, 3, x + Math.cos(a) * (r - 0.12), 0.52, z + Math.sin(a) * (r - 0.12), 0x4fae56, { rz: RR(-0.4, 0.4), rx: RR(-0.4, 0.4) }); }
    circle(x, z, r + 0.04);
  };
  const topiary = (x, z, tiers = 2) => {
    K.box(0.62, 0.5, 0.62, x, 0.25, z, 0xc8703c); K.box(0.7, 0.08, 0.7, x, 0.5, z, 0xd8854c);
    K.cyl(0.06, 0.07, 0.9, 5, x, 0.95, z, PAL.wood2);
    let y = 1.5, r = 0.55;
    for (let t = 0; t < tiers; t++) {
      K.ball(r, x, y, z, 0x3f9a4a, { detail: 1, vary: 0.12 });
      for (let i = 0; i < 7; i++) { const a = RR(0, TAU), e = RR(-0.5, 0.9); S.color(BULBS[i % 5], 1, RR(0.05, 0.95)).gem(x + Math.cos(a) * Math.cos(e) * r * 0.97, y + Math.sin(e) * r * 0.97, z + Math.sin(a) * Math.cos(e) * r * 0.97, 0.04); }
      y += r + 0.28; r *= 0.68;
    }
    circle(x, z, 0.42);
  };
  const hay = (x, z, yaw, y = 0) => {
    K.at(x, y, z, yaw, (k) => { k.box(0.95, 0.46, 0.5, 0, 0.23, 0, 0xe2c25a, { vary: 0.12 }); for (const s of [-0.26, 0.26]) k.box(0.05, 0.48, 0.52, s, 0.23, 0, 0xa8843a); });
  };
  const signpost = (x, z) => {
    K.cyl(0.05, 0.06, 2.6, 5, x, 1.3, z, PAL.cream); K.ball(0.1, x, 2.66, z, PAL.gold); circle(x, z, 0.14);
    const arrows = [[0.2, PAL.red, 2.3], [-1.3, PAL.blue, 1.98], [1.75, PAL.green, 1.66], [2.9, PAL.pink, 1.34]];
    for (const [yaw, col, y] of arrows) K.at(x, y, z, yaw, (k) => { k.box(0.8, 0.2, 0.04, 0.42, 0, 0, col); k.cone(0.17, 0.26, 3, 0.94, 0, 0, col, { sz: 0.25, rz: -Math.PI / 2 }); });
  };
  // glowing boarding pad
  const pad = (p, col) => {
    K.cyl(p.r + 0.05, p.r + 0.09, 0.04, 20, p.x, 0.02, p.z, PAL.cream);
    K.cyl(p.r - 0.04, p.r - 0.04, 0.03, 20, p.x, 0.05, p.z, col, { glow: 0.8, fx: 2 });
    S.color(0xfff2a0, 1, 2).star(p.x, 0.075, p.z, p.r * 0.72);
    for (let i = 0; i < 10; i++) { const a = i / 10 * TAU; S.color(BULBS[i % 4], 1, (i % 5 + 0.5) / 5).gem(p.x + Math.cos(a) * (p.r + 0.02), 0.07, p.z + Math.sin(a) * (p.r + 0.02), 0.05, 0.04); }
    pool(p.x, p.z, 1.7, col);
  };
  // a board on two posts with a sign; front = local +Z
  const board = (cell, w, h, x, z, yaw, y, frame = PAL.wood2) => {
    K.at(x, 0, z, yaw, (k) => {
      for (const s of [-1, 1]) { k.cyl(0.05, 0.06, y + h / 2 + 0.1, 5, s * (w / 2 + 0.02), (y + h / 2 + 0.1) / 2, -0.02, frame); k.ball(0.08, s * (w / 2 + 0.02), y + h / 2 + 0.16, -0.02, PAL.gold); }
      k.box(w + 0.1, h + 0.1, 0.06, 0, y, -0.02, frame);
    });
    sign(cell, w, h, x, z, yaw, 0, y, 0.016);
  };
  // little villager-ish figure (stall keepers)
  const keeper = (k, x, y, z, shirt, hat) => {
    k.cyl(0.14, 0.22, 0.55, 6, x, y + 0.28, z, shirt); k.ball(0.17, x, y + 0.72, z, 0xf2c9a0, { detail: 1 });
    k.cyl(0.19, 0.19, 0.04, 8, x, y + 0.86, z, hat); k.cyl(0.12, 0.13, 0.14, 8, x, y + 0.94, z, hat);
  };

  // ticket booth (front = +Z, faces the entrance walk)
  {
    const x = -12.4, z = -4.7, yaw = 0.35, litFrom = K.g.length;
    K.at(x, 0, z, yaw, (k) => {
      k.box(1.8, 0.1, 1.8, 0, 0.05, 0, PAL.stone);
      for (let i = 0; i < 6; i++) { k.box(0.28, 1.0, 0.06, -0.7 + i * 0.28, 0.6, 0.82, i % 2 ? PAL.cream : PAL.teal); k.box(0.06, 1.0, 0.28, 0.82, 0.6, -0.7 + i * 0.28, i % 2 ? PAL.cream : PAL.teal); k.box(0.06, 1.0, 0.28, -0.82, 0.6, -0.7 + i * 0.28, i % 2 ? PAL.teal : PAL.cream); }
      k.box(1.7, 2.1, 0.06, 0, 1.15, -0.82, PAL.teal);
      k.box(1.9, 0.07, 0.36, 0, 1.12, 0.92, PAL.wood);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(0.1, 2.2, 0.1, sx * 0.82, 1.2, sz * 0.82, PAL.cream);
      k.box(1.8, 0.5, 0.08, 0, 2.05, 0.84, PAL.gold);
      k.cone(1.5, 0.95, 8, 0, 2.75, 0, stripes([PAL.red, PAL.cream], 8), { ry: Math.PI / 8 });
      k.ball(0.14, 0, 3.28, 0, PAL.gold, { glow: 0.5 });
      keeper(k, 0, 0.72, 0.1, PAL.red, PAL.navy);
      for (let i = 0; i < 4; i++) k.box(0.16, 0.02, 0.08, -0.5 + i * 0.2, 1.17, 0.95, [PAL.pink, 0xfff2a0, 0xbfe8ff, PAL.cream][i], { ry: RR(-0.4, 0.4) });
    });
    K.lit(litFrom, 0.2);
    sign('tickets', 1.5, 0.45, x, z, yaw, 0, 2.05, 0.885);
    for (let i = 0; i < 7; i++) { const lx = -0.78 + i * 0.26, c = Math.cos(yaw), s = Math.sin(yaw); S.color(BULBS[i % 4], 1, (i % 4 + 0.5) / 4).gem(x + lx * c + 0.9 * s, 2.36, z - lx * s + 0.9 * c, 0.055); }
    box(x, z, 0.95, 0.95, yaw, 'park-tickets'); pool(x + 0.5, z + 1.3, 2.2, 0xffc070);
    const c = Math.cos(yaw), s = Math.sin(yaw), bx = x + 0.9 * c + 0.9 * s, bz = z - 0.9 * s + 0.9 * c;
    for (let k = 0; k < 4; k++) deco.push({ x: bx + RR(-0.3, 0.3), y: 3.2 + RR(0, 0.6), z: bz + RR(-0.3, 0.3), ax: bx, ay: 2.3, az: bz, c: BRIGHT[(k * 2 + 1) % 8] });
  }
  // map board (faces the gate)
  { const x = -12.3, z = 4.5, yaw = -2.1; board('map', 1.76, 1.32, x, z, yaw, 1.55); K.at(x, 0, z, yaw, (k) => k.box(2.2, 0.08, 0.5, 0, 2.36, -0.02, PAL.red, { rx: 0.0 })); box(x, z, 1.0, 0.12, yaw, 'park-map'); }

  // ---------------------------------------------------------------- fountain
  {
    const fx = P.fountain.x, fz = P.fountain.z;
    K.cyl(2.05, 2.15, 0.14, 12, fx, 0.07, fz, PAL.stone, { vary: 0.07 });
    K.cyl(1.75, 1.85, 0.5, 12, fx, 0.39, fz, 0xd8d2c4, { vary: 0.06 });
    K.cyl(1.58, 1.58, 0.06, 12, fx, 0.63, fz, 0x5fd0ff, { glow: 0.55, vary: 0.1 });
    K.cyl(1.8, 1.8, 0.08, 12, fx, 0.66, fz, 0xe8e2d4, { open: true });
    K.cyl(0.26, 0.36, 1.25, 8, fx, 1.25, fz, 0xd8d2c4);
    K.cyl(0.95, 0.3, 0.32, 10, fx, 1.95, fz, 0xe8e2d4);
    K.cyl(0.86, 0.86, 0.04, 10, fx, 2.11, fz, 0x7fe0ff, { glow: 0.6 });
    K.cyl(0.14, 0.2, 0.7, 6, fx, 2.45, fz, 0xd8d2c4);
    K.cyl(0.42, 0.14, 0.18, 8, fx, 2.86, fz, 0xe8e2d4);
    K.gem(0.2, fx, 3.25, fz, PAL.gold, { glow: 1, fx: 0.5, sy: 1.5 });
    for (let i = 0; i < 8; i++) {
      const a = (i + 0.5) / 8 * TAU, c = Math.cos(a), s = Math.sin(a);
      S.color(0xbfefff, 0.7, 0.1 + (i % 4) * 0.2);
      S.beam(fx + c * 0.84, 2.1, fz + s * 0.84, fx + c * 1.15, 1.6, fz + s * 1.15, 0.03, 3).beam(fx + c * 1.15, 1.6, fz + s * 1.15, fx + c * 1.32, 0.66, fz + s * 1.32, 0.035, 3);
      S.beam(fx + c * 0.38, 2.92, fz + s * 0.38, fx + c * 0.6, 2.13, fz + s * 0.6, 0.02, 3);
    }
    for (let i = 0; i < 16; i++) { const a = i / 16 * TAU; S.color(BULBS[i % 4], 1, (i % 4 + 0.5) / 4).gem(fx + Math.cos(a) * 1.9, 0.68, fz + Math.sin(a) * 1.9, 0.06); }
    circle(fx, fz, 2.05, 'park-fountain'); pool(fx, fz, 4.4, 0x60d8ff);
    for (const d of [62, 118, 242, 298]) { const a = d * DEG, x = fx + Math.cos(a) * 3.5, z = fz + Math.sin(a) * 3.5; bench(x, z, Math.atan2(fx - x, fz - z)); }
    tub(fx, fz + 3.3); tub(fx, fz - 3.3);
    bin(fx + Math.cos(150 * DEG) * 3.6, fz + Math.sin(150 * DEG) * 3.6);
  }

  // ---------------------------------------------------------------- Ferris wheel: supports, deck, pad, sign
  {
    const W = P.wheel, X = 1.32;
    for (const sx of [-1, 1]) {
      const hx = W.x + sx * X, fx = W.x + sx * (X + 0.3);
      for (const sz of [-1, 1]) {
        S.color(sx * sz > 0 ? PAL.white : PAL.cream).beam(hx, W.hubY, W.z, fx, 0.2, W.z + sz * 3.8, 0.11, 4);
        K.box(0.7, 0.3, 0.7, fx, 0.15, W.z + sz * 3.8, PAL.stone); circle(fx, W.z + sz * 3.8, 0.42, 'park-wheel');
        for (let k = 1; k < 8; k++) { const t = k / 8; S.color(BULBS[k % 4], 1, (k % 4 + 0.5) / 4).gem(hx + (fx - hx) * t + sx * 0.14, W.hubY + (0.2 - W.hubY) * t, W.z + sz * 3.8 * t, 0.07); }
      }
      const yb = 4.6, zb = 3.8 * (1 - (yb - 0.2) / (W.hubY - 0.2)), xb = hx + (fx - hx) * (1 - (yb - 0.2) / (W.hubY - 0.2));
      S.color(PAL.gold).beam(xb, yb, W.z - zb, xb, yb, W.z + zb, 0.07, 4);
      K.box(0.36, 0.6, 0.6, hx, W.hubY, W.z, PAL.red);
    }
    K.box(2.5, 0.2, 4.7, W.x, 0.1, W.z, PAL.wood, { vary: 0.08 });
    K.box(2.6, 0.06, 0.3, W.x, 0.2, W.z - 2.3, PAL.red); K.box(2.6, 0.06, 0.3, W.x, 0.2, W.z + 2.3, PAL.red);
    for (const sx of [-1, 1]) for (const z of [-2.25, -1.1, 1.1, 2.25]) { if (sx < 0 && Math.abs(z) < 1.2) continue; S.color(PAL.cream).box(W.x + sx * 1.2, 0.65, W.z + z, 0.04, 0.45, 0.04); }
    for (const y of [0.6, 1.05]) { S.color(PAL.gold).beam(W.x + 1.2, y, W.z - 2.25, W.x + 1.2, y, W.z + 2.25, 0.03, 4); for (const sz of [-1, 1]) S.beam(W.x - 1.2, y, W.z + sz * 2.25, W.x - 1.2, y, W.z + sz * 1.1, 0.03, 4); }
    box(W.x, W.z, 1.3, 2.4, 0, 'park-wheel');
    pad(W.pad, 0xff7fb5);
    // gateway banner over the boarding spot
    for (const sz of [-1, 1]) {
      K.cyl(0.06, 0.07, 2.9, 6, W.x - 1.25, 1.45, W.z + sz * 1.12, PAL.blue); K.ball(0.11, W.x - 1.25, 2.98, W.z + sz * 1.12, PAL.gold, { glow: 0.5 });
      for (let k = 0; k < 5; k++) S.color(BULBS[k % 4], 1, (k % 4 + 0.5) / 4).gem(W.x - 1.33, 0.5 + k * 0.45, W.z + sz * 1.12, 0.055);
    }
    K.box(0.07, 0.66, 2.2, W.x - 1.25, 2.5, W.z, PAL.blue);
    signs.push(signQuad('ferris', 2.0, 0.6, W.x - 1.295, 2.5, W.z, -Math.PI / 2));
    pool(W.x, W.z, 6.5, 0xff80c0);
  }

  // ---------------------------------------------------------------- carousel base, pad, sign
  {
    const CA = P.carousel;
    K.cyl(CA.R + 0.22, CA.R + 0.3, 0.1, 24, CA.x, 0.05, CA.z, 0x6a5a8c);
    circle(CA.x, CA.z, CA.R + 0.2, 'park-carousel');
    pad(CA.pad, 0x4fd6c8);
    const sx = CA.pad.x - 1.25, sz = CA.pad.z - 0.75;
    board('carousel', 1.5, 0.45, sx, sz, Math.atan2(-0.8, 0.6) + 0.5, 1.75, 0xa02c6a); circle(sx, sz, 0.2);
    pool(CA.x, CA.z, 6.2, 0xffd060);
  }

  // ---------------------------------------------------------------- balloon-pop booth (built with front = +Z, then turned to face north)
  const balloons = [], ballHomes = [], physStatics = [];
  {
    const B = P.booth;
    const litFrom = K.g.length;
    K.at(B.x, 0, B.z, Math.PI, (k) => {
      k.box(3.9, 0.08, 2.5, 0, 0.04, 0, PAL.wood, { vary: 0.08 });
      k.box(3.6, 2.6, 0.1, 0, 1.38, -1.1, PAL.navy, { vary: 0.03 });
      for (const sx of [-1, 1]) for (let i = 0; i < 5; i++) k.box(0.08, 2.6, 0.44, sx * 1.8, 1.38, -0.88 + i * 0.44, i % 2 ? PAL.cream : PAL.red);
      for (let i = 0; i < 9; i++) k.box(0.4, 0.9, 0.08, -1.6 + i * 0.4, 0.5, 1.14, i % 2 ? PAL.cream : PAL.red);
      k.box(3.6, 0.9, 0.06, 0, 0.5, 0.74, PAL.wood2);
      k.box(3.8, 0.06, 0.56, 0, 0.95, 0.95, PAL.cream);
      k.box(1.5, 0.03, 0.34, 0, 0.99, 0.97, PAL.gold); for (const s of [-1, 1]) { k.box(1.5, 0.05, 0.03, 0, 1.02, 0.97 + s * 0.17, PAL.wood2); k.box(0.03, 0.05, 0.34, s * 0.75, 1.02, 0.97, PAL.wood2); }
      for (const sx of [-1, 1]) k.box(0.12, 3.7, 0.12, sx * 1.8, 1.85, 1.3, PAL.gold);
      for (let i = 0; i < 10; i++) k.box(0.39, 0.06, 3.0, -1.755 + i * 0.39, 2.95 - 0.0, 0.1, i % 2 ? PAL.cream : PAL.red, { rx: 0.12 });
      k.box(3.5, 0.62, 0.08, 0, 3.42, 1.42, PAL.gold);
      // prizes
      const plush = (x, col) => { k.ball(0.16, x, 1.14, 0.9, col, { detail: 1 }); k.ball(0.11, x, 1.37, 0.9, col, { detail: 1 }); k.ball(0.045, x - 0.08, 1.47, 0.9, col); k.ball(0.045, x + 0.08, 1.47, 0.9, col); };
      plush(-1.5, PAL.pink); plush(-1.15, 0xc8a070); plush(1.5, 0x8fd0ff);
      keeper(k, 1.35, 0.08, -0.2, PAL.purple, PAL.gold);
      k.box(3.4, 0.05, 0.2, 0, 2.62, -1.0, PAL.gold);
    });
    K.lit(litFrom, 0.22);
    const S2 = new Soup(0.04);
    for (let i = 0; i < 20; i++) { const x = -1.8 + (i + 0.5) * 0.18; S2.color(i % 2 ? PAL.gold : PAL.teal, 0.1).tri2([x - 0.09, 2.78, 1.6], [x + 0.09, 2.78, 1.6], [x, 2.56, 1.6]); }
    for (let i = 0; i < 14; i++) S2.color(BULBS[i % 4], 1, (i % 5 + 0.5) / 5).gem(-1.75 + i * 0.27, 3.06, 1.5, 0.065);
    for (let c = 0; c < 5; c++) for (let r = 0; r < 3; r++) {
      const lx = (c - 2) * 0.62, ly = 1.22 + r * 0.5, lz = -0.82;
      S2.color(0x15183a).gem(lx, ly - 0.26, -1.03, 0.035);
      balloons.push({ x: B.x - lx, y: ly, z: B.z - lz, c: BRIGHT[(c * 3 + r * 5) % 8] });
    }
    const g2 = S2.build(); g2.rotateY(Math.PI); g2.translate(B.x, 0, B.z); K.add(g2);
    for (let i = 0; i < 5; i++) ballHomes.push({ x: B.x - (-0.5 + i * 0.25), y: 1.005 + 0.072, z: B.z - 0.97 });
    signs.push(signQuad('pop', 3.3, 0.495, B.x, 3.42, B.z - 1.465, Math.PI));
    box(B.x, B.z + 0.0, 1.95, 1.3, 0, 'park-booth');
    physStatics.push({ x: B.x, y: 0.5, z: B.z - 0.95, hx: 1.9, hy: 0.5, hz: 0.28 }, { x: B.x, y: 1.4, z: B.z + 1.1, hx: 1.85, hy: 1.4, hz: 0.07 },
      { x: B.x - 1.8, y: 1.4, z: B.z, hx: 0.06, hy: 1.4, hz: 1.1 }, { x: B.x + 1.8, y: 1.4, z: B.z, hx: 0.06, hy: 1.4, hz: 1.1 });
    pool(B.x, B.z - 1.6, 3.4, 0xffc060);
    tub(B.x - 2.5, B.z - 0.9, 0.36); tub(B.x + 2.5, B.z - 0.9, 0.36);
  }

  // ---------------------------------------------------------------- snack carts
  const cart = (x, z, yaw, o) => {
    const litFrom = K.g.length;
    K.at(x, 0, z, yaw, (k) => {
      k.box(1.4, 0.75, 0.85, 0, 0.85, 0, o.body);
      for (let i = 0; i < 5; i++) k.box(0.14, 0.76, 0.02, -0.56 + i * 0.28, 0.85, 0.43, PAL.cream);
      k.box(1.5, 0.06, 0.95, 0, 1.25, 0, PAL.cream);
      for (const s of [-1, 1]) { k.cyl(0.42, 0.42, 0.07, 10, -0.35, 0.42, s * 0.47, 0x4a3524, { rx: Math.PI / 2 }); k.cyl(0.1, 0.1, 0.1, 6, -0.35, 0.42, s * 0.49, PAL.gold, { rx: Math.PI / 2 }); }
      k.box(0.08, 0.5, 0.08, 0.55, 0.25, 0, 0x4a3524);
      k.box(0.05, 0.05, 0.9, 0.95, 1.05, 0, PAL.wood2); for (const s of [-1, 1]) k.box(0.3, 0.05, 0.05, 0.82, 1.05, s * 0.42, PAL.wood2);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(0.05, 1.15, 0.05, sx * 0.68, 1.85, sz * 0.42, PAL.cream);
      k.cone(1.25, 0.6, 4, 0, 2.72, 0, stripes(o.roof, 8), { ry: Math.PI / 4, sz: 0.72 });
      k.ball(0.09, 0, 3.06, 0, PAL.gold);
      o.top(k);
      keeper(k, -0.1, 0, -0.85, o.shirt, PAL.cream);
    });
    K.lit(litFrom, 0.2);
    if (o.sign) sign(o.sign, 1.25, 0.375, x, z, yaw, 0, 0.87, 0.445);
    for (let i = 0; i < 6; i++) { const lx = -0.7 + i * 0.28, c = Math.cos(yaw), s = Math.sin(yaw); S.color(BULBS[i % 4], 1, (i % 4 + 0.5) / 4).gem(x + lx * c + 0.5 * s, 2.4, z - lx * s + 0.5 * c, 0.05); }
    box(x, z, 0.85, 0.6, yaw, 'park-cart'); pool(x, z, 2.4, 0xffb860);
  };
  cart(-10.1, 5.6, -2.6, { body: PAL.red, roof: [PAL.red, PAL.cream], shirt: 0xffffff, sign: 'popcorn', top: (k) => {
    k.box(0.9, 0.7, 0.6, -0.1, 1.63, 0, 0xfff3b8, { glow: 0.35 }); k.ball(0.3, -0.1, 1.5, 0, 0xfff0a0, { detail: 1, glow: 0.5, sy: 0.7 });
    for (let i = 0; i < 3; i++) { k.box(0.16, 0.24, 0.12, 0.48, 1.4, -0.26 + i * 0.26, i % 2 ? PAL.cream : PAL.red); k.ball(0.09, 0.48, 1.55, -0.26 + i * 0.26, 0xfff3b0); }
  } });
  cart(-0.6, 7.0, 2.7, { body: 0xff7fb5, roof: [0xff7fb5, PAL.white], shirt: 0xbfe8ff, top: (k) => {
    k.cyl(0.38, 0.3, 0.3, 10, -0.2, 1.43, 0, 0xd0d6e0);
    k.ball(0.26, -0.2, 1.62, 0, 0xffb0d8, { detail: 1, glow: 0.3 });
    const cs = [0xffb0d8, 0xa8e0ff, 0xfff0a0, 0xd0b0ff];
    for (let i = 0; i < 4; i++) { const z = -0.33 + i * 0.22; k.cone(0.035, 0.3, 4, 0.45, 1.42, z, PAL.cream, { rx: Math.PI }); k.ball(0.14, 0.45, 1.68, z, cs[i], { detail: 1, glow: 0.3, sy: 1.25 }); }
  } });
  for (const [cx, cz] of [[-10.1, 5.6], [-0.6, 7.0]]) for (let k = 0; k < 4; k++) deco.push({ x: cx + RR(-0.35, 0.35), y: 3.5 + RR(0, 0.6), z: cz + RR(-0.35, 0.35), ax: cx, ay: 2.6, az: cz, c: BRIGHT[(k * 3 + (cx < -5 ? 0 : 2)) % 8] });

  // ---------------------------------------------------------------- strength tester
  {
    const x = 2.3, z = 8.9, yaw = -2.5;
    K.at(x, 0, z, yaw, (k) => {
      k.box(1.3, 0.25, 1.1, 0, 0.125, 0.1, PAL.red); k.box(0.5, 0.12, 0.4, 0, 0.31, 0.38, PAL.gold);
      k.box(0.56, 4.3, 0.14, 0, 2.4, -0.2, PAL.cream);
      const sc = [0x57b85a, 0x8fd04a, 0xffd23a, 0xffb03a, 0xff8a3c, 0xe23d3d, 0x8a5fd0];
      for (let i = 0; i < 7; i++) k.box(0.3, 0.46, 0.03, 0, 0.75 + i * 0.5, -0.12, sc[i], { glow: 0.5, fx: 0.08 + i * 0.13 });
      k.box(0.2, 0.1, 0.06, 0, 1.6, -0.09, 0x3a3a44);
      k.box(0.7, 0.1, 0.2, 0, 4.58, -0.2, PAL.red);
      k.cyl(0.26, 0.3, 0.26, 8, 0, 4.78, -0.2, PAL.gold, { glow: 0.5 }); k.ball(0.2, 0, 4.95, -0.2, PAL.gold, { glow: 0.5 });
      k.box(0.06, 1.0, 0.06, 0.65, 0.55, 0.45, PAL.wood2, { rz: 0.5 }); k.box(0.3, 0.2, 0.2, 0.4, 0.98, 0.45, 0x55504a, { rz: 0.5 });
    });
    const c = Math.cos(yaw), s = Math.sin(yaw);
    for (let i = 0; i < 9; i++) for (const sx of [-0.34, 0.34]) S.color(BULBS[i % 4], 1, 0.06 + i * 0.1).gem(x + sx * c - 0.11 * s, 0.6 + i * 0.47, z - sx * s - 0.11 * c, 0.055);
    S.color(PAL.gold, 1, 0.5).star(x - 0.2 * s, 5.5, z - 0.2 * c, 0.34, 'x');
    box(x, z, 0.7, 0.6, yaw, 'park-bell'); pool(x, z, 2.2, 0xffa0a0);
  }

  // ---------------------------------------------------------------- dressing
  lamp(-13.0, 2.9); lamp(-13.0, -2.9); lamp(-7.6, 3.6); lamp(-0.3, -4.2); lamp(-0.4, 4.3); lamp(-3.2, 11.2); lamp(-12.6, -9.2); lamp(-2.2, -8.2); lamp(-12.0, 8.3);
  topiary(-14.1, 3.9, 3); topiary(-14.1, -3.9, 3); topiary(-10.6, 10.2); topiary(-6.2, -12.4); topiary(-13.3, -6.9); topiary(-3.4, 13.4); topiary(-13.6, 6.6); topiary(1.4, -4.4, 3); topiary(1.4, 4.4, 3);
  hay(-4.6, 12.3, 0.3); hay(-5.5, 12.6, 1.4); hay(-4.9, 12.4, 0.5, 0.46); circle(-5.0, 12.4, 0.75);
  hay(-11.9, -11.4 + 3.2, 0.9); hay(-12.6, -7.7, -0.3); circle(-12.3, -8.0, 0.7);
  hay(0.6, 10.6, 0.2); hay(-0.3, 10.9, 1.2); hay(0.2, 10.7, 0.8, 0.46); circle(0.2, 10.75, 0.75);
  hay(-1.2, -10.2, 0.4); circle(-1.2, -10.2, 0.55);
  bin(-9.2, -1.0); bin(-4.3, 7.3); bin(1.6, -6.3);
  tub(-11.3, 1.9); tub(-11.3, -1.9); tub(-9.0, 9.9, 0.36);
  signpost(-9.6, 2.5);
  bench(-9.4, 12.0, Math.atan2(9.4, -12.0));

  // ---------------------------------------------------------------- roller coaster (track + supports)
  const coaster = buildCoaster();
  K.add(coaster.geo);
  { // the coaster's boarding pad: two barber-pole posts with gold tops mark it
    const cp = P.coaster.pad; pad(cp, 0xffd23a);
    for (const s of [-1, 1]) { for (let i = 0; i < 6; i++) K.cyl(0.055, 0.055, 0.4, 6, cp.x + s * 1.0, 0.2 + i * 0.4, cp.z, i % 2 ? PAL.cream : PAL.red); K.ball(0.11, cp.x + s * 1.0, 2.5, cp.z, PAL.gold); circle(cp.x + s * 1.0, cp.z, 0.08, 'park-coaster'); }
  }
  for (const p of coaster.posts) circle(p.x, p.z, 0.2, 'park-coaster');

  // deco balloon strings
  for (const d of deco) S.color(0xe8e8e8).beam(d.ax, d.ay, d.az, d.x, d.y - 0.24, d.z, 0.008, 3);

  K.add(S.build());
  const geo = K.build();
  return { geo, tris: geo.attributes.position.count / 3, signGeo: merge(signs), signTex: makeAtlas(), colliders: cols, pools, balloons, ballHomes, physStatics, deco, coaster };
}
