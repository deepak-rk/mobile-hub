# 02 — KPI strip

## Purpose
Answer "is the lab usable right now?" in one glance before any detail: is the coordinator up, how many agents and devices are actually there, can tests reach Appium, and has anything gone wrong recently.

## Anatomy
One bordered panel, full content width, rounded corners, darker fill than the page, split into five cells (191812, 191820):
1. Cell "Hub": thin vertical **blue** bar at the left; big number "1" (bold, ~28 px, white); label "Hub" in blue, semibold; caption below in grey "Coordinator online".
2. Cell "Agents online": **green** bar; "4"; label "Agents online" in green; caption "10 quiet / stale" in grey. The bad news is in the caption, under a green headline.
3. Cell "Devices": **amber** bar; "34"; label "Devices" in amber; caption "Online across fleet".
4. Cell "Appium OK": **blue** bar; "3"; label "Appium OK" in blue; caption "Servers reachable".
5. Last cell, separated by a vertical hairline, text only, no number tile: "Farm uptime · 2d 1h" (bold white) over "No incidents · 24h" (grey).
- Cells are evenly spaced; the last cell is narrower and right-aligned.
- The strip does not change across the three tabs.

## States and variants
- All as above — SEEN (191812, 191814, 191820).
- Colour of each bar appears fixed per cell (category colour), not state colour: "4 Agents online" stays green although 10 of 14 are stale — SEEN. This is the weakness: the strip looks healthy when 71 % of agents are gone.
- Hub down, zero agents, Appium 0, incidents > 0 — INFERRED, not seen. "No incidents" presumably becomes a count or a last-incident time.
- Loading (skeleton) — INFERRED.
- Note the denominators: "3 Appium OK" is 3 of 4 online agents (one shows Appium DOWN in 191812) — the strip gives no denominator, so "3" cannot be read as good or bad.

## Interactions
- None visible. Cells look static (no hover affordance, no cursor change seen). A cell that filters the list below ("click 10 stale to show them") would be the natural interaction — INFERRED as an opportunity, not seen.

## Data it needs
- Hub online: `GET /api/hosts/hub` responds (`backend/src/modules/hosts/hosts.routes.ts:105`).
- Agents online / stale: `Host.status`, excluding `blocked` (`frontend/src/features/hosts/lib/fleet.ts` `fleetHealth`).
- Devices online: devices with `status` not offline, across all `machineId`s.
- Appium OK: we store Appium health **per device** (`Device.appiumHealth { ok, latencyMs, checkedAt }`, `backend/src/modules/devices/device.model.ts:40`), not per host. A per-host roll-up must be derived ("all devices on this host whose last check is ok and recent").
- Farm uptime: hub process start (`startedAt`, `hosts.routes.ts:103`) — this is hub uptime, not "farm" uptime. Say which.
- Incidents in 24 h: **we have no incident concept.** Candidates: activity events of kind host-offline / run infra failure (`backend/src/modules/activity`). Must be defined before it is shown — otherwise "No incidents" is a claim with no measurement behind it.

## Copy
- Number + coloured noun + grey caption that carries the second fact ("10 quiet / stale").
- Always give the denominator where a ratio matters: "4 / 14 agents online", "3 / 4 Appium reachable".
- "No incidents · 24h" only if incidents are actually recorded; otherwise omit the line or say "Incidents not tracked".

## Our status
**Partial.** `Readout` in the Hosts header: online (with `/total`), stale (tone bad), version drift, runs now (`frontend/src/features/hosts/pages/HostsPage.tsx:175-182`). Missing: device count, Appium roll-up, hub uptime in the strip (uptime is on the hub card, `HostsPage.tsx:117`), incidents. Our stale count already uses a failure tone — better than the reference.

## Research
- Dashboard KPI tiles should colour by **state against a threshold**, not by category; a fixed green on a bad number trains people to ignore colour. Grafana's stat panel colours by threshold for this reason (https://grafana.com/docs/grafana/latest/panels-visualizations/visualizations/stat/).
- Colour must not be the only signal (WCAG 2.2 SC 1.4.1, https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html): pair a bad state with an icon or the word ("10 stale").
- Contrast of coloured label text on dark fill ≥ 4.5:1 (SC 1.4.3); amber on navy usually passes, blue on navy often does not.
- Screen readers: render each cell as text "4 of 14 agents online, 10 stale", not as separate number and label nodes.

## Realistic build plan
1. BE — add `devices: { total, online }` and `appium: { ok, checked }` per host to `GET /api/hosts` (one aggregation over `devices` grouped by `machineId`; no N+1). **M**. Dep: none. Risk: Appium health is per device and can be old; count only checks newer than N minutes.
2. FE — extend the existing `Readout` with devices and Appium (as `ok/total`) and tone by state. **S**. Dep: 1.
3. FE — hub uptime cell labelled "Hub up 2d 1h". **S**.
4. Decide incidents: define as "host went offline" + "run failed with infra class" in the last 24 h from activity; build only after the definition is agreed. **M**, deferrable.
5. FE — clicking "stale" sets the status filter (01). **S**.
6. Tests: aggregation unit test (host with no devices, all offline, stale Appium checks). **S**.

## Acceptance checks
- With 10 of 14 agents offline, the agents cell shows "4 / 14" and is not in the success colour.
- Appium count has a denominator and ignores checks older than the configured window.
- No incidents line appears unless incidents are recorded.
- Each cell reads as one sentence to a screen reader.
