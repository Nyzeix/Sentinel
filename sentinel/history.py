"""SQLite history, protected by a single lock. Timestamps are UTC seconds."""
import json
import sqlite3
import threading

DAY = 86400
STABLE = "Aucune anomalie mesurée"


def best(a, b):
    replies = [x for x in (a, b) if x is not None and x >= 0]
    if replies:
        return min(replies)
    return -1 if a == b == -1 else None


def explain(rows, threshold, lan_seen):
    """Only make claims supported by simultaneous observations."""
    valid = [r for r in rows if r["rtt"] is not None]
    lost = [r for r in valid if r["rtt"] < 0]
    peak = max((r["rtt"] for r in valid if r["rtt"] >= 0), default=None)
    if not valid:
        title, detail = "Mesure indisponible", "Aucun test Internet exploitable sur cette période."
    elif lost:
        if lan_seen and any(r["lan"] == -1 for r in lost):
            title = "Réseau local ou box"
            detail = "La box et les deux cibles Internet ont manqué au moins une réponse simultanément."
        elif all(r["lan"] is not None and r["lan"] >= 0 for r in lost):
            title = "Au-delà de la box"
            detail = "La box répondait pendant les pertes vers les deux cibles. Le trajet Internet est à vérifier."
        else:
            title = "Origine indéterminée"
            detail = "Les deux cibles ont manqué une réponse. Il manque un témoin local fiable pour isoler la panne."
    elif peak is not None and peak >= threshold:
        local = any(r["rtt"] >= threshold and r["lan"] is not None
                    and r["lan"] >= threshold for r in valid)
        title = "Latence locale élevée" if local else "Pic de latence Internet"
        detail = ("Le ping de la box a également augmenté." if local else
                  "Le seuil a été atteint sans perte simultanée des deux cibles.")
    elif any(r["dns"] == -1 for r in rows):
        title, detail = "DNS à vérifier", "Le test DNS a échoué alors que les cibles Internet répondaient."
    elif any(r["a"] == -1 or r["b"] == -1 for r in valid):
        title, detail = "Perte sur une seule cible", "L’autre cible a répondu. Aucune coupure générale confirmée."
    elif any(r["lan"] == -1 for r in valid):
        title, detail = "Ping de la box à vérifier", "Internet répond. Vérifie l’adresse de la box et sa réponse au ping."
    elif len(valid) < len(rows):
        title, detail = "Données incomplètes", "Une partie des tests n’a pas pu être exécutée."
    else:
        title, detail = STABLE, "Le trajet depuis le Pi semble stable. Un gel limité au PC reste possible."
    return dict(title=title, detail=detail, samples=len(valid), lost=len(lost), peak=peak)


