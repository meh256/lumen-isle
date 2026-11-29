#!/usr/bin/env python3
"""Lumen Isle static server: like `python3 -m http.server` but with caching disabled, so a redeploy
is always picked up by a plain reload in Chromium XR. Usage: serve.py <dir> [port] [bind]"""
import sys, os, functools
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

class H(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.mjs': 'text/javascript'}
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store, must-revalidate')
        super().end_headers()
    def do_GET(self):
        if self.path.startswith('/favicon.ico'):
            self.send_response(204); self.end_headers(); return
        super().do_GET()
    def log_message(self, *a):
        pass

if __name__ == '__main__':
    root = os.path.expanduser(sys.argv[1]) if len(sys.argv) > 1 else '.'
    port = int(sys.argv[2]) if len(sys.argv) > 2 else 8090
    bind = sys.argv[3] if len(sys.argv) > 3 else '127.0.0.1'
    class Server(ThreadingHTTPServer):
        request_queue_size = 256   # the game loads ~60 modules at once; the default backlog of 5 drops some (black world)
        daemon_threads = True
    Server((bind, port), functools.partial(H, directory=root)).serve_forever()
