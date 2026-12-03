# 05 — Device card (grid)

Photos: 191656 (15 cards visible, five per row, three rows; third row cut off at the bottom).

## Purpose

Let someone pick a device in a few seconds: what it is, where it lives, what is on it, whether recent runs on it went well, and two exits — copy its capabilities, or open it live.

## Anatomy (top-left to bottom-right)

1. **Card shell** — rounded (~10px) navy card one shade lighter than the page, 1px border, **3px left border in the state colour** (green for Available on every visible card).
2. **Platform glyph** — Android robot or Apple logo, white, inside a **~32px rounded square tinted green**. Both platforms get the same green tile, so the tile colour follows **state**, not platform (in the table view the same glyph sits on a **grey** tile — 191702). INFERRED: amber/red tile for other states.
3. **Device name** — bold, white, ~16px. Long names are **truncated with an ellipsis** (one card reads "<model> 17 Pr…" while its neighbour fits "… 17 Pro") — the host chip takes width first.
4. **OS line** — under the name, regular weight, light grey: `Android 17` / `iOS 26.1`.
5. **Host chip** (top-right, same line as the name):
   - Local hub: **blue outlined rounded-square server icon** + `Hub` in light blue-white, small, medium weight.
   - Remote agent: **circular avatar** (pastel, letter initial, e.g. a cyan "S" or a green "L") + `Agent · <name>` small. Different agents get different avatar colours.
6. **Kind line** — `EMULATOR · USB`, `SIMULATOR · LOCAL`: uppercase, bold, **wide letter-spacing**, light grey. Two facts: device kind and transport. Android emulators read `USB` (the adb transport), iOS simulators `LOCAL`.
7. **Installed apps** — row of **real app icons** (~22px rounded squares, 4px gap, no overlap), then `3 apps` / `4 apps` / `2 apps` in regular white. All icons shown (max seen: 4); count equals icons shown. Icon order varies per device (not sorted).
8. **Run dots** — five ~9px filled circles, then caption `last 5 runs` (small, light grey). In this photo **every dot on every card is red/coral** (likely all failed — consistent with the "Setup failed" rows in the Live View). The last visible card has **one dot and "last 1 run"** — fewer runs give fewer dots and a singular caption, never padded with grey.
9. **Capabilities button** — full-width, **outline** (1px, muted border), transparent fill, `</> APPIUM CAPABILITIES` uppercase, bold, letter-spaced, small, centred.
10. **View live button** — full-width, **solid blue fill**, `View live →` sentence case, medium weight, white, ~40px tall. The primary action of the card.

Card density: ~330px tall; two buttons take ~30 % of it.

## States and variants

| State | Look | Source |
|---|---|---|
| Available, hub | green left bar, Hub chip | SEEN 191656 (10 cards) |
| Available, remote agent | avatar chip | SEEN 191656 (5 cards) |
| Fewer than 5 runs | fewer dots, "last 1 run" | SEEN 191656 last card |
| All recent runs failed | five red dots | SEEN (colour read from photo; outcome inferred) |
| No runs | INFERRED: no dots + caption, or hidden | INFERRED |
| In use / Offline | INFERRED amber/red bar; View live likely disabled for offline | INFERRED — not visible |
| Truncated name | ellipsis | SEEN |
| Hover / focus | not visible | INFERRED |
| App setup failed on this device | **nothing on the card** — the card says Available while the Live View shows all three apps "Setup failed" (191757) | SEEN by comparison |

The last row is a real gap in the reference: a device whose apps failed to set up looks exactly like a healthy one in the grid.

## Interactions

- `APPIUM CAPABILITIES` — opens the capabilities (inferred: modal or Live View tab).
- `View live →` — navigates to `/device/<hostKey>:<udid>` (URL in 191752).
- Run dots — no tooltip visible; inferred hover.
- App icons — no tooltip visible.

## Data it needs

| Field | Ours |
|---|---|
| name, platform, osVersion, connectionType | `devices` (`backend/src/modules/devices/device.model.ts:13-19`) |
| kind (emulator/simulator/real) + transport | **merged** in ours: `connectionType` is one of `usb | network | simulator | emulator` (`device.model.ts:19`), so "emulator over USB" cannot be expressed. The reference shows two fields |
| host display name / avatar | `machineId` only on the device; host display name lives in `hosts` |
| installed apps with icons | `GET /api/devices/overview` → `installed[]` with `project`, version (`backend/src/modules/devices/device-overview.service.ts:27-37`). **No app icons** stored anywhere |
| last N run outcomes | same endpoint, `runHealth` |
| app setup state per device | **missing** (see 14-app-setup-rows.md) |

