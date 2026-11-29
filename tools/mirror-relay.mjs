// Spectator relay (runs on the Mac). The headset page POSTs poses to /pose; spectator pages read /stream (SSE).
// It also serves the game files, so anyone on the local network can watch at http://<mac-ip>:8091/?spectate
// Usage: node tools/mirror-relay.mjs   (port 8091, all interfaces; HOST=127.0.0.1 to keep it local)
// The Frame reaches it with: ssh -f -N -R 8091:127.0.0.1:8091 steamos@frame.local
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.PORT || 8091);
const HOST = process.env.HOST || '0.0.0.0';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json',
  '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.md': 'text/plain' };
const clients = new Set();
let count = 0;

http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
  if (req.method === 'OPTIONS') { res.setHeader('Access-Control-Allow-Headers', '*'); res.writeHead(204).end(); return; }
  const url = new URL(req.url, 'http://x');
  if (req.method === 'POST' && url.pathname === '/pose') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      for (const c of clients) c.write(`data: ${body}\n\n`);
      if (++count % 300 === 1) console.log(new Date().toLocaleTimeString(), 'poses received:', count, 'spectators:', clients.size);
      res.writeHead(204).end();
    });
    return;
  }
  if (url.pathname === '/stream') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write(': hi\n\n');
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  if (url.pathname === '/status') {
    res.writeHead(200, { 'Content-Type': 'text/plain' }).end(`lumen mirror relay: ${count} poses, ${clients.size} spectators\n`);
    return;
  }
  // static game files (read-only, no directory listing, nothing outside the project, no dotfiles)
  const rel = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
  const file = path.resolve(ROOT, '.' + rel);
  if (!file.startsWith(ROOT + path.sep) || rel.split('/').some((p) => p.startsWith('.'))) { res.writeHead(403).end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404).end('not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' }).end(data);
  });
}).listen(PORT, HOST, () => {
  console.log(`mirror relay on ${HOST}:${PORT}`);
  for (const ifs of Object.values(os.networkInterfaces())) for (const a of ifs || [])
    if (a.family === 'IPv4' && !a.internal) console.log(`  watch from your network: http://${a.address}:${PORT}/?spectate`);
});
