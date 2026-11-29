// Spectator relay (runs on the Mac). The headset page POSTs poses to /pose; spectator pages read /stream (SSE).
// Usage: node tools/mirror-relay.mjs   (port 8091). Reach it from the Frame with: ssh -f -N -R 8091:127.0.0.1:8091 steamos@frame.local
import http from 'node:http';
const PORT = Number(process.env.PORT || 8091);
const clients = new Set();
let count = 0;
http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
  if (req.method === 'OPTIONS') { res.setHeader('Access-Control-Allow-Headers', '*'); res.writeHead(204).end(); return; }
  if (req.method === 'POST' && req.url === '/pose') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      for (const c of clients) c.write(`data: ${body}\n\n`);
      if (++count % 300 === 1) console.log(new Date().toLocaleTimeString(), 'poses received:', count, 'spectators:', clients.size);
      res.writeHead(204).end();
    });
    return;
  }
  if (req.url === '/stream') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write(': hi\n\n');
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/plain' }).end(`lumen mirror relay: ${count} poses, ${clients.size} spectators\n`);
}).listen(PORT, '127.0.0.1', () => console.log('mirror relay on http://127.0.0.1:' + PORT));
