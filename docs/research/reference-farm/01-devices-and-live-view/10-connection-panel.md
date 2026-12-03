# 10 — Assigned agent & connection panel (with the proxy line)

Photos: 191752, 191755, 191757 (full), 191804, 191806 (partly scrolled).

## Purpose

Answer "which machine is this device attached to, how, is the link healthy, and is its network set up right" — the questions asked first when a run fails on one device only.

## Anatomy

1. **Panel** — bordered, rounded; title `Assigned agent & connection` bold white, left; link `View infrastructure →` in blue, small, *italic-looking*, right.
2. Two boxes side by side, equal height, each with its own 1px border:
3. **Left box — the host**
   - Host chip (blue server icon + `Hub`), then a two-line block: `Hub` bold, `hub connection` in **monospace**, muted.
   - Lots of empty space; vertically centred.
4. **Right box — the link** (label/value pairs, left-aligned, values in **monospace bold**):
   - `UDID emulator-5582` + a **Copy** outline button (icon + "Copy") at the top-right of the box.
   - `Transport USB`
   - `Status OK` — value in **green**.
   - `Proxy [OK] <host-loopback address>:<port> · set <date>, <time>` — a tiny **green filled "OK" pill**, then the address in monospace bold, then a muted `· set 12/1/2026, 3:06:12 PM` (locale date-time, seconds included).

## States and variants

| State | Look | Source |
|---|---|---|
| Hub-attached device, healthy | as above | SEEN |
| Agent-attached device | INFERRED avatar chip + agent name |
| Status not OK | INFERRED red/amber value |
| Proxy not set / wrong | INFERRED red/amber pill ("missing"); prior notes from the Infrastructure photos mention a proxy audit with a fix action |
| Proxy not applicable (lab without proxy) | INFERRED: line hidden |
| UDID copied | not seen |

Grains:
- The proxy line carries **three facts**: is it correct (pill), what it is (address), and **when it was set** (timestamp). "When" lets someone correlate "proxy reset after the emulator restarted" with a failure time.
- The timestamp is absolute and includes seconds, unlike relative times elsewhere ("Updated 0s ago").
- The emulator's proxy address is the Android emulator's alias for the host loopback — i.e. the proxy runs on the agent machine itself.

## Interactions

- Copy UDID → clipboard.
- View infrastructure → host page (inferred deep link to this host).

## Data it needs

| Field | Ours |
|---|---|
| host display name / kind (hub-local vs remote agent) | `hosts` collection by `machineId` |
| UDID | `devices.udid` |
| transport | `devices.connectionType` (merged with kind; see 05) |
| link status | `devices.status`, `isLocallyReachable` (`device.model.ts:20-22`) |
| proxy setting + correctness + set-at | **Missing** — nothing reads `settings get global http_proxy` from devices |
| Appium health | `devices.appiumHealth {ok, latencyMs, checkedAt}` (`device.model.ts:40`) — we have a fact the reference panel lacks |

## Copy

- Label / value pairs, values in mono. `set <absolute time>`.
- `View infrastructure →` cross-link.

## Our status — Partial

`frontend/src/features/devices/pages/DeviceViewerPage.tsx:89-113` — Details card: UDID (mono), Host (`machineId`, mono), Platform, model, Connection, Reachable, Last seen; lock section below (`:115-147`).

| Piece | Status |
|---|---|
| UDID | Present, **no copy button** |
| Host | Present as raw `machineId`, **no link to Hosts** |
| Transport | Present (`connectionType`) |
| Reachability | Present ("Reachable Yes/No") |
| Proxy line | Missing (no data) |
| Appium health | On the card only, not on the viewer |

Plan reference: proxy audit is `docs/reconciliation-plan-2026-11.md` §11.1 item 4 ("only for labs behind a proxy; low").

## Research

- Android emulator networking: the emulator has a documented special address for the host machine's loopback; proxy can be set with the emulator's `-http-proxy` flag or `adb shell settings put global http_proxy host:port`, and read back with `settings get global http_proxy` (https://developer.android.com/studio/run/emulator-networking, https://developer.android.com/studio/run/emulator-networking-address). The global setting is lost on some emulator cold boots — which is why "set at" matters.
- Accessibility: copy buttons should announce "Copied" via a status region; mono values need sufficient size (≥ 12px) and contrast.

## Realistic build plan

| # | Ticket | Size | Notes / risks |
|---|---|---|---|
| 1 | Frontend: host display name + link to `/hosts?host=<machineId>` in Details | S | — |
| 2 | Frontend: copy button on UDID with "Copied" status | S | Reuse the copy logic in `AppiumCapabilities.tsx:30` |
| 3 | Frontend: Appium health line in Details (ok · N ms · checked when) | S | Data exists |
| 4 | Config: optional `devices.proxy: { expected: "host:port" }` in `mobilehub.org.yaml` (feature off when absent) | S | Config-driven, per repo rule; per-host override via env if hosts differ |
| 5 | Agent: read `settings get global http_proxy` during the existing per-device health collection (about once a minute) and send it with `health` | M | Android only; real devices may have no proxy; treat read failure as unknown |
| 6 | Hub: store `proxy: { value, observedAt, changedAt }` on the device (changedAt only when the value changes) | S | Must be keyed by `{machineId, udid}` like everything else |
| 7 | Frontend: proxy line — OK / Mismatch / Not set / Unknown with value and "set <time>" | S | Hidden when the feature is off |
| 8 | Agent + hub: "Apply proxy" device job (fix action) | M | Write action — operator role, idempotent, read back after setting |
| 9 | Tests: agent parse of `settings get` output (`null`, `:0`, `host:port`); hub changedAt only on change | S | — |

Risk: low value for labs without a proxy. Ship 1–3 first (no new data); 4–9 only when a lab asks.

## Acceptance checks

- The Details panel names the host by display name and links to it.
- Pressing Copy next to the UDID puts the exact UDID on the clipboard and announces "Copied".
- With `devices.proxy.expected` unset, no proxy line renders anywhere.
- With it set, a device whose read-back proxy differs shows "Mismatch" with the observed value and when it changed; a device that could not be read shows "Unknown", never "OK".
