# 06 — Targets list

Photos: 20261203_192233 (sharpest), 192228 (host avatars show coloured initials), 192237, 192239, 192221.

## Purpose

Say exactly which devices a fire will use, for which variant, on which host, running what — and whether each one is ready right now. This is the "what will happen" half of the detail.

## Anatomy

A collapsible section below the facts cards.

1. **Section header** — chevron (down = expanded), "TARGETS" uppercase letter-spaced bold, " · 6", then in regular weight "each fire launches 6 runs in parallel". The sentence explains the fan-out in plain words.
2. **Table** inside a bordered box, one row per target, thin row dividers, no column headers. Columns left to right:
   1. **Platform icon** — small grey Android or Apple glyph.
   2. **Variant** — the app's icon (small rounded square, the variant's own artwork) + short variant label in bold uppercase.
   3. **Device** — device model name in **monospace**, bold. Free text: one device name embeds its host name ("model – host"), i.e. names are user-editable labels.
   4. **Host** — avatar circle + "Agent · {host}" for agent hosts; for the central hub a **blue server icon** + "Hub". Agent avatars are coloured circles with the host's initial (green, amber, teal in 192228; washed to white in other photos).
   5. **What runs** — monospace "suite {suite} · @{tag}", dimmer white. Same on every row here; per-target overrides are therefore possible but not used.
   6. **Readiness** — right aligned, small green text, no pill: "app ready" on five rows, **"app installed"** on one. Two different words for two different states, same colour.
3. Rows are ordered as configured (not by platform or host).

Small grains:
- A row's platform icon and its device do not always agree in the photo (an Apple glyph beside a device name that reads like an Android model). Either a mislabelled device or a free-text name; our UI should derive the icon from the device record, never from the name.
- No column headers at all. Works for six rows; a header (or accessible labels) is needed for screen readers.

## States and variants

| State | Look | Seen? |
|---|---|---|
| App ready | green "app ready" | SEEN |
| App installed (but not "ready") | green "app installed" | SEEN 192233 (one row). Most likely: build is installed but not verified/launched, or a different build than expected. Uncertain |
| App missing / needs install | probably amber "not installed" | INFERRED |
| Device offline / host stale | probably red/grey | INFERRED (the global header says "10/14 agents stale", yet every target shows ready, so readiness may not consider host health — a trap) |
| Device busy (locked by someone) | INFERRED |
| Target disabled / removed device | INFERRED |
| Collapsed | chevron right, rows hidden | INFERRED |

## Interactions

- Chevron collapses/expands.
- No row actions visible. Useful: click device → device page; click host → host page; hover readiness → why ("Build 4.2.1 installed 2 h ago").
- Readiness should refresh on its own (device status changes).

## Data it needs

| Field | Ours |
|---|---|
| list of targets | **Missing**: one `target` per schedule (`backend/src/modules/schedules/schedule.model.ts:11-20, 30`) |
| platform | From the device record (`getDevice`, used in `schedules.service.ts:41-52`) |
| variant | `target.variant` (`schedule.model.ts:16`) |
| device name | device record (by `deviceUdid` + `machineId`) |
| host kind/name | host record by `machineId` |
| suite | `target.suite` |
| tag | Missing as a field |
| readiness | Partly derivable: `defaultPreflightDeps.isInstalled(buildId, machineId, udid)` (`schedules.service.ts:180`), device `status` and `lock` (`:176-179`), last `prewarm` result (`schedule.model.ts:38`). Only when the schedule has a `buildId`; without one, "ready" is undefined |

`machineId` is already first-class on the target (repo rule), which is what makes per-host rows possible.

## Copy

- Header: "Targets · {n} — each fire starts {n} runs in parallel" (only say "in parallel" if they really start together; if a device is busy the run queues — say so: "busy targets queue").
- Readiness words, one per state: "Ready", "Installing…", "Not installed", "Device offline", "Device busy", "Host offline". Do not use two words ("ready" vs "installed") for states the user cannot tell apart.

## Our status

**Missing** as a list. Our row shows one target as text "project · branch · suite" and "udid on machineId" (`frontend/src/features/schedules/pages/SchedulesPage.tsx:80-85`) — raw ids, no device name, no platform, no host name. Readiness is not shown; prewarm result is (`:91-97`).

## Research

- Readiness before a scheduled run is what Sauce Labs / BrowserStack device clouds hide behind "device available" indicators; we can do better by naming the reason.
- Kubernetes shows per-pod readiness with a reason column (`Ready`, `ContainerCreating`, `ImagePullBackOff`): one word state + a reason on demand. Same shape works here.
- Table semantics: even without visible headers, use `<table>` with visually hidden `<th>` or `aria-label`s per cell group. WAI tables tutorial: https://www.w3.org/WAI/tutorials/tables/
- Readiness colour + word (already text) satisfies 1.4.1; keep the green dark enough on dark backgrounds.

## Realistic build plan

| # | Ticket | Size | Depends on | Risk |
|---|---|---|---|---|
| T1 | BE: `targets: ScheduleTarget[]` (1..N) — see component 13 for migration | L | 13 | Every service function assumes one target (conflict check, prewarm, fire); all need loops and tests |
| T2 | BE: `GET /api/schedules/:id/readiness` — per target: device status, lock, host online, build installed (when buildId), last prewarm | M | T1 | Many device/host lookups; batch them; cache 30 s |
| T3 | FE: targets table — platform icon, variant, device name, host (agent vs hub), suite/tag, readiness word + reason tooltip; collapsible | M | T1, T2 | none |
| T4 | FE: links to device and host pages | S | T3 | none |
| T5 | Tests: readiness classification unit tests (offline beats installed; stale host beats device online); table a11y names | S | T2, T3 | none |

## Acceptance checks

- A schedule with 6 targets lists 6 rows, each with the device's real name and platform icon from the device record.
- If a target's host has gone stale, its row says "Host offline", regardless of the install state.
- Hovering or focusing a readiness word explains it in one sentence.
- Collapsing Targets is remembered while the page is open.
- The header count equals the number of runs the next fire will start.
