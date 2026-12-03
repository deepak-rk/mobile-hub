# Reference farm — Devices, Live View and the app shell

Component-by-component study of the reference device farm's Devices list, device Live View, and the header/shell that appears on every page, compared with what mobile-hub has today. Photos only; no organisation, product, host or people names. Code claims cite file:line as of 2026-12-03.

## Photos covered

| Photo | Screen |
|---|---|
| 20261203_191656 | Devices, Grid view |
| 20261203_191702 | Devices, Table view |
| 20261203_191752 | Live View, Appium capabilities tab |
| 20261203_191755 | Live View, Installed apps tab |
| 20261203_191757 | Live View, App setup tab (collapsed) |
| 20261203_191804 | Live View, App setup → Environment & flags (scrolled) |
| 20261203_191806 | Live View, App setup → Permissions (scrolled) |

## Components

1. [App shell header](01-app-shell-header.md) — nav, fleet-stale signal, bell, theme, environment badge, user chip. **Partial** (no env badge).
2. [NEW badge and help button](02-new-badge-and-help-button.md) — **Missing** NEW badges; help exists as a header tour button.
3. [State tiles and freshness box](03-devices-state-tiles-and-freshness.md) — **Partial**; our Devices list does not auto-refresh.
4. [State section headers](04-state-section-headers.md) — **Present** (richer).
5. [Device card](05-device-card.md) — **Present**, different emphasis; no app icons, raw host id.
6. [Device table](06-device-table.md) — **Present** (richer).
7. [Devices toolbar](07-devices-toolbar.md) — **Partial**: no search, host filter or sort.
8. [Live View header and actions](08-live-view-header-and-actions.md) — **Partial**: no Install build from the viewer, no stream-mode label.
9. [Device frame, stream, coming-soon card](09-device-frame-stream-and-coming-soon.md) — **Present** (remote control ahead of the reference); FPS/latency missing.
10. [Connection panel and proxy line](10-connection-panel.md) — **Partial**: no copy, no host link, no proxy.
11. [Reproducible device state toggle](11-device-state-toggle.md) — **Partial** (per project in config, not per device).
12. [Viewer tabs and Appium capabilities](12-capabilities-tab.md) — **Partial**: no tabs; caps lack `noReset`/`newCommandTimeout`.
13. [Installed apps tab](13-installed-apps-tab.md) — **Partial**: no versionName; tracker row is stale.
14. [App setup rows](14-app-setup-rows.md) — **Missing** per-device setup state and Retry.
15. [Environment & flags editor](15-environment-and-flags-editor.md) — **Missing**, classed N (app-specific); a config-declared generic version is possible.
16. [Permissions editor](16-permissions-editor.md) — **Partial**: read parser exists, no editor.
17. [Console and Recent runs tabs](17-console-and-recent-runs-tabs.md) — not opened in the photos; Console **Missing**, Recent runs **Partial**.

## What matters most (ranked)

1. **Devices list auto-refresh + freshness label** (03). Our Devices page never polls (`DevicesPage.tsx:256`, `:262`), while Execution's meters poll devices every 10 s. Small fix, real correctness issue.
2. **App setup state per device, surfaced on the card** (14, 05). The reference hides "setup failed on every app" inside a tab while the card says Available; we have the install data but no per-device setup state at all.
3. **Permission editor with three-state read-back** (16). Parser half-exists; do it better than the reference by separating "not granted" from "unknown".
4. **Search + host filter** on Devices (07). API already takes `machineId`; frontend only.
5. **Install build from the viewer** and a tabbed viewer (08, 12) — makes the viewer the place to prepare a device.
6. **Environment badge** in the header (01), warning-toned for production.
7. Everything else (NEW badges, proxy audit, fps, console) is useful but lower value or larger.

## Corrections to earlier notes and trackers

- `docs/accountability-2026-11.html` page 8 says the installed-apps view shows versionName and versionCode; the code shows versionCode only, and the agent never collects versionName (`backend/src/agent/device-actions.ts:161-166`).
- Run dots on every visible card are red, and "last 1 run" appears on one card — prior notes did not mention the colour.
- The platform-glyph tile on cards is state-tinted (green for both platforms), grey in the table.
- The "0 Offline · Needs attention" tile keeps its alarm colour and caption at zero.
- The header's "10/14 agents stale" and the page's "4 agents" are different counts with no label telling them apart.
- Flag "off" and permission "not granted" are visually identical to "not read".
- The Live View's left column is not sticky; only the app header is.
