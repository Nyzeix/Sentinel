# Sentinel

Monitor internet uptime, latency and outages from your Home Assistant OS device. When you notice lag, press the **flag button** to save a summary of the previous minute.

## Install

[![Add Sentinel to Home Assistant](https://my.home-assistant.io/badges/supervisor_add_addon_repository.svg)](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2FNyzeix%2FSentinel)

1. Click the button above and confirm. To add the repository manually, go to **Settings → Apps → Install app → ⋮ → Repositories** and enter `https://github.com/Nyzeix/Sentinel`.
2. Find **Sentinel** in the app store and select **Install**.
3. In **Configuration**, choose `en` or `fr` (default) and save. Select **Start → Open Web UI**.

**Moving from a local install?** Back up and stop the old app. Keep it installed to retain its settings and history.

[Settings and troubleshooting](sentinel/DOCS.md) · [Changelog](sentinel/CHANGELOG.md) · [Report a bug](https://github.com/Nyzeix/Sentinel/issues)

## Dashboard

Switch instantly with **FR** or **EN**. Each browser remembers its choice. The dashboard follows your system theme. Screenshots use simulated data.

![Sentinel showing 24-hour network statistics, a latency chart and an event log](docs/sentinel.png)

[Light theme](docs/light.png) · [Mobile, dark](docs/mobile.png) · [Mobile, light](docs/mobile-light.png)

<details>
<summary>Development and releases</summary>

Run from the repository root with Python 3.9+.

```sh
python3 -B -m unittest discover -s tests -v
python3 -B tests/preview.py --language en
```

Open the printed URL for a demo. Run `node tests/browser.cjs` with Playwright and Chromium to test the dashboard. Pass a directory to save screenshots.

Test the container offline with Docker.

```sh
docker build -t sentinel-local:test sentinel
docker run --rm -i --network none --hostname sentinel \
  --add-host sentinel:127.0.0.1 --cap-add=NET_RAW \
  sentinel-local:test python - --offline < tests/docker_smoke.py
```

### Release

Increase [VERSION](VERSION) (`major.minor.patch`), update the [changelog](sentinel/CHANGELOG.md) and push to `main`. [GitHub Actions](https://github.com/Nyzeix/Sentinel/actions/workflows/publish.yml) tests and publishes the [ARM64 and AMD64 images](https://github.com/Nyzeix/Sentinel/pkgs/container/sentinel), then verifies public downloads before updating `sentinel/config.yaml`.

Space Grotesk and JetBrains Mono use the [SIL Open Font License](sentinel/web/fonts).

</details>
