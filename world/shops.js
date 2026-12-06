// world/shops.js — the things you can buy in the Market Street shops.
// Every shop has a table by its front window (village/town.js builds it, with price tags). The goods on it are
// ordinary grabbables: pick one up and it is yours if you have the coins (they are spent by themselves); if you
// can't afford it, it hops back to the table when you let go. Food is eaten by holding it up to your mouth.
// Things you leave lying around find their own way back to the shop after a while, and are for sale again.
// Needs: interact (grabbables), build (coins), village layout. Budget: one small mesh per item (23), culled by distance.
// Debug: window.__lumenShops { state(), buy(shopId, itemId), eat(shopId, itemId), restock() }
import * as THREE from 'three';
import { paint, merge, C } from './env/util.js';
import { V, SHOPS, toWorld } from './village/layout.js';
import { STOCK, TABLE, slots } from './village/stock.js';

export async function init(ctx) {
  const { scene } = ctx;
  const interact = ctx.get('interact');
  if (!interact?.addGrabbable) { ctx.log?.('shops: no interact service, shops are display only'); return; }
  const audio = () => ctx.get('audio'), build = () => ctx.get('build'), player = () => ctx.get('player');
  const Y = V.y, _h = new THREE.Vector3(), _p = new THREE.Vector3(), _c = new THREE.Color();

  // ---------------------------------------------------------------- little models (vertex-coloured, origin at the centre)
  const tone = (hex, vary = 0.05) => { const c = C(hex); return (cx, cy, cz, nx, ny, nz, o) => { o.copy(c).multiplyScalar(1 - vary + 2 * vary * Math.random()); }; };
  const P = (g, col, x = 0, y = 0, z = 0, o = {}) => { if (o.sx) g.scale(o.sx, o.sy ?? 1, o.sz ?? o.sx); if (o.rx) g.rotateX(o.rx); if (o.rz) g.rotateZ(o.rz); g.translate(x, y, z); return paint(g, typeof col === 'function' ? col : tone(col), 0, 0); };
  const ico = (r, d = 1) => new THREE.IcosahedronGeometry(r, d), cy = (a, b, h, n = 8) => new THREE.CylinderGeometry(a, b, h, n, 1), bx = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const MODELS = {
    ball: (k) => { const a = C([0xd9463a, 0x3f8fd9][k % 2]), w = C(0xffffff); return { r: 0.09, geo: merge([P(ico(0.09, 1), (cx, cy2, cz, nx, ny, nz, o) => { o.copy(Math.abs(cy2) < 0.03 ? w : a); })]), body: { restitution: 0.86, rollDamp: 0.5, mass: 0.2 }, color: a.getHex() }; },
    balloon: (k) => { const c = [0xff5e7a, 0x5fd0ff][k % 2]; return { r: 0.13, geo: merge([P(ico(0.13, 1), c, 0, 0.02, 0, { sx: 1, sy: 1.2, sz: 1 }), P(cy(0.0, 0.03, 0.04, 5), c, 0, -0.15, 0), P(bx(0.006, 0.42, 0.006), 0xfff8ea, 0, -0.38, 0)]), body: { gravity: -0.045, airDrag: 1.6, restitution: 0.5, mass: 0.1, rollDamp: 3 }, color: c, glow: 0.55 }; },
    teddy: () => { const f = 0xb98a5a, m = 0xe8c9a0; return { r: 0.12, geo: merge([P(ico(0.085, 1), f, 0, -0.03, 0, { sx: 1, sy: 1.15, sz: 0.9 }), P(ico(0.07, 1), f, 0, 0.1, 0), P(ico(0.028, 0), f, -0.055, 0.16, 0), P(ico(0.028, 0), f, 0.055, 0.16, 0), P(ico(0.03, 0), m, 0, 0.085, 0.06),
      P(ico(0.012, 0), 0x241812, -0.025, 0.115, 0.062), P(ico(0.012, 0), 0x241812, 0.025, 0.115, 0.062), P(ico(0.035, 0), f, -0.095, -0.01, 0.01, { sx: 1, sy: 1.5, sz: 1 }), P(ico(0.035, 0), f, 0.095, -0.01, 0.01, { sx: 1, sy: 1.5, sz: 1 }),
      P(ico(0.04, 0), f, -0.05, -0.12, 0.03), P(ico(0.04, 0), f, 0.05, -0.12, 0.03), P(bx(0.09, 0.02, 0.012), 0xd9463a, 0, 0.045, 0.07)]), body: { restitution: 0.25, rollDamp: 6, mass: 0.3 }, color: f }; },
    cookie: () => ({ r: 0.065, geo: merge([P(cy(0.065, 0.06, 0.022, 9), 0xd9a05a), ...[[0.02, 0.03], [-0.03, 0.01], [0.01, -0.03], [-0.01, 0.04], [0.04, -0.01]].map(([x, z]) => P(ico(0.011, 0), 0x4a2a18, x, 0.013, z))]), body: { restitution: 0.2, rollDamp: 6, mass: 0.1 }, color: 0xd9a05a, flat: true }),
    cupcake: (k) => { const fr = [0xff8fc8, 0x8fd0ff][k % 2]; return { r: 0.065, geo: merge([P(cy(0.055, 0.04, 0.06, 8), 0xe8c07a, 0, -0.025, 0), P(ico(0.058, 1), fr, 0, 0.025, 0, { sx: 1, sy: 0.75, sz: 1 }), P(ico(0.035, 0), fr, 0, 0.065, 0), P(ico(0.017, 0), 0xd9463a, 0, 0.097, 0)]), body: { restitution: 0.2, rollDamp: 6, mass: 0.12 }, color: fr }; },
    lolly: (k) => { const c = [0xff5e7a, 0x7fc24a][k % 2]; return { r: 0.07, geo: merge([P(cy(0.006, 0.006, 0.17, 5), 0xfff8ea, 0, -0.07, 0), P(cy(0.055, 0.055, 0.016, 10), c, 0, 0.05, 0, { rx: Math.PI / 2 }), P(cy(0.033, 0.033, 0.02, 8), 0xffffff, 0, 0.05, 0, { rx: Math.PI / 2 }), P(cy(0.014, 0.014, 0.024, 6), c, 0, 0.05, 0, { rx: Math.PI / 2 })]), body: { restitution: 0.2, rollDamp: 6, mass: 0.08 }, color: c, glow: 0.5 }; },
    icecream: (k) => { const s1 = [0xfff2dc, 0xff8fc8, 0x9ad87a][k % 3], s2 = [0xff8fc8, 0x7a4a2c, 0xfff2dc][k % 3]; return { r: 0.075, geo: merge([P(cy(0.045, 0.004, 0.13, 8), 0xe8c07a, 0, -0.055, 0), P(ico(0.05, 1), s1, 0, 0.03, 0), P(ico(0.042, 1), s2, 0, 0.085, 0), P(ico(0.014, 0), 0xd9463a, 0, 0.128, 0)]), body: { restitution: 0.15, rollDamp: 6, mass: 0.12 }, color: s1 }; },
    flower: () => ({ r: 0.08, geo: merge([P(cy(0.006, 0.008, 0.22, 5), 0x4f9e3c, 0, -0.06, 0), P(bx(0.07, 0.004, 0.03), 0x4f9e3c, 0.035, -0.08, 0, { rz: 0.4 }), ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => P(ico(0.022, 0), 0xffcf4a, Math.cos(i * 0.785) * 0.045, 0.06 + Math.sin(i * 0.785) * 0.045, 0)), P(cy(0.03, 0.03, 0.02, 8), 0x6a4a2c, 0, 0.06, 0, { rx: Math.PI / 2 })]), body: { restitution: 0.15, rollDamp: 6, mass: 0.08 }, color: 0xffcf4a, glow: 0.45 }),
    pot: (k) => { const c = [0xff5e7a, 0xc09bff][k % 2]; return { r: 0.085, geo: merge([P(cy(0.06, 0.045, 0.08, 8), 0xc77b4a, 0, -0.045, 0), P(cy(0.052, 0.052, 0.01, 8), 0x4a3222, 0, -0.004, 0), P(cy(0.005, 0.005, 0.12, 4), 0x4f9e3c, 0, 0.05, 0), P(ico(0.035, 0), c, 0, 0.125, 0, { sx: 0.8, sy: 1.4, sz: 0.8 }), P(bx(0.06, 0.004, 0.025), 0x4f9e3c, 0.03, 0.03, 0, { rz: 0.5 }), P(bx(0.06, 0.004, 0.025), 0x4f9e3c, -0.03, 0.045, 0, { rz: -0.5 })]), body: { restitution: 0.1, rollDamp: 8, mass: 0.3 }, color: c }; },
    book: (k) => { const c = [0xb5413a, 0x3f6fb5, 0x5f8a4e][k % 3]; return { r: 0.085, geo: merge([P(bx(0.15, 0.03, 0.2), c), P(bx(0.14, 0.022, 0.19), 0xfff8ea, 0.006, 0, 0), P(bx(0.07, 0.004, 0.09), 0xffcf4a, 0, 0.016, 0)]), body: { restitution: 0.15, rollDamp: 8, mass: 0.25 }, color: c, flat: true }; },
    lantern: () => ({ r: 0.09, geo: merge([P(bx(0.1, 0.13, 0.1), 0xffd890), P(bx(0.13, 0.02, 0.13), 0x3a3a44, 0, 0.075, 0), P(bx(0.13, 0.02, 0.13), 0x3a3a44, 0, -0.075, 0), P(cy(0.03, 0.03, 0.012, 6), 0x3a3a44, 0, 0.11, 0, { rx: Math.PI / 2 })]), body: { restitution: 0.15, rollDamp: 8, mass: 0.3 }, color: 0xffd890, glow: 2.2 }),
  };
  const mats = new Map();
  const matFor = (glow = 0.3) => { if (!mats.has(glow)) mats.set(glow, new THREE.MeshLambertMaterial({ vertexColors: true, emissive: new THREE.Color(1, 1, 1).multiplyScalar(0), emissiveIntensity: 1 })); const m = mats.get(glow); m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `totalEmissiveRadiance += vColor.rgb * ${glow.toFixed(2)};`); }; m.customProgramCacheKey = () => 'lumen-shop-' + glow; return m; };

  // ---------------------------------------------------------------- one line of text above the table ("Bought!" / "costs 5 coins")
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 128;
  const g2 = cv.getContext('2d'), tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const note = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false }));
  note.scale.set(1.0, 0.25, 1); note.visible = false; note.renderOrder = 61; note.name = 'shop-note'; scene.add(note);
  let noteT = 0;
  function say(text, pos, good = true) {
    g2.clearRect(0, 0, 512, 128);
    g2.fillStyle = good ? 'rgba(36,74,52,0.94)' : 'rgba(96,44,36,0.94)'; g2.beginPath(); g2.roundRect(6, 14, 500, 100, 30); g2.fill();
    g2.strokeStyle = good ? '#ffd66b' : '#ffb39a'; g2.lineWidth = 5; g2.stroke();
    g2.fillStyle = '#fff8e6'; g2.textAlign = 'center'; g2.textBaseline = 'middle';
    let px = 44; do { g2.font = `700 ${px}px system-ui, sans-serif`; px -= 2; } while (g2.measureText(text).width > 460 && px > 18);
    g2.fillText(text, 256, 66); tex.needsUpdate = true;
    note.position.set(pos.x, pos.y + 0.42, pos.z); note.visible = true; noteT = 3.2;
  }
  const sfx = (name, pos, volume = 0.6, pitch = 1) => { try { audio()?.play?.(name, { position: pos, volume, pitch }); } catch { /* optional */ } };
  const clink = (pos) => { try { const a = audio(); a?.tone?.(1568, { position: pos, duration: 0.3, type: 'glass', volume: 0.5 }); setTimeout(() => a?.tone?.(2093, { position: pos, duration: 0.4, type: 'glass', volume: 0.45 }), 90); } catch { /* optional */ } };

  // ---------------------------------------------------------------- stock
  const items = [];
  for (const shop of SHOPS) {
    // the table top is a real surface for the physics, so goods rest on it instead of falling through
    const tc = toWorld(shop, TABLE.x, TABLE.z);
    try { interact.addStatic?.({ x: tc[0], y: Y + TABLE.top - 0.05, z: tc[1], yaw: shop.yaw, hx: TABLE.w / 2, hy: 0.05, hz: TABLE.d / 2, restitution: 0.2 }); } catch { /* older physics: goods just sleep in place */ }
    for (const sl of slots(shop.id)) {
      const it = sl.item, m = MODELS[it.id](sl.k), w = toWorld(shop, sl.lx, sl.lz);
      const mesh = new THREE.Mesh(m.geo, matFor(m.glow ?? 0.3)); mesh.name = `shop-${it.id}-${sl.k}`;
      mesh.position.set(w[0], Y + TABLE.top + (m.flat ? 0.03 : m.r) + 0.012, w[1]); mesh.rotation.y = shop.yaw + Math.PI + (sl.k - 0.5) * 0.3;
      scene.add(mesh);
      const st = { shop, item: it, mesh, model: m, owned: false, eaten: false, cool: 0, body: null };
      st.body = interact.addGrabbable(mesh, { kind: 'shop', radius: m.r, mass: 0.2, restitution: 0.3, rollDamp: 5, color: m.color, homeAfter: 80, pitch: 1.3, ...m.body, onGrab: (b) => onGrab(st, b) });
      items.push(st);
    }
  }
  function sendHome(st) {
    const b = st.body; if (!b) return;
    b.pos.copy(b.home); b.quat.copy(b.homeQuat); b.vel.set(0, 0, 0); b.angVel?.set(0, 0, 0);
    b.asleep = true; b.inWater = false; b.awayT = 0; st.owned = false;
  }
  function onGrab(st, b) {
    if (st.owned || st.eaten) return;
    const have = build()?.coins?.() ?? 0, it = st.item;
    if (have >= it.price) {
      build().addCoins(-it.price); st.owned = true; clink(b.pos);
      say(`${it.name}  −${it.price} coins`, b.pos, true);
      try { interact.burst?.(b.pos, _c.set(0xffd66b), 10, 0.8, 0.5, 0.5); } catch { /* fx optional */ }
      ctx.emit('shop-buy', { shop: st.shop.id, item: it.id, price: it.price });
    } else {
      say(`${it.name} costs ${it.price}. You have ${have}.`, b.pos, false); sfx('ui', b.pos, 0.5, 0.6);
    }
  }
  ctx.on('release', (d) => {
    const st = d?.object && items.find((s) => s.mesh === d.object); if (!st) return;
    if (st.eaten) { sendHome(st); st.cool = 25; }                       // eaten: comes back to the table later
    else if (!st.owned) { sendHome(st); sfx('pop', st.body.pos, 0.3, 1.2); }   // not paid for: hops back
  });
  function eat(st) {
    st.eaten = true; st.mesh.visible = false;
    const p = st.body.pos; sfx('pop', p, 0.55, 0.7); setTimeout(() => sfx('bubble', p, 0.5, 1.4), 140);
    try { interact.burst?.(p, _c.set(st.model.color), 14, 1.0, 0.5, 0.6); } catch { /* fx optional */ }
    say('Yum!', p, true); try { player()?.haptic?.('both', 0.5, 60); } catch { /* optional */ }
    if (!st.body.held) { sendHome(st); st.cool = 25; }
    ctx.emit('shop-eat', { item: st.item.id });
  }

  let nearT = 0, near = true;
  ctx.onUpdate((dt) => {
    if (noteT > 0) { noteT -= dt; note.material.opacity = Math.min(1, noteT * 2); if (noteT <= 0) note.visible = false; else note.position.y += dt * 0.08; }
    const pl = player(); if (pl?.headPosition) pl.headPosition(_h); else ctx.camera.getWorldPosition(_h);
    nearT -= dt; if (nearT <= 0) { nearT = 0.5; const dx = _h.x - 48, dz = _h.z - 30; near = dx * dx + dz * dz < 38 * 38; }
    for (let i = 0; i < items.length; i++) {
      const st = items[i], b = st.body;
      if (st.eaten) { if (!b.held) { st.cool -= dt; if (st.cool <= 0) { st.eaten = false; st.mesh.visible = true; } } continue; }
      st.mesh.visible = near || st.owned;
      if (!st.owned) continue;
      if (b.held) {
        if (st.item.edible) { _p.copy(b.pos); _p.y += 0.05; if (_p.distanceToSquared(_h) < 0.19 * 0.19) eat(st); }
      } else if (b.asleep && b.pos.distanceToSquared(b.home) < 0.01) st.owned = false;                   // found its way back: for sale again
      else if (b.pos.y > Y + 60 || b.pos.y < -30) sendHome(st);                                       // balloon flew off / fell off the island
    }
  });

  window.__lumenShops = {
    items,
    state: () => items.map((s) => ({ shop: s.shop.id, item: s.item.id, owned: s.owned, eaten: s.eaten, y: +s.body.pos.y.toFixed(2), home: s.body.pos.distanceTo(s.body.home) < 0.05 })),
    buy(shopId, itemId) { const st = items.find((s) => s.shop.id === shopId && s.item.id === itemId && !s.owned && !s.eaten); if (!st) return false; onGrab(st, st.body); return st.owned; },
    eat(shopId, itemId) { const st = items.find((s) => s.shop.id === shopId && s.item.id === itemId && s.owned && !s.eaten); if (!st) return false; eat(st); return true; },
    restock() { for (const s of items) { s.eaten = false; s.cool = 0; s.mesh.visible = true; sendHome(s); } },
  };
  ctx.log?.('shops ready', items.length, 'things for sale in', SHOPS.length, 'shops;', Object.values(STOCK).flat().length, 'kinds');
}
