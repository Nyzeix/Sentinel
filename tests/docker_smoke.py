"""Run inside a fresh, disposable Sentinel container, never in the installed app."""
from pathlib import Path
import json
import platform
import socket
import sqlite3
import subprocess
import sys
import time
from http.client import HTTPConnection

if Path("/data/sentinel.sqlite3").exists():
    sys.exit("This smoke test requires an empty /data.")

if sys.argv[1:] == ["--offline"]:
    # Native GitHub runners use --network none. Both probes stay on loopback.
    Path("/data").mkdir(exist_ok=True)
    with Path("/data/options.json").open("x") as options:
        json.dump({"target_a": "127.0.0.1", "target_b": "127.0.0.2", "dns_server": "off",
                   "language": "en"}, options)


def query(path, method="GET", headers=None, status=200):
    client = HTTPConnection("127.0.0.1", 8099, timeout=5)
    client.request(method, path, headers=headers or {})
    response = client.getresponse()
    assert response.status == status, (path, response.status)
    result = response.read()
    client.close()
    return result


def launch(simulated):
    args = ["python", "server.py"] if not simulated else [
        "python", "-c", "import server; server.Handler.trusted_proxy='127.0.0.1'; server.main()"]
    proc = subprocess.Popen(args)
    deadline = time.monotonic() + 50
    while time.monotonic() < deadline:
        if proc.poll() is not None:
            raise RuntimeError(f"Sentinel exited during startup ({proc.returncode})")
        try:
            with socket.create_connection(("127.0.0.1", 8099), timeout=1):
                pass
        except OSError:
            time.sleep(0.2)
            continue
        # Wait for full rounds of samples only once the HTTP listener is ready.
        time.sleep(2.2)
        return proc
    proc.kill()
    proc.wait()
    raise TimeoutError("Sentinel did not start listening within 50 s")


def terminate(proc):
    proc.terminate()
    assert proc.wait(timeout=5) == 0


print(platform.machine())
proc = launch(False)
query("/", status=403)
query("/api/translations", status=403)
query("/api/mark", "POST", {"X-Sentinel":"mark"}, status=403)
terminate(proc)
with sqlite3.connect("/data/sentinel.sqlite3") as db:
    count = db.execute("SELECT COUNT(*) FROM samples WHERE rtt >= 0").fetchone()[0]
    assert count > 0, "No ICMP reply received"
    print("Successful samples", count)

proc = launch(True)
for path in ["/", "/style.css", "/app.js"]:
    assert len(query(path)) > 500
for font in ("space-grotesk", "jetbrains-mono"):
    assert query(f"/fonts/{font}.woff2").startswith(b"wOF2")
query("/api/mark", "POST", status=403)
before = json.loads(query("/api/view/300"))
catalogue = json.loads(query("/api/translations"))
assert catalogue["language"] == before["config"]["language"]
assert catalogue["messages"]["uptime"] == {"fr": "Disponibilité Internet", "en": "Internet uptime"}
if sys.argv[1:] == ["--offline"]:
    assert catalogue["language"] == "en"
print("Live tests", before["state"], before["probes"])
marker = json.loads(query("/api/mark", "POST", {"X-Sentinel":"mark"}))
assert marker["samples"] > 0
assert marker["title"] == catalogue["messages"][marker["code"] + ".title"][catalogue["language"]]
terminate(proc)

proc = launch(True)
after = json.loads(query("/api/view/86400"))
assert after["samples"] > before["samples"]
assert marker in after["events"]
terminate(proc)
print("OK: probes, ingress guard, static files, API and marker after restart")