class History:
    def __init__(self, path, options):
        self.lock = threading.Lock()
        self.options = options
        self.db = sqlite3.connect(path, check_same_thread=False)
        self.db.row_factory = sqlite3.Row
        self.db.executescript("""
            PRAGMA journal_mode=WAL;
            PRAGMA synchronous=NORMAL;
            CREATE TABLE IF NOT EXISTS samples (
                t INTEGER PRIMARY KEY, a REAL, b REAL, lan REAL, dns REAL, rtt REAL
            );
            CREATE TABLE IF NOT EXISTS markers (t INTEGER PRIMARY KEY, report TEXT NOT NULL);
        """)
        self.last_flush = self.last_clean = None
        self.cache = {}

    def close(self):
        with self.lock:
            self.db.commit()
            self.db.close()

    def record(self, t, a, b, lan=None, dns=None):
        with self.lock:
            self.db.execute("INSERT OR REPLACE INTO samples VALUES(?,?,?,?,?,?)",
                            (t, a, b, lan, dns, best(a, b)))
            if self.last_clean is None or t - self.last_clean >= 600:
                self.db.execute("DELETE FROM samples WHERE t <= ?", (t - DAY,))
                self.db.execute("DELETE FROM markers WHERE t <= ?", (t - 30 * DAY,))
                self.last_clean = t
            if self.last_flush is None or t - self.last_flush >= 15:
                self.db.commit()
                self.last_flush = t

    def _explain(self, start, end, lan_seen=None):
        rows = self.db.execute("SELECT * FROM samples WHERE t BETWEEN ? AND ?", (start, end)).fetchall()
        if lan_seen is None:
            lan_seen = self.db.execute("SELECT 1 FROM samples WHERE lan >= 0 AND t BETWEEN ? AND ? LIMIT 1",
                                       (end - DAY + 1, end)).fetchone()
        return explain(rows, self.options.latency_alert_ms, bool(lan_seen))

    def mark(self, now):
        with self.lock:
            prev = self.db.execute("SELECT t,report FROM markers ORDER BY t DESC LIMIT 1").fetchone()
            if prev and 0 <= now - prev["t"] < 3:
                return json.loads(prev["report"])
            # The current second's probes can still be in flight.
            report = dict(t=now, kind="marker", **self._explain(now - 60, now - 1))
            self.db.execute("INSERT OR REPLACE INTO markers VALUES(?, ?)", (now, json.dumps(report)))
            self.db.commit()
            self.cache.clear()
            return report

    def snapshot(self, now, span):
        if span not in (300, 3600, DAY):
            raise ValueError("Invalid span")
        with self.lock:
            cached = self.cache.get(span)
            if cached and 0 <= now - cached["now"] < 3:
                return cached
            result = self._snapshot(now, span)
            self.cache[span] = result
            return result

    def _snapshot(self, now, span):
        start = now - DAY + 1
        bounds = (start, now)
        db = self.db
        stats = db.execute("""
            SELECT count(rtt) n, count(*) total, sum(rtt >= 0) ok,
                   avg(CASE WHEN rtt >= 0 THEN rtt END) mean, max(t) last,
                   min(CASE WHEN lan >= 0 THEN t END) first_lan
            FROM samples WHERE t BETWEEN ? AND ?""", bounds).fetchone()
        n, ok, last = stats["n"], stats["ok"] or 0, stats["last"]
        fresh = last is not None and now - last < 5
        outages = db.execute("""
            WITH misses AS (
              SELECT t, t - row_number() OVER (ORDER BY t) AS run
              FROM samples WHERE t BETWEEN ? AND ? AND rtt = -1
            )
            SELECT min(t) t, max(t) end, count(*) duration FROM misses
            GROUP BY run ORDER BY t DESC""", bounds).fetchall()
        current = bool(fresh and outages and outages[0]["end"] == last)
        short = sum(r["duration"] <= 60 and not (i == 0 and current)
                    for i, r in enumerate(outages))
        longest = max((r["duration"] for r in outages), default=0) if n else None
        events = []
        for i, row in enumerate(outages[:20]):
            # Only need the most recent minute of a long outage to explain it.
            seen = stats["first_lan"] is not None and stats["first_lan"] <= row["end"]
            report = self._explain(max(row["t"], row["end"] - 59), row["end"], seen)
            events.append(dict(row, kind="outage", ongoing=i == 0 and current, **report))
        markers = db.execute("""
            SELECT report FROM markers WHERE t BETWEEN ? AND ? ORDER BY t DESC LIMIT 50
        """, (now - 30 * DAY + 1, now)).fetchall()
        events.extend(json.loads(row["report"]) for row in markers)
        origin = self._explain(now - 59, now, stats["first_lan"] is not None)
        if current or (outages and origin["title"] == STABLE):
            origin = events[0]
        events.sort(key=lambda e: e["t"], reverse=True)
        latest = db.execute("SELECT * FROM samples WHERE t BETWEEN ? AND ? ORDER BY t DESC LIMIT 1",
                            bounds).fetchone()
        dns = db.execute("SELECT dns FROM samples WHERE t BETWEEN ? AND ? AND dns IS NOT NULL "
                         "ORDER BY t DESC LIMIT 1", (now - 35, now)).fetchone()
        values = {k: latest[k] if fresh else None for k in ("a", "b", "lan", "rtt")}
        values["dns"] = dns[0] if dns and fresh else None
        if not fresh or values["rtt"] is None:
            state = "unknown"
        elif current:
            state = "down"
        elif values["rtt"] >= self.options.latency_alert_ms or -1 in values.values():
            state = "warn"
        else:
            state = "up"
        step = span // 300
        first = now - span + 1
        buckets = [list(row) for row in db.execute("""
            SELECT (t - ?) / ? AS bucket, avg(CASE WHEN rtt >= 0 THEN rtt END),
                   max(CASE WHEN rtt >= 0 THEN rtt END), sum(rtt = -1), count(rtt)
            FROM samples WHERE t BETWEEN ? AND ? GROUP BY bucket ORDER BY bucket
        """, (first, step, first, now))]
        return dict(now=now, last=last, state=state, samples=n, total=stats["total"],
                    availability=100 * ok / n if n else None, mean=stats["mean"],
                    micro=short if n else None, longest=longest, incidents=len(outages),
                    ongoing=current, origin=origin, probes=values, config=vars(self.options),
                    first=first, step=step, series=buckets, events=events)
