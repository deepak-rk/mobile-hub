# 05 — Agent row

## Purpose
Everything an operator needs to judge one agent host on one line: who it is, how loaded it is, whether it has been alive, what devices it carries, what it can drive, and whether tests can reach it.

## Anatomy
Full-width card, rounded, darker fill, 1 px border; one row per agent (191812, zoomed). Left to right:
1. Left border accent. The first row has a **green** left edge; the next two rows show a faint blue-grey edge. Whether green marks "online" or the hovered/first row is not determinable from the photo.
2. Avatar circle (~36 px) with the host's initial in white; fill colour varies per host (green, grey, blue) — a stable per-host colour, not a state.
3. Host name, bold white, + pill "● ONLINE" (green outline + text, uppercase, dot).
4. Mono line: IP address, a middle dot, ":4723" (the Appium port).
5. Mono grey line: the OS user the agent runs as (a personal login on one host, a CI service account on others).
6. Metric block (06): CPU, RAM, DISK, NET bars, values right-aligned ("35%", "25 GB / 32 GB", "481 GB / 926 GB", network label). RAM over 70 % is **orange** while the other bars stay green.
7. "HEARTBEAT · LAST 60 MIN" + tick strip (07).
8. Vertical hairline.
9. Devices cell:
   1. "5 devices" bold white.
   2. "2 iOS · 3 Android" grey.
   3. A row of small dots, one per device. Counts do not always match: 5 devices → 3 dots on the first row; 6 → 6; 8 → 8. Most likely dots for online devices only, or coloured per state with offline ones nearly invisible — INFERRED.
   4. "Device Health" pill-button: blue tint, pulse/activity icon + text, sentence case.
   5. Toolchain chips, small, uppercase, mono-ish, 2–3 colours: "XCODE 27.x" (blue), "XCUITEST" (grey), "ADB" (green), "UIA2" (grey), a device-bridge chip (teal), "IOS 26.1", "IOS 27.0", "IOS 27.1" (blue outline). Chips wrap to a second line when needed (third row). A host with only Android devices still shows its Xcode chip — chips describe the machine, not the devices.
10. Vertical hairline, then "APPIUM" label (uppercase) over a status pill:
    - "DOWN" — red text on dark red fill (first row).
    - "OK · 89MS", "OK · 19MS" — green fill, uppercase, latency after a dot.
11. Trash icon (remove host), grey, far right, vertically centred.

## States and variants
- Online + Appium down — SEEN (191812 row 1).
- Online + Appium OK with latency — SEEN (rows 2, 3).
- RAM in the warning band (orange) — SEEN (row 1).
- Offline/stale rows (10 of 14 exist) — not visible in the photos (below the fold). Their look (grey pill, empty heartbeat, greyed metrics) is INFERRED.
- Host with no iOS — SEEN (row 2: "6 Android", no iOS chips except Xcode).
- Removing (confirm) — INFERRED, no photo.

## Interactions
- "Device Health" — presumably opens the Devices page filtered to this host or a health view; not visible.
- Trash — removes the host; confirmation not seen.
- Hover on a heartbeat tick / bar — not visible.
- The whole card is not obviously clickable.
- Update cadence not visible; the header says "10/14 agents stale" live.

## Data it needs
- Identity: `hostname`, `machineId`, `os` (`backend/src/modules/hosts/host.model.ts`). IP and OS user: **not stored**; the OS user is cheap for the agent to report (`os.userInfo().username`) but is personal data on a personal machine — show it only to admins, or not at all.
- Metrics: `diagnostics` (cpu, cpuCount, mem total/free, disk total/free) — present. Network: not collected.
- Heartbeat: `heartbeatHistory` — present.
- Devices: count by platform and state per `machineId` — derivable from `devices`, not composed into `/api/hosts`.
- Toolchain: `toolchain` (adb, emulator, appium, drivers, xcode, iosRuntimes) — present (`host.model.ts` `HostToolchain`).
- Appium: per-device `appiumHealth { ok, latencyMs }` (`device.model.ts:40`). Our agent runs Appium per device/run (`backend/src/agent/appium-runner.ts`), so "the host's Appium" is a roll-up: worst state + median latency across its devices.

## Copy
- "5 devices / 2 iOS · 3 Android".
- Appium: "OK · 89 ms" (space before the unit, lower-case ms) / "Down" / "Not checked".
- Remove: icon needs an accessible name "Remove <host> from the lab".

## Our status
**Partial.** Our host card (`frontend/src/features/hosts/pages/HostsPage.tsx:212-253`): host icon, hostname, `StatusBadge` (online/offline/blocked), OS, agent version, max devices, Android/iOS capability chips, id-conflict/protocol/version notices, `ToolchainChips` (`components/ToolchainChips.tsx`), `HeartbeatStrip`, activity chips (runs, streams, installs), `DiagnosticsPanel` bars, credential health and Block control for admins (`components/HostBlockControl.tsx`), machineId, "Heartbeat <relative>".
Missing: device count and platform split, device dots, link to that host's devices, Appium roll-up with latency, threshold colours, dense row layout. We are ahead on: notices for protocol/version/id conflicts, activity chips, block with reason (sticks, unlike a delete), credential health.

## Research
- Dense row vs card grid: a fleet of 10–50 hosts is scanned and compared; rows with aligned columns compare better than a card grid. Buildkite's agents list and Jenkins' node list are both row-based (https://www.jenkins.io/doc/book/managing/nodes/).
- Avatars coloured per host help recognition but must not look like status; keep state colours (green/amber/red) out of the avatar palette.
- Appium latency as a number, not just up/down — already in our plan §10.2 item 7.
- Every coloured pill needs its word (we have this via `StatusBadge`: colour + icon + text).

## Realistic build plan
1. BE — compose per-host `devices: { total, online, android, ios }` and `appium: { state: 'ok'|'down'|'unknown', medianLatencyMs, checkedAt }` into `GET /api/hosts` with one `$group` over devices. **M**. Risk: stale `appiumHealth` — treat checks older than 10 min as unknown.
2. FE — `AgentRow` layout (identity | metrics | heartbeat | devices + chips | Appium | actions), collapsing to a stacked card under ~900 px. **M**. Dep: 1, 06, 07.
3. FE — devices cell with platform split and a link "View devices" to `/devices?host=<machineId>`. The Devices page shows each device's host (`DevicesPage.tsx:203-205`) but has **no host filter** yet, so this needs a URL-synced host filter there too. **S+S**.
4. FE — Appium pill using `StatusBadge` with latency text. **S**.
5. FE — move Block into a row overflow menu with the existing confirm dialog. **S**.
6. Agent (optional) — report OS user; admin-only display. **S**. Privacy risk; skip unless asked.
7. Tests: row renders unknown Appium as "Not checked", not "Down"; device split sums to total. **S**.

## Acceptance checks
- A host with one device whose last Appium check failed shows "Down"; a host with no checks in 10 min shows "Not checked".
- The devices figure equals the Devices page filtered to that host.
- At 375 px wide the row stacks without horizontal scroll.
- The remove control has an accessible name containing the host name and asks for confirmation.
