"""Sentinel is served only to the Home Assistant ingress proxy."""
import json
import logging
import signal
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from history import History
from i18n import MESSAGES, translate
from probes import Options, monitor

ASSETS = {
    "/": ("index.html", "text/html"),
    "/style.css": ("style.css", "text/css"),
    "/app.js": ("app.js", "text/javascript"),
    "/fonts/space-grotesk.woff2": ("fonts/space-grotesk.woff2", "font/woff2"),
    "/fonts/jetbrains-mono.woff2": ("fonts/jetbrains-mono.woff2", "font/woff2"),
}
WEB = Path(__file__).parent / "web"


class Handler(BaseHTTPRequestHandler):
    trusted_proxy = "172.30.32.2"
    timeout = 8

    def log_message(self, fmt, *args):
        # Never record ingress paths, tokens, cookies or headers.
        pass

    def reply(self, body, mime="application/json", status=200):
        self.send_response(status)
        self.send_header("Content-Type", mime if mime.startswith("font/") else mime + "; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Security-Policy", "default-src 'self'; object-src 'none'; "
                         "base-uri 'none'; frame-ancestors 'self'; form-action 'none'")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.end_headers()
        self.wfile.write(body)

    def json(self, data):
        self.reply(json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode())

    def do_GET(self):
        if self.client_address[0] != self.trusted_proxy:
            return self.reply(b"{}", status=403)
        path = urlsplit(self.path).path
        if path in ASSETS:
            asset, mime = ASSETS[path]
            return self.reply((WEB / asset).read_bytes(), mime)
        if path == "/api/translations":
            return self.json(dict(language=self.server.history.options.language, messages=MESSAGES))
        if path in ("/api/view/300", "/api/view/3600", "/api/view/86400"):
            return self.json(self.server.history.snapshot(int(time.time()), int(path.split("/")[-1])))
        return self.reply(b"{}", status=404)

    def do_POST(self):
        if self.client_address[0] != self.trusted_proxy or self.headers.get("X-Sentinel") != "mark":
            return self.reply(b"{}", status=403)
        if self.path != "/api/mark":
            return self.reply(b"{}", status=404)
        return self.json(self.server.history.mark(int(time.time())))


def main():
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    data = Path("/data")
    data.mkdir(exist_ok=True)
    options = Options.load(data / "options.json")
    db = History(data / "sentinel.sqlite3", options)
    stop = threading.Event()
    for sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(sig, lambda *_: stop.set())
    with ThreadingHTTPServer(("0.0.0.0", 8099), Handler) as server:
        server.history = db
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        logging.info(translate(options.language, "serverReady"), options.internet_probe)
        try:
            monitor(options, db, stop)
        finally:
            server.shutdown()
            db.close()


if __name__ == "__main__":
    main()
