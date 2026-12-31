"""Shared dashboard, diagnostic and service messages."""
import json
from pathlib import Path

MESSAGES = json.loads((Path(__file__).parent / "web" / "messages.json").read_text(encoding="utf-8"))
LANGUAGES = ("fr", "en")


def translate(language, message, **values):
    return MESSAGES[message][language].format(**values)


def diagnosis(code, language):
    return dict(code=code, title=translate(language, code + ".title"),
                detail=translate(language, code + ".detail"))


# Releases before 1.2 stored only French text. Keep these original names fixed
# even if the labels in the dashboard change. Never rewrite a saved report.
LEGACY_TITLES = {
    "Aucune anomalie mesurée": "stable",
    "Mesure indisponible": "unavailable",
    "Réseau local ou box": "localOutage",
    "Au-delà de la box": "upstream",
    "Origine indéterminée": "uncertain",
    "Latence locale élevée": "localLatency",
    "Pic de latence Internet": "internetLatency",
    "DNS à vérifier": "dns",
    "Perte sur une seule cible": "singleTarget",
    "Ping de la box à vérifier": "routerPing",
    "Données incomplètes": "incomplete",
}


def read_report(raw, language):
    report = json.loads(raw)
    code = report.get("code") or LEGACY_TITLES.get(report.get("title"))
    if code and code + ".title" in MESSAGES:
        report.update(diagnosis(code, language))
    return report
