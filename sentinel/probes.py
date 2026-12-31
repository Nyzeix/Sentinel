"""One-second network samples. None means unknown, -1 means no reply."""
import ipaddress
import json
import logging
import re
import secrets
import socket
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path

from i18n import LANGUAGES, translate


@dataclass(frozen=True)
class Options:
    gateway: str = "off"
    target_a: str = "1.1.1.1"
    target_b: str = "8.8.8.8"
    dns_server: str = "auto"
    internet_probe: str = "ping"
    latency_alert_ms: int = 100
    language: str = "fr"

    def __post_init__(self):
        if self.language not in LANGUAGES:
            raise ValueError("language: fr | en")
        if self.internet_probe not in ("ping", "tcp") or not 10 <= self.latency_alert_ms <= 700:
            raise ValueError(translate(self.language, "invalidProbe"))
        for key, allowed in (("gateway", ("off",)), ("dns_server", ("off", "auto")),
                             ("target_a", ()), ("target_b", ())):
            value = getattr(self, key)
            if value not in allowed:
                try:
                    ip = ipaddress.IPv4Address(value)
                    if ip.is_multicast or ip.is_unspecified or int(ip) == 0xffffffff:
                        raise ValueError
                except ValueError:
                    raise ValueError(translate(self.language, "invalidAddress", key=key)) from None
        if self.target_a == self.target_b:
            raise ValueError(translate(self.language, "duplicateTargets"))

    @classmethod
    def load(cls, path):
        return cls(**json.loads(path.read_text())) if path.exists() else cls()


def ping(ip):
    try:
        proc = subprocess.run(
            ["ping", "-4", "-n", "-c", "1", "-W", "0.8", ip],
            capture_output=True, timeout=1.2, env={"LC_ALL": "C", "PATH": "/usr/bin:/bin:/sbin:/usr/sbin"},
        )
    except subprocess.TimeoutExpired:
        return None
    except OSError:
        return None
    match = re.search(rb"time[=<]([\d.]+)\s*ms", proc.stdout)
    if proc.returncode == 0 and match:
        return float(match[1])
    if proc.returncode == 1 or b"Network is unreachable" in proc.stderr:
        return -1
    return None


def tcp(ip):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.settimeout(0.8)
        start = time.monotonic()
        try:
            sock.connect((ip, 443))
        except OSError:
            return -1
        return round((time.monotonic() - start) * 1000, 2)


def resolve(ip):
    """Test one A record against the selected resolver without changing system DNS."""
    if ip == "auto":
        try:
            servers = re.findall(r"^nameserver\s+([0-9.]+)\s*$",
                                 Path("/etc/resolv.conf").read_text(), re.M)
        except OSError:
            return None
        if not servers:
            return None
        ip = servers[0]
    ident = secrets.token_bytes(2)
    query = ident + bytes.fromhex("0100 0001 0000 0000 0000") + b"\x07example\x03org\0\0\x01\0\x01"
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        sock.settimeout(0.8)
        start = time.monotonic()
        try:
            sock.connect((ip, 53))
            sock.send(query)
            data = sock.recv(4096)
        except OSError:
            return -1
    if (len(data) < 12 or data[:2] != ident or not data[2] & 128 or
            data[3] & 15 or data[6:8] == b"\0\0"):
        return -1
    return round((time.monotonic() - start) * 1000, 2)


def monitor(options, db, stop):
    test = ping if options.internet_probe == "ping" else tcp
    next_dns = 0
    deadline = time.monotonic()
    last_fault = False
    with ThreadPoolExecutor(max_workers=4) as pool:
        while not stop.is_set():
            start = time.monotonic()
            ts = int(time.time())
            a = pool.submit(test, options.target_a)
            b = pool.submit(test, options.target_b)
            lan = pool.submit(ping, options.gateway) if options.gateway != "off" else None
            dns = None
            if start >= next_dns and options.dns_server != "off":
                dns = pool.submit(resolve, options.dns_server)
                next_dns = start + 15
            values = [f.result() if f else None for f in (a, b, lan, dns)]
            fault = None in values[:2] or (lan is not None and values[2] is None)
            if fault != last_fault:
                logging.warning(translate(options.language, "probeFault" if fault else "probeReady"))
                last_fault = fault
            db.record(ts, *values)
            # Keep a fixed cadence instead of adding scheduler delays to each tick.
            deadline += 1
            if deadline < time.monotonic():
                deadline = time.monotonic()
            stop.wait(max(0, deadline - time.monotonic()))
