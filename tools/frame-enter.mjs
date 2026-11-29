// Open Lumen Isle in Chromium XR on the Frame and enter VR, over the DevTools port (tunnelled to 127.0.0.1:9222).
// Usage: node tools/frame-enter.mjs [url]
const URL_ = process.argv[2] || 'http://localhost:8090/';
const CDP = 'http://127.0.0.1:9222';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let tabs = [];
for (let i = 0; i < 30; i++) {
  try { tabs = await (await fetch(CDP + '/json')).json(); break; } catch { await sleep(1000); }
}
let tab = tabs.find((t) => t.type === 'page' && t.url.startsWith('http://localhost:8090'));
if (!tab) tab = await (await fetch(CDP + '/json/new?' + encodeURIComponent(URL_), { method: 'PUT' })).json();
await fetch(CDP + '/json/activate/' + tab.id).catch(() => {});

const ws = new WebSocket(`ws://127.0.0.1:9222/devtools/page/${tab.id}`);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let n = 0; const pending = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (pending.has(d.id)) { pending.get(d.id)(d.result); pending.delete(d.id); } };
const send = (method, params = {}) => new Promise((r) => { const i = ++n; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expression, userGesture = false) =>
  (await send('Runtime.evaluate', { userGesture, returnByValue: true, awaitPromise: true, expression }))?.result?.value;

await ev(`(async()=>{try{await window.__lumen?.renderer.xr.getSession()?.end()}catch{}})()`);
await sleep(1000);
await send('Page.navigate', { url: URL_ });
// wait for the world to finish loading
for (let i = 0; i < 40; i++) { await sleep(500); if (await ev(`typeof window.__lumenEnterVR === 'function'`)) break; }
await sleep(3000);
const r = await ev(`Promise.race([window.__lumenEnterVR().then(()=>'ok'),new Promise(r=>setTimeout(()=>r('pending'),10000))]).catch(e=>'ERR '+e.message)`, true);
console.log('enter VR:', r);
ws.close();
process.exit(r === 'ok' ? 0 : 1);