## Copy

- Counts with plural/singular: `1 app`, `3 apps`, `last 1 run`, `last 5 runs`.
- Uppercase for the kind line and the secondary button only.

## Our status — Present, different emphasis

Evidence: `frontend/src/features/devices/pages/DevicesPage.tsx:98-245`.

| Piece | Status |
|---|---|
| Name, status badge, OS, model, connection | Present (`:122-166`), name links to the viewer |
| Host | Present as raw `machineId` in the footer (`:202-205`), no display name/avatar |
| Installed apps | Present as text "project version, … +N" (`:171-183`), no icons |
| Run dots | Present, linked to each run, last 10, failure % (`features/devices/components/RunHealthStrip.tsx:9-30` in file; "No finished runs yet" when none) — richer than the reference |
| Device health (battery, temp, storage) | Present (`HealthLine`, `:78`), not in the reference |
| Appium latency | Present (`:186-197`), not in the reference |
| Capabilities button on the card | Missing on the card; capabilities live on the viewer (`features/devices/components/AppiumCapabilities.tsx`) |
| View live | Present as **secondary** button, hidden for offline (`:216-232`) |
| State-coloured left bar | Not checked in CSS — verify `DevicesPage.module.css` |
| Setup-failed signal | Missing (no data) |

## Research

- Card grids for device pickers: BrowserStack / Sauce Labs device pickers lead with model + OS and a single primary action; flakiness indicators like ours are rarer — a differentiator.
- Run-outcome dots: GitHub Actions and Buildkite show recent build status as small coloured squares/dots with tooltips — always with a text alternative.
- Accessibility:
  - Dots need text: our `aria-label="Run failed 3h ago"` per dot (`RunHealthStrip.tsx`) is right; the reference shows no text alternative.
  - Card as a whole should not be one giant link containing other links/buttons (nested interactive content). Ours uses a labelled "View live" action and a name link — correct.
  - Truncated names need the full name in `title` and the accessible name.
  - Left colour bar must be backed by the status badge text (ours has `StatusBadge`).

## Realistic build plan

| # | Ticket | Size | Dependencies / risks |
|---|---|---|---|
| 1 | Frontend: host display name (from `useHosts`) instead of raw `machineId`; keep id in `title` | S | `useHosts` already loaded on the page (`DevicesPage.tsx:264`) |
| 2 | Frontend: make "View live" the primary button on available cards | S | Visual only |
| 3 | Frontend: "Capabilities" secondary action on the card opening the existing `AppiumCapabilities` in a dialog | S | Reuse component |
| 4 | Backend + agent: app icon per installed build — extract the launcher icon at build ingest (APK: `aapt2 dump badging` gives the icon path; IPA: `CFBundleIcons`), store a small PNG with the build | L | Parsing on the hub needs aapt2/unzip tooling; failure must degrade to a letter tile. The reference's own "badging parse failed" (191757) shows this step does fail |
| 5 | Frontend: app icons (or letter tiles) + "N apps" on the card | S | After #4; letter tiles can ship first |
| 6 | Schema: split `connectionType` into `kind` (real/emulator/simulator) + `transport` (usb/network/local) | M | Touches agent discovery, sync payload, filters, tests; migrate existing rows. Only worth it if users ask "emulator vs real" — they do in the reference |
| 7 | Card warning line when any app's setup failed on this device | M | Needs 14-app-setup-rows.md data first |
| 8 | Tests: name truncation keeps full name accessible; host display name fallback to machineId | S | — |

## Acceptance checks

- A card for a device on host H shows H's display name; with no host record it shows the `machineId`.
- An available card's primary (filled) button is "View live"; an offline card shows no View live action.
- A device with 1 finished run shows exactly one dot and "Last 1"; with none it shows "No finished runs yet".
- A device whose last app setup failed shows a warning line on its card naming the count of failed apps.
- With a 40-character name the card does not grow wider; the full name is in the link's accessible name.
