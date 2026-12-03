# Reference farm research — Fleet / Infrastructure

The reference farm's Infrastructure page, read component by component from photographs, checked against our code (`frontend/src/features/hosts/**`, `backend/src/modules/hosts/**`, `backend/src/modules/agent-releases/**`, `backend/src/agent/**`). Names of hosts, people, networks, branches and the organisation are deliberately left out.

## Photos covered

| Photo | What it shows |
|---|---|
| 20261203_191812 | Fleet tab: page header, toolbar, KPI strip, hub row, first three agent rows, thresholds legend, sort keys |
| 20261203_191814 | Versions tab: code versions table (reference / in sync / stale + Sync to hub), top of the second component's table with its four actions |
| 20261203_191820 | Proxy tab: emulator proxy audit, hub row expanded to its emulators, one MISSING with Fix, two hosts "not configured" |
| 20261203_191829 | Agent logs modal over the Versions tab (dimmed backdrop), 500 lines, live; rows behind showing "not installed" and "Enable scheduling" |
| 20261203_191832 | Same modal with the log-source menu open: Agent, Appium, Agent errors, Farm boot, Deployer |
| 20261203_191852 | Deploy ("sync") progress modal, blurred backdrop, Elapsed 0s / 299s remaining, step 2 of 6 in progress, no log yet |
| 20261203_191856 | Same modal 3 s later: step 1 ticked, "Agent logs" box has appeared with the first hub line |

## Components

1. [01-page-header-and-toolbar.md](01-page-header-and-toolbar.md) — title, host/device count line, search, status filter, refresh, "Add agent · Soon", and the Fleet / Versions / Proxy tabs.
2. [02-kpi-strip.md](02-kpi-strip.md) — five cells: hub, agents online (with "quiet / stale" caption), devices, Appium OK, farm uptime + incidents.
3. [03-section-header.md](03-section-header.md) — "● HUB" / "● AGENTS · 14" rules carrying the thresholds legend, an online count and the sort keys.
4. [04-hub-row.md](04-hub-row.md) — the hub as a host: metrics, heartbeat, local device count.
5. [05-agent-row.md](05-agent-row.md) — one agent: identity, metrics, heartbeat, devices cell, toolchain chips, Appium status, remove.
6. [06-metric-bars.md](06-metric-bars.md) — CPU / RAM / DISK / NET bars with threshold colours.
7. [07-heartbeat-strip.md](07-heartbeat-strip.md) — 60-minute heartbeat strip.
8. [08-code-versions-table.md](08-code-versions-table.md) — agent code per host against the hub's reference; Sync to hub, Sync all.
9. [09-component-versions-table.md](09-component-versions-table.md) — a second deployable per host with Re-sync, Health check, Disable / Enable scheduling (drain), View logs.
10. [10-emulator-proxy-audit.md](10-emulator-proxy-audit.md) — per-host upstream-proxy probe and per-emulator proxy setting, roll-up state, per-device Fix.
11. [11-agent-logs-modal.md](11-agent-logs-modal.md) — remote log tail per host per source; safe design.
12. [12-deploy-progress-modal.md](12-deploy-progress-modal.md) — deploy job with steps, countdown and live log; safe design.

## What matters most (ranked)

1. **Agent logs from the hub (11).** We have nothing: the agent only writes to stdout (no log file anywhere in `backend/src/agent/`), and our own rollout panel already tells the admin "its agent log says which" (`AgentReleasesPanel.tsx`) — a log they cannot reach from the hub. Highest support value; needs agent-side capture first, and masking.
2. **Drain (09).** Stop new work on a host without blocking it. We only have Block, which refuses the agent outright (`host.model.ts` `blocked`). Small backend change, large operational value.
3. **Devices + Appium per host on the fleet row (05).** Our host card shows neither how many devices a host has nor whether its Appium is up; both are in our data (`Device.machineId`, `Device.appiumHealth`) and just not composed per host.
4. **Threshold-coloured metric bars (06).** One-line change per bar: `ProgressBar` already takes a `tone` (`AnalyticsPage.tsx:96`). The hot resource has to stand out, which today it does not.
5. **Deploy progress (12).** Our rollout is "desired version on the heartbeat", with no job record, steps or timeout. The reference's 6-step modal is a good contract, but it also shows the trap: it offers "Sync to hub" for hosts that look offline, which can only sit in "Queued" until the 300 s timer runs out.
6. Per-host search / status filter / sort (01, 03) — needed once a lab passes ~10 hosts.
7. Proxy audit (10) — only for labs behind a proxy; config-gated, low priority.

## Things the prior notes missed or got wrong

- The Versions tab lists the hub plus **7** agents, not 14; the other 7 agents have no version row and nothing says why (191814). Our design must show "no version reported" rows rather than silently dropping hosts.
- Staleness is shown in raw minutes ("stale 2864m" ≈ 2 days). Use a humanised duration with the exact value in a tooltip.
- "Sync all agents" / "Sync all farms" render in a dim, low-contrast style even though three rows are stale; disabled or just faint is not determinable from the photo. Either way it reads as disabled.
- Overlays differ: the logs modal **dims** the page (191829), the deploy modal **blurs** it (191852). Pick one.
- Log timestamps are UTC ("…Z") while the OS clock in the same photo is local (UTC+4). The modal does not say which zone it shows.
- The deploy modal has a close (✕) while a job is running and no Cancel — closing presumably hides rather than stops it; the photos do not show what happens.
- The agent row's device dots do not always match the device count (5 devices, 3 dots on one row) — likely dots for online devices only; inferred.
- The NET bar is never filled; its right-hand value is a short network label, not a throughput. A metric with no measurement shown as an empty bar.
- The hub's DISK shows "—" with an empty bar: unknown is shown as unknown, not 0 (good — matches our lesson 53).
- Per-row actions on the second component change with state: "not installed" rows lose "Re-sync" and show "Enable scheduling"; one row shows a green "Schedulable" chip in place of a button (partly occluded; 191814 bottom edge).
- The proxy tab's status dot is the proxy state, not host liveness: an online host whose proxy is "not configured" gets a grey dot.
