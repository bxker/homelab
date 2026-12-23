"""Hands Pino's data to its new home (../../vesta, files/fetch.py).

GET /copy is a tar of data/ and backups/, ending with a list of every file's SHA-256, so the other
side can tell a complete copy from a cut-off one. Both volumes are mounted read-only.
"""
import hashlib
import http.server
import io
import json
import os
import sys
import tarfile

ROOT = sys.argv[1] if len(sys.argv) > 1 else "/old"
PORT = int(os.environ.get("PORT", "8080"))


def failed(error):
    raise error


def files():
    for top in ("data", "backups"):
        for folder, dirs, names in os.walk(os.path.join(ROOT, top), onerror=failed):
            dirs[:] = sorted(d for d in dirs if d != "lost+found")
            for name in sorted(names):
                if not name.endswith(".tmp"):
                    path = os.path.join(folder, name)
                    yield path, os.path.relpath(path, ROOT)


class Hashing:
    def __init__(self, f):
        self.f, self.sum = f, hashlib.sha256()

    def read(self, n=-1):
        b = self.f.read(n)
        self.sum.update(b)
        return b


class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/healthz":
            self.send_response(200)
            self.end_headers()
            return
        if self.path != "/copy":
            self.send_error(404)
            return
        self.send_response(200)
        self.end_headers()
        sums = {}
        with tarfile.open(fileobj=self.wfile, mode="w|") as tar:
            for path, name in files():
                with open(path, "rb") as f:
                    info = tar.gettarinfo(arcname=name, fileobj=f)
                    h = Hashing(f)
                    tar.addfile(info, h)
                sums[name] = h.sum.hexdigest()
            raw = json.dumps(sums).encode()
            info = tarfile.TarInfo("SHA256")
            info.size = len(raw)
            tar.addfile(info, io.BytesIO(raw))
        print(f"sent {len(sums)} files", flush=True)

    def log_message(self, *args):
        pass  # the probes would fill the log


print(f"ready: {sum(1 for _ in files())} files to copy", flush=True)
http.server.ThreadingHTTPServer(("", PORT), Handler).serve_forever()
