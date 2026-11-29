#!/usr/bin/env python3
"""Spectator relay that runs ON the Steam Frame (stdlib only).

The headset page POSTs its pose to http://localhost:8091/pose; anyone on the local network opens
http://lumen.local:8091/?spectate (or http://frame.local:8091/?spectate), which is served from here and
streams the poses over Server-Sent Events from /stream.

Usage: python3 tools/mirror_relay.py [root] [port] [bind]
"""
import http.server, json, mimetypes, os, queue, socket, sys, threading, time

ROOT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), '..'))
PORT = int(sys.argv[2]) if len(sys.argv) > 2 else 8091
BIND = sys.argv[3] if len(sys.argv) > 3 else '0.0.0.0'
mimetypes.add_type('text/javascript', '.js')
mimetypes.add_type('text/javascript', '.mjs')

clients, lock = set(), threading.Lock()
count = 0


def lan_ip():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); s.connect(('1.1.1.1', 80)); ip = s.getsockname()[0]; s.close(); return ip
    except OSError:
        return None


class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def log_message(self, *a):
        pass

    def cors(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Private-Network', 'true')

    def do_OPTIONS(self):
        self.send_response(204); self.cors()
        self.send_header('Access-Control-Allow-Headers', '*'); self.send_header('Content-Length', '0'); self.end_headers()

    def do_POST(self):
        global count
        body = self.rfile.read(int(self.headers.get('Content-Length') or 0))
        if self.path == '/pose':
            msg = b'data: ' + body.replace(b'\n', b'') + b'\n\n'
            with lock:
                count += 1
                for q in list(clients):
                    try: q.put_nowait(msg)
                    except queue.Full: pass
        self.send_response(204); self.cors(); self.send_header('Content-Length', '0'); self.end_headers()

    def do_GET(self):
        path = self.path.split('?', 1)[0]
        if path == '/stream':
            return self.stream()
        if path == '/info':
            data = json.dumps({'ip': lan_ip(), 'name': 'lumen.local', 'port': PORT, 'spectators': len(clients)}).encode()
            return self.reply(200, 'application/json', data)
        if path == '/status':
            data = f'lumen mirror relay: {count} poses, {len(clients)} spectators\n'.encode()
            return self.reply(200, 'text/plain', data)
        rel = '/index.html' if path == '/' else path
        parts = [p for p in rel.split('/') if p]
        if any(p.startswith('.') or p == '..' for p in parts):
            return self.reply(403, 'text/plain', b'forbidden')
        file = os.path.join(ROOT, *parts)
        if not os.path.isfile(file):
            return self.reply(404, 'text/plain', b'not found')
        with open(file, 'rb') as f:
            data = f.read()
        self.reply(200, mimetypes.guess_type(file)[0] or 'application/octet-stream', data)

    def reply(self, code, ctype, data):
        self.send_response(code); self.cors()
        self.send_header('Content-Type', ctype); self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-cache'); self.end_headers()
        self.wfile.write(data)

    def stream(self):
        self.send_response(200); self.cors()
        self.send_header('Content-Type', 'text/event-stream'); self.send_header('Cache-Control', 'no-cache')
        self.end_headers()
        q = queue.Queue(maxsize=8)
        with lock: clients.add(q)
        try:
            self.wfile.write(b': hi\n\n'); self.wfile.flush()
            while True:
                try:
                    msg = q.get(timeout=10)
                except queue.Empty:
                    msg = b': ping\n\n'
                # drop stale poses if the viewer is slow; only the newest matters
                while not q.empty():
                    try: msg = q.get_nowait()
                    except queue.Empty: break
                self.wfile.write(msg); self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, OSError):
            pass
        finally:
            with lock: clients.discard(q)


class Server(http.server.ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True
    request_queue_size = 256   # spectators load ~60 modules at once; the default backlog of 5 drops some


if __name__ == '__main__':
    print(f'mirror relay on {BIND}:{PORT} serving {ROOT}', flush=True)
    Server((BIND, PORT), Handler).serve_forever()
