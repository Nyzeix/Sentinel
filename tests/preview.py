"""Loopback-only UI preview using synthetic data, never included in the app image."""
import argparse
import math
import random
import sys
import time
from pathlib import Path
from http.server import ThreadingHTTPServer

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'sentinel'))
from server import Handler, History, Options


class PreviewHandler(Handler):
    trusted_proxy = "127.0.0.1"

    def parse_request(self):
        if not super().parse_request():
            return False
        self.path = self.path.removeprefix('/nested/ingress')
        return True


class PreviewServer(ThreadingHTTPServer):
    """Keep the simulated probes current during long previews."""

    def service_actions(self):
        now = int(time.time())
        while self.next_sample < now:
            t = self.next_sample
            self.history.record(t, 12 + 2 * math.sin(t / 11), 14.9, 1.2, 4.1 if t % 15 == 0 else None)
            self.next_sample += 1


def example(language="fr"):
    rng = random.Random(72)
    db = History(":memory:", Options(gateway="192.0.2.1", language=language))
    start = int(time.time()) - 86400
    for i in range(86400):
        a = 12 + math.sin(i/11) * 1.3 + math.cos(i/36) * 2 + rng.gauss(0, 0.9)
        peak = sum(max(0, 1 - abs(i-j)/5) for j in (86158,86237,86257,86308,86392))
        a += peak * 16
        b = a + rng.uniform(1, 3)
        lan = rng.uniform(0.5, 1.3)
        if i in (7807,7808,31001,56205,56206,56207,56208,56209,86240,86241,86242):
            a = b = -1
        db.record(start + i, a, b, lan, 4.1 if i%15 == 0 else None)
        if i == 86261:
            db.mark(start + i)
    return db, start + 86400


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument("--language", choices=["fr", "en"], default="fr")
    args = parser.parse_args()
    with PreviewServer(('127.0.0.1', 0), PreviewHandler) as server:
        server.history, server.next_sample = example(args.language)
        server.service_actions()
        print(f'http://127.0.0.1:{server.server_port}/nested/ingress/', flush=True)
        server.serve_forever()
