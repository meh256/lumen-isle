// world/letters.js — post! A new letter from one of the neighbours waits in the mailbox outside your house every
// morning. Walk up to the mailbox to read it (it floats up as a card); the first read of each letter tucks a few
// coins of "pocket money" into your toolbox. One sprite, drawn only while you stand at the mailbox.
// Debug: window.__lumenLetters { next(), state() }
import * as THREE from 'three';

const LETTERS = [
  ['Mira', 'Dear neighbour, I baked too many cookies again. Come by the bakery on Market Street and take one off the table!'],
  ['Pip', 'HELLO!! Did you find the swings yet? They are behind the shops. Also I saw a gold star on a roof. Or a bird. Not sure.'],
  ['Old Fen', 'Young one, the lighthouse beam turns all night to guide the sky whales. Stand by the fountain at dusk and watch it sweep.'],
  ['Nilo', 'New at the Toy Box: bouncy balls that bounce REALLY high. Try one off the fountain. Do not tell Faye it was my idea.'],
  ['Tobble', 'Caught a fish as long as my arm off the pier. Well. As long as Pip\'s arm. Rod is waiting for you if you fancy a go.'],
  ['Faye', 'The sunflowers by the windmill are taller than me now. Follow the stepping stones from the end of Condo Row to see.'],
  ['Tess', 'I made a new ice cream flavour: sunset swirl. Hold it up to your mouth and it is gone in one bite. Three scoops left!'],
  ['Bram', 'A tip from an old trader: a rug, a lamp and a plant make any room feel like home. Your toolbox has all three.'],
  ['Juno', 'I oiled the Ferris wheel this morning. Smooth as butter. You can see the whole island from the very top!'],
  ['Wren', 'The pumpkins in the garden behind the flats are nearly ready. Mind the scarecrow, he startles easily.'],
  ['Sunni', 'Tonight the aurora should be green and violet. Best seat on the isle: the bench by the fountain. Bring a friend.'],
  ['Odo', 'A story book for a rainy day waits at Owl Books. The armchair by the window is the comfiest spot in town. Hoo hoo.'],
];

export async function init(ctx) {
  const { scene } = ctx;
  const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };
  let index = Math.max(0, parseInt(store.get('lumen-letter'), 10) || 0) % LETTERS.length;
  let read = store.get('lumen-letter-read') === String(index);
  let box = null;
  const adopt = () => { const ph = ctx.get('village')?.playerHouse; if (ph?.toWorld && !box) { box = ph.toWorld(2.1, 4.6); box.y = (ph.floorY ?? box.y) - 0.03; } return !!box; };
  if (!adopt()) ctx.on('service', (name) => { if (name === 'village') adopt(); });

  const cv = document.createElement('canvas'); cv.width = 640; cv.height = 400;
  const g = cv.getContext('2d'), tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const card = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false, opacity: 0 }));
  card.scale.set(1.28, 0.8, 1); card.center.set(0.5, 0); card.visible = false; card.renderOrder = 62; card.name = 'letter-card'; scene.add(card);
  // a little flag-up marker over the mailbox while a letter is unread (tiny additive diamond, part of the same sprite pool budget)
  const flag = new THREE.Mesh(new THREE.OctahedronGeometry(0.07, 0), new THREE.MeshBasicMaterial({ color: 0xffd66b, fog: false })); flag.name = 'letter-flag'; flag.visible = false; scene.add(flag);

  function draw() {
    const [from, text] = LETTERS[index];
    g.clearRect(0, 0, 640, 400);
    g.fillStyle = '#fbf3df'; g.beginPath(); g.roundRect(8, 8, 624, 384, 22); g.fill(); g.lineWidth = 6; g.strokeStyle = '#c9962b'; g.stroke();
    g.strokeStyle = 'rgba(180,140,80,0.25)'; g.lineWidth = 2; for (let y = 120; y < 340; y += 44) { g.beginPath(); g.moveTo(40, y + 20); g.lineTo(600, y + 20); g.stroke(); }
    g.fillStyle = '#d9463a'; g.fillRect(540, 28, 64, 76); g.fillStyle = '#fff3cf'; g.font = '700 40px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('★', 572, 68);   // the stamp
    g.textAlign = 'left'; g.fillStyle = '#7a2c1c'; g.font = 'italic 700 40px Georgia, serif'; g.fillText('A letter for you', 40, 62);
    g.fillStyle = '#3c2a18'; g.font = '500 30px Georgia, serif';
    const words = text.split(' '), lines = []; let cur = '';
    for (const w of words) { const t = cur ? cur + ' ' + w : w; if (g.measureText(t).width > 560 && cur) { lines.push(cur); cur = w; } else cur = t; }
    if (cur) lines.push(cur);
    lines.slice(0, 5).forEach((l, i) => g.fillText(l, 40, 126 + i * 44));
    g.textAlign = 'right'; g.fillStyle = '#7a2c1c'; g.font = 'italic 700 34px Georgia, serif'; g.fillText('— ' + from, 600, 358);
    tex.needsUpdate = true;
  }
  draw();
  const advance = () => { index = (index + 1) % LETTERS.length; read = false; store.set('lumen-letter', String(index)); draw(); };
  ctx.on('daybreak', advance);

  const head = new THREE.Vector3(); let show = 0;
  ctx.onUpdate((dt, t) => {
    if (!box) return;
    const pl = ctx.get('player'); if (pl?.headPosition) pl.headPosition(head); else ctx.camera.getWorldPosition(head);
    const dx = head.x - box.x, dz = head.z - box.z, d2 = dx * dx + dz * dz;
    if (d2 > 30 * 30) { card.visible = flag.visible = false; return; }
    const near = d2 < 1.7 * 1.7;
    show += ((near ? 1 : 0) - show) * Math.min(1, dt * 6);
    card.visible = show > 0.02;
    if (card.visible) { card.position.set(box.x, box.y + 1.55 + 0.12 * show, box.z); card.material.opacity = show; card.scale.set(1.28 * (0.7 + 0.3 * show), 0.8 * (0.7 + 0.3 * show), 1); }
    flag.visible = !read; if (flag.visible) { flag.position.set(box.x, box.y + 1.62 + Math.sin(t * 3) * 0.05, box.z); flag.rotation.y = t * 2; }
    if (near && !read && show > 0.8) {
      read = true; store.set('lumen-letter-read', String(index));
      try { const a = ctx.get('audio'); a?.play?.('chime', { position: card.position, volume: 0.5 }); } catch { /* optional */ }
      try { ctx.get('build')?.addCoins?.(5); } catch { /* optional */ }
      ctx.emit('letter-read', { from: LETTERS[index][0], index });
    }
  });
  window.__lumenLetters = { next() { advance(); return LETTERS[index][0]; }, state: () => ({ index, from: LETTERS[index][0], read, box: box && [box.x, box.y, box.z].map((n) => +n.toFixed(2)) }) };
}
