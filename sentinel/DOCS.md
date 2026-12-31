# Sentinel

## Get started

1. [Install Sentinel](https://github.com/Nyzeix/Sentinel#install), choose a language in **Configuration** and save.
2. Select **Start → Open Web UI**. Check that both internet targets respond.
3. Notice lag? Press the **flag button** at the top right. The latest log entry shows peak latency, missed replies and a possible cause for the previous minute.

Sentinel measures from Home Assistant. If only your laptop lags, test from it at the same time.

## Settings

Select **FR** or **EN** on the dashboard to switch instantly in this browser. Select the default language to follow the app setting again.

Edit **Configuration**, save and restart Sentinel. This preserves existing measurements.

| Setting | Default | What to enter |
| --- | --- | --- |
| Default language | `fr` | `fr` for French or `en` for English. |
| Router address | `off` | The IPv4 gateway used by Home Assistant, if it answers pings. |
| First internet target | `1.1.1.1` | An IPv4 address that responds to the selected test. |
| Second internet target | `8.8.8.8` | A different IPv4 address. |
| DNS server | `auto` | The app’s resolver, a specific IPv4 address or `off`. |
| Internet test | `ping` | Try `tcp` (port 443) if ping is blocked. |
| Latency threshold (ms) | `100` | Minimum delay for a warning (10–700 ms). |

## Read the dashboard

The cards cover 24 hours, from left to right.

| Metric | Meaning |
| --- | --- |
| Uptime | Percentage of measured seconds with at least one reply within 800 ms. |
| Short outages | Number of completed outages lasting 1–60 seconds. |
| Average latency | Average time to the first reply, excluding seconds with no replies. |
| Longest outage | Longest time without a reply from either target, including any current outage. |

Checks run every second and can miss shorter drops. Gaps in data are excluded. Sentinel checks DNS separately every 15 seconds (`example.org`, UDP port 53).

Time buttons change only the chart. Tap a point for details. Red marks losses and amber marks reports.

**If both targets fail**, a responding router suggests an upstream issue. If it usually replies but also drops out, check your local network first.

## Troubleshooting

- **App missing** — In the app store, select **⋮ → Check for updates** and refresh.
- **Startup failed** — Open **Log** and check the addresses, test mode and threshold.
- **Both targets silent** — Check connectivity from the Home Assistant device, then try `tcp`.
- **DNS failed** — Check the resolver address and UDP port 53.
- **Access denied** — Use **Open Web UI** or the Home Assistant sidebar. Sentinel accepts only Ingress connections.

## Storage and updates

Sentinel keeps 24 hours of samples and 30 days of reports in `/data/sentinel.sqlite3`. The log shows the latest 20 outages and 50 reports. The `NET_RAW` permission allows ping.

Update from the app page or enable automatic updates. Back up Sentinel before uninstalling. A local install and a repository install have separate data.

[Report a problem](https://github.com/Nyzeix/Sentinel/issues)
