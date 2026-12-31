"""Publish only a newer, verified version. Leave every other HAOS setting intact."""
from pathlib import Path
import os
import re
import sys

CONFIG = Path("sentinel/config.yaml")
IMAGE = "ghcr.io/nyzeix/sentinel"


def semver(text):
    if not re.fullmatch(r"(?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*)){2}", text):
        raise SystemExit("Une version majeure.mineure.correctif est requise.")
    return tuple(map(int, text.split(".")))


def main(mode):
    source = CONFIG.read_text(encoding="utf-8")
    target = Path("VERSION").read_text(encoding="utf-8").strip()
    current, = re.findall(r'^version: "([^"]+)"$', source, re.M)
    images = re.findall(r"^image: (.*)$", source, re.M)
    if images and images != [f'"{IMAGE}"']:
        raise SystemExit("Image Home Assistant inattendue.")
    if semver(target) < semver(current):
        raise SystemExit("VERSION est antérieure à la version publiée.")
    release = target != current or not images
    if mode == "check":
        print(f"version={target}")
        print(f"release={str(release).lower()}")
    elif mode == "activate" and release and os.environ["VERSION"] == target:
        line = f'version: "{target}"'
        if not images:
            line += f'\nimage: "{IMAGE}"'
        CONFIG.write_text(source.replace(f'version: "{current}"', line, 1), encoding="utf-8")
    else:
        raise SystemExit("Activation refusée. Vérifier VERSION et config.yaml.")


if __name__ == "__main__":
    main(sys.argv[1])
