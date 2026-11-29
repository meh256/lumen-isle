// Evaluate a JS expression in the Lumen Isle tab on the Frame (CDP tunnel on 127.0.0.1:9222).
// Usage: node tools/frame-eval.mjs '<expression>'      (promises are awaited; result printed as JSON)
const CDP = process.env.CDP || 'http://127.0.0.1:9222';
const list = await (await fetch(`${CDP}/json/list`)).json();
const page = list.find((t) => t.type === 'page' && t.url.startsWith('http://localhost:8090'));
if (!page) { console.error('no Lumen Isle tab open on the Frame (run tools/frame-test.mjs first)'); process.exit(2); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === 1) {
  const r = d.result; console.log(r.exceptionDetails ? 'ERROR: ' + (r.exceptionDetails.exception?.description ?? r.exceptionDetails.text) : JSON.stringify(r.result?.value, null, 1));
  ws.close(); process.exit(0); } };
ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: process.argv[2], awaitPromise: true, returnByValue: true } }));
