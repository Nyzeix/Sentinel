import json
import re
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch, Mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "sentinel"))
from history import DAY, History, best
from i18n import LANGUAGES, LEGACY_TITLES, MESSAGES, read_report
from probes import Options, ping
from server import Handler


class HistoryTests(unittest.TestCase):
    def setUp(self):
        self.db = History(":memory:", Options(gateway="192.0.2.1"))
        self.addCleanup(self.db.close)

    def test_empty(self):
        view = self.db.snapshot(1000, 300)
        self.assertEqual(view["state"], "unknown")
        for key in ("mean", "availability", "micro", "longest"):
            self.assertIsNone(view[key])
        self.assertEqual(view["series"], [])

    def test_no_fake_outages_for_one_target_or_probe_errors(self):
        self.db.record(1000, 12, -1, 1)
        self.db.record(1001, -1, None, 2)
        self.db.record(1008, 24, 8, 1)
        view = self.db.snapshot(1008, DAY)
        self.assertEqual((view["samples"], view["micro"], view["mean"]), (2, 0, 10))
        self.assertEqual(view["availability"], 100)
        self.assertIn("une seule", view["origin"]["title"])

    def test_local_outage_gap_and_recovery(self):
        self.db.record(100, 8, 15, 2)
        for t in (101, 102, 110):
            self.db.record(t, -1, -1, -1)
        self.db.record(111, 12, 14, 2)
        d = self.db.snapshot(111, 300)
        self.assertEqual((d["availability"], d["micro"], d["mean"], d["longest"]),
                         (40, 2, 10, 2))
        self.assertIn("local", d["origin"]["title"])
        self.assertEqual(sum(row[3] for row in d["series"]), 3)

    def test_outage_and_marker_do_not_interfere(self):
        self.db.record(200, 8, 15, 2)
        self.db.record(201, -1, -1, 2)
        self.db.mark(202)
        view = self.db.snapshot(202, 3600)
        self.assertEqual(view["state"], "down")
        self.assertTrue(view["ongoing"])
        self.assertEqual(view["micro"], 0)
        self.assertIn("Au-delà",view["origin"]["title"])
        self.assertEqual(view["events"][0]["kind"], "marker")

    def test_long_incidents(self):
        for t in range(1, 62):
            self.db.record(t, -1, -1, None)
        for t in range(64, 124):
            self.db.record(t, -1, -1, None)
        self.db.record(124, 9, 12, None)
        view = self.db.snapshot(124, DAY)
        self.assertEqual((view["micro"], view["longest"],view["incidents"]), (1, 61, 2))
        self.assertIn("indéterminée", view["origin"]["title"])

    def test_window_edges(self):
        self.db.record(9, -1, -1, -1)
        self.db.record(10, -1, -1, -1)
        self.db.record(11, 12, 13, 1)
        view = self.db.snapshot(DAY + 10, DAY)
        self.assertEqual(view["state"], "unknown")
        self.assertEqual((view["availability"], view["micro"]), (100, 0))

    def test_mark_only_previous_minute(self):
        self.db.record(939, -1, -1, -1)
        for t in range(940, 1000):
            self.db.record(t, 6, 9, 1)
        self.db.record(982, 121, 122, 1)
        self.db.record(1000, -1, -1, -1)
        marker = self.db.mark(1000)
        self.assertEqual((marker["samples"], marker["peak"], marker["lost"]), (60, 121, 0))
        self.assertIn("Pic", marker["title"])
        self.assertEqual(marker, self.db.mark(1001))
        self.assertEqual(len([e for e in self.db.snapshot(1001, 300)["events"]
                              if e["kind"] == "marker"]), 1)

    def test_no_box_reply_ever_is_not_evidence_against_box(self):
        self.db.record(140, 11, 13, -1)
        self.db.record(141, -1, -1, -1)
        self.assertIn("indéterminée", self.db.mark(142)["title"])

    def test_dns_does_not_reduce_internet_availability(self):
        self.db.record(140, 4, 5, 1, -1)
        d = self.db.snapshot(140, 300)
        self.assertEqual(d["availability"], 100)
        self.assertEqual(d["state"], "warn")
        self.assertIn("DNS", d["origin"]["title"])

    def test_retention_and_reopen(self):
        with tempfile.TemporaryDirectory() as tmp:
            file = Path(tmp) / "data.sqlite3"
            db = History(file, Options())
            db.record(100, 7, 9)
            frozen = db.mark(101)
            db.close()
            db = History(file, Options())
            self.addCleanup(db.close)
            self.assertEqual(db.snapshot(101, 300)["mean"], 7)
            db.record(101 + DAY, 10, 11)
            self.assertEqual(db.snapshot(101+DAY, 300)["events"][0], frozen)
            db.record(101 + 30*DAY, 10, 11)
            self.assertEqual(db.snapshot(101+30*DAY, 300)["events"], [])
            self.assertEqual(db.db.execute("SELECT COUNT(*) FROM samples").fetchone()[0], 1)


