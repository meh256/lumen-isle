// Usage: node tools/shot.mjs out.png "cam=0,1.6,6,0,-5&debug" [waitMs]
// Launches headless Chrome (SwiftShader WebGL) on a private port, loads http://localhost:8090/?<query>,
// waits, prints console errors/logs, writes a 1280x720 PNG.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [out = 'shot.png', query = '', waitMs = '6000'] = process.argv.slice(2);
const port = 9300 + Math.floor(Math.random() * 600);
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const profile = mkdtempSync(join(tmpdir(), 'lumen-shot-'));
const proc = spawn(chrome, [
  '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
  '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
  '--window-size=1280,720', '--no-first-run', '--no-default-browser-check', 'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ver;
for (let i = 0; i < 50; i++) {
  try { ver = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); if (ver.length) break; } catch {}
  await sleep(200);
}
const page = ver.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map();
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const logs = [];
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d.result ?? d); pending.delete(d.id); }
  if (d.method === 'Runtime.consoleAPICalled') logs.push(`[${d.params.type}] ` + d.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
  if (d.method === 'Runtime.exceptionThrown') logs.push('[exception] ' + (d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text));
  if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') logs.push('[log-error] ' + d.params.entry.text + ' ' + (d.params.entry.url ?? ''));
};
await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: `http://localhost:${process.env.LUMEN_PORT || 8090}/?${query}` });
await sleep(Number(waitMs));
if (process.env.LUMEN_EVAL) {   // optional: run an expression first (promises awaited), print the result, then wait LUMEN_EVAL_WAIT ms
  const r = await send('Runtime.evaluate', { returnByValue: true, awaitPromise: true, expression: process.env.LUMEN_EVAL });
  console.log('eval:', r.exceptionDetails ? 'ERROR ' + (r.exceptionDetails.exception?.description ?? r.exceptionDetails.text) : JSON.stringify(r.result?.value));
  await sleep(Number(process.env.LUMEN_EVAL_WAIT || 500));
}
const info = await send('Runtime.evaluate', { returnByValue: true, expression: `(() => { const r = window.__lumen?.renderer; return r ? { calls: r.info.render.calls, tris: r.info.render.triangles, geos: r.info.memory.geometries, tex: r.info.memory.textures } : 'no renderer'; })()` });
const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(out, Buffer.from(shot.data, 'base64'));
console.log('render info:', JSON.stringify(info.result?.value));
console.log(logs.filter((l) => !l.includes('GPU stall')).join('\n') || '(no console output)');
console.log('wrote', out);
ws.close(); proc.kill('SIGKILL');
process.exit(0);
