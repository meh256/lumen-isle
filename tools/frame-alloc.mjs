// Allocation + CPU attribution for the Lumen Isle tab on the Frame (CDP sampling profilers).
// Usage: node tools/frame-alloc.mjs [seconds=6]   -> top allocating functions (KB/s) and top CPU self-time functions.
const secs = Number(process.argv[2] || 6);
const CDP = process.env.CDP || 'http://127.0.0.1:9222';
const list = await (await fetch(`${CDP}/json/list`)).json();
const page = list.find((t) => t.type === 'page' && t.url.startsWith('http://localhost:8090'));
if (!page) { console.error('no Lumen Isle tab'); process.exit(2); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d.result ?? d); pending.delete(d.id); } };
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const short = (u) => (u || '').replace('http://localhost:8090/', '');

await send('HeapProfiler.enable');
await send('HeapProfiler.startSampling', { samplingInterval: 4096, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
await send('Profiler.enable'); await send('Profiler.setSamplingInterval', { interval: 500 }); await send('Profiler.start');
await sleep(secs * 1000);
const cpu = (await send('Profiler.stop')).profile;
const heap = (await send('HeapProfiler.stopSampling')).profile;

const rows = new Map();
(function walk(n) {
  const cf = n.callFrame; const key = `${cf.functionName || '(anon)'} ${short(cf.url)}:${cf.lineNumber + 1}`;
  if (n.selfSize) rows.set(key, (rows.get(key) || 0) + n.selfSize);
  for (const c of n.children || []) walk(c);
})(heap.head);
const total = [...rows.values()].reduce((a, b) => a + b, 0);
console.log(`== allocations over ${secs}s: ${(total / 1024 / secs).toFixed(0)} KB/s total ==`);
for (const [k, v] of [...rows.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14)) console.log(`  ${(v / 1024 / secs).toFixed(0).padStart(6)} KB/s  ${k}`);

const self = new Map(); const dt = cpu.timeDeltas; const byId = new Map(cpu.nodes.map((n) => [n.id, n]));
let tot = 0;
cpu.samples.forEach((sid, i) => { const n = byId.get(sid); const cf = n.callFrame; const key = `${cf.functionName || '(anon)'} ${short(cf.url)}:${cf.lineNumber + 1}`; self.set(key, (self.get(key) || 0) + dt[i]); tot += dt[i]; });
console.log(`== CPU self time (main thread, ${secs}s) ==`);
for (const [k, v] of [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 16)) console.log(`  ${(v / tot * 100).toFixed(1).padStart(5)}%  ${(v / 1000 / secs / 60 * 1).toFixed(3)} ms/frame@60  ${k}`);
ws.close(); process.exit(0);