class LanguageTests(unittest.TestCase):
    def test_catalogue(self):
        for key, entry in MESSAGES.items():
            with self.subTest(key=key):
                self.assertEqual(set(entry), set(LANGUAGES))
                self.assertTrue(all(text.strip() for text in entry.values()))
                self.assertEqual(sorted(re.findall(r"{\w+}|%s", entry["fr"])),
                                 sorted(re.findall(r"{\w+}|%s", entry["en"])))
        web = Path(__file__).resolve().parents[1] / "sentinel" / "web"
        keys = re.findall(r'data-(?:i18n|label)="(\w+)"', (web / "index.html").read_text())
        keys += re.findall(r"tr\('(\w+)'", (web / "app.js").read_text())
        self.assertFalse(set(keys) - MESSAGES.keys())

    def test_initial_language(self):
        self.assertEqual(Options().language, "fr")
        for invalid in ("", "de", "auto", None):
            with self.assertRaises(ValueError):
                Options(language=invalid)
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "options.json"
            path.write_text('{"language":"en"}')
            self.assertEqual(Options.load(path).language, "en")
            path.write_text('{"internet_probe":"tcp"}')
            self.assertEqual(Options.load(path).language, "fr")
        with self.assertRaisesRegex(ValueError, "gateway must be"):
            Options(gateway="bad", language="en")

    def test_language_change_after_restart(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "history.sqlite3"
            db = History(path, Options(language="en"))
            db.record(100, -1, -1, 5)
            marker = db.mark(101)
            self.assertEqual(marker["title"], "Beyond the router")
            db.record(190, 3, 5, 1)
            view = db.snapshot(190, 300)
            self.assertEqual(view["config"]["language"], "en")
            self.assertEqual(view["origin"]["code"], "upstream")
            db.close()
            db = History(path, Options(language="fr"))
            self.addCleanup(db.close)
            view = db.snapshot(190, 300)
            self.assertEqual(view["origin"]["title"], "Au-delà de la box")
            self.assertEqual(view["events"][0], dict(marker, title=view["origin"]["title"],
                                                     detail=view["origin"]["detail"]))
            self.assertEqual(json.loads(db.db.execute("SELECT report FROM markers").fetchone()[0]), marker)

    def test_old_reports_translate_without_rewriting_history(self):
        db = History(":memory:", Options(language="en"))
        self.addCleanup(db.close)
        for i, (title, code) in enumerate(LEGACY_TITLES.items()):
            raw = json.dumps(dict(kind="marker", t=i, title=title, detail="Original", samples=50, lost=3, peak=9))
            db.db.execute("INSERT INTO markers VALUES(?, ?)", (i, raw))
            report = db.mark(i + 1)  # A repeated click returns the old report.
            self.assertEqual(report["code"], code)
            self.assertEqual(report["title"], MESSAGES[code + ".title"]["en"])
            self.assertEqual(report["detail"], MESSAGES[code + ".detail"]["en"])
            self.assertEqual(db.db.execute("SELECT report FROM markers WHERE t=?", (i,)).fetchone()[0], raw)
        events = db.snapshot(200, 300)["events"]
        self.assertEqual({e["code"] for e in events}, set(LEGACY_TITLES.values()))
        self.assertTrue(all((e["samples"], e["lost"], e["peak"]) == (50, 3, 9) for e in events))
        unknown = {"title": "Original", "detail": "Old description"}
        self.assertEqual(read_report(json.dumps(unknown), "en"), unknown)

class ProbeTests(unittest.TestCase):
    def test_best(self):
        self.assertEqual(best(0.1, None), 0.1)
        self.assertIsNone(best(None, -1))
        self.assertEqual(best(-1, -1), -1)

    @patch("probes.subprocess.run")
    def test_ping(self, run):
        run.return_value = Mock(returncode=0, stdout=b"64 bytes from localhost: time=0.4 ms")
        self.assertEqual(ping("127.0.0.1"), 0.4)
        run.return_value = Mock(returncode=1, stdout=b"")
        self.assertEqual(ping("127.0.0.1"), -1)
        run.return_value = Mock(returncode=2, stdout=b"", stderr=b"socket: Permission denied")
        self.assertIsNone(ping("127.0.0.1"))

    def test_options(self):
        for config in (dict(gateway="not-an-ip"), dict(dns_server="8.8.8.8:53"),
                       dict(target_b="1.1.1.1"), dict(internet_probe="unknown"),
                       dict(target_a="255.255.255.255"),dict(latency_alert_ms=-1)):
            with self.assertRaises(ValueError):
                Options(**config)
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "options.json"
            path.write_text(json.dumps({"gateway":"192.0.2.1","internet_probe":"tcp"}))
            self.assertEqual(Options.load(path).gateway, "192.0.2.1")

    def test_only_ingress_can_access_api(self):
        request = Mock(trusted_proxy=Handler.trusted_proxy, client_address=("127.0.0.1", 1),
                       path="/api/mark", headers={"X-Sentinel":"mark"})
        Handler.do_POST(request)
        request.reply.assert_called_with(b"{}",status=403)
        request.path = "/"
        Handler.do_GET(request)
        request.reply.assert_called_with(b"{}",status=403)
        request.client_address = (Handler.trusted_proxy, 1)
        request.headers = {}
        request.path = "/api/mark"
        Handler.do_POST(request)
        request.reply.assert_called_with(b"{}",status=403)
        request.server.history.mark.assert_not_called()


if __name__ == "__main__":
    unittest.main()
