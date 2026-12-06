// world/onboard.js — title-screen onboarding.
// - "How to play" card whenever the page can do VR (headset browser).
// - "Friends can watch" card with a QR code when the mirror relay is running next to the game (Steam Frame install:
//   http://localhost:8091/info answers with the headset's Wi-Fi address).
// Both cards live inside #overlay, so they disappear in VR along with the rest of the title screen.
const RELAY = 'http://localhost:8091';

export async function init(ctx) {
  const { params } = ctx;
  if (params.has('spectate') || params.has('cam')) return;
  const overlay = document.getElementById('overlay');
  if (!overlay) return;

  const css = document.createElement('style');
  css.textContent = `
    .lo-card { position: absolute; top: 16px; width: min(330px, 42vw); box-sizing: border-box; padding: 16px 18px; border-radius: 18px;
      background: rgba(18,16,40,.78); border: 1px solid rgba(255,200,130,.45); color: #e8ecff; font: 500 14px/1.45 system-ui, sans-serif;
      box-shadow: 0 10px 40px rgba(0,0,0,.35); opacity: 0; transform: translateY(-8px); transition: opacity .6s ease, transform .6s ease; }
    .lo-card.on { opacity: 1; transform: none; }
    .lo-card h2 { margin: 0 0 8px; font: 600 19px Georgia, serif; color: #ffd89a; }
    .lo-card ul { margin: 0; padding-left: 18px; } .lo-card li { margin: 3px 0; }
    .lo-card b { color: #fff; } .lo-card code { color: #ffe2b0; font: 600 13px ui-monospace, monospace; word-break: break-all; }
    #lo-how { left: 16px; } #lo-watch { right: 16px; text-align: center; }
    #lo-qr { display: block; margin: 10px auto 8px; width: 150px; height: 150px; image-rendering: pixelated; border-radius: 10px; background: #fff; }
    @media (max-width: 760px) { #lo-how { display: none; } #lo-watch { width: min(330px, calc(100vw - 32px)); } }`;
  document.head.appendChild(css);
  const card = (id, html) => { const d = document.createElement('div'); d.id = id; d.className = 'lo-card'; d.innerHTML = html; overlay.appendChild(d); return d; };

  // ---- how to play (only where VR is possible; the desktop preview has its own hint line)
  let vr = false;
  try { vr = !!(await navigator.xr?.isSessionSupported?.('immersive-vr')); } catch {}
  if (vr) {
    const how = card('lo-how', `<h2>How to play</h2><ul>
      <li><b>Left stick</b> walk · <b>right stick</b> turn, push forward to teleport</li>
      <li><b>Squeeze</b> to grab and throw · <b>Y / X</b> opens the wrist menu</li>
      <li>Throw the <b>golden orbs</b> through the rings on the west beach to earn <b>coins</b></li>
      <li>Press <b>B</b> for the <b>toolbox</b> and furnish your house in the village (blue roof, gold star)</li>
      <li>Grab the rod on the pier to go <b>fishing</b> · point at <b>Lumi</b> the fox for a tour</li>
      <li>Spend coins in the <b>Market Street</b> shops, visit the neighbours, ride the wheel at <b>Lumen Park</b></li>
      <li>Wrist menu (Y / X) hops you to the Plaza, Home, Shops or Park</li></ul>`);
    requestAnimationFrame(() => how.classList.add('on'));
  }

  // ---- friends can watch (only when served by the Frame install, i.e. from localhost with the relay running)
  if (!['localhost', '127.0.0.1'].includes(location.hostname)) return;
  let info = null;
  try {
    const ac = new AbortController(); setTimeout(() => ac.abort(), 2000);
    info = await (await fetch(RELAY + '/info', { signal: ac.signal })).json();
  } catch { return; }
  if (!info?.ip) return;
  const byName = `http://${info.name || 'lumen.local'}:${info.port || 8091}/?spectate`;
  const byIp = `http://${info.ip}:${info.port || 8091}/?spectate`;
  const watch = card('lo-watch', `<h2>Friends can watch</h2>
    <div>Anyone on your Wi-Fi can see what you see. Scan with a phone, or open on a computer:</div>
    <canvas id="lo-qr" width="150" height="150"></canvas>
    <div><code>${byName}</code></div><div style="opacity:.7;margin-top:4px">or <code>${byIp}</code></div>`);
  requestAnimationFrame(() => watch.classList.add('on'));
  try {
    if (!window.qrcode) await new Promise((res, rej) => { const s = document.createElement('script'); s.src = './vendor/qrcode.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
    const qr = window.qrcode(0, 'M'); qr.addData(byIp); qr.make();   // IP form: phones can't always resolve .local names
    const n = qr.getModuleCount(), cv = document.getElementById('lo-qr'), g = cv.getContext('2d'), q = 2, sc = cv.width / (n + q * 2);
    g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.fillStyle = '#111';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) g.fillRect((c + q) * sc, (r + q) * sc, Math.ceil(sc), Math.ceil(sc));
  } catch (e) { document.getElementById('lo-qr')?.remove(); }
}
