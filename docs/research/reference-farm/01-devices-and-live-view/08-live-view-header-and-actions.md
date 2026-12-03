# 08 — Live View header and action bar

Photos: 191752, 191755, 191757 (header visible); 191804, 191806 (scrolled away — the page header is **not** sticky, only the app shell is).

## Purpose

Identify the device being viewed, show its state and platform at a glance, say how the screen is being delivered, and offer the few device actions people reach for: reboot, screenshot, install a build.

## Anatomy (left to right)

1. **Back** — outlined button, chevron-left + `Back`, small. Goes to the device list.
2. **Title** — `Live View`, ~26px bold white.
3. **Device name** — regular weight, ~18px, white, same baseline.
4. **Status pill** — `● ONLINE`: dark green fill, green 1px outline, green dot + uppercase letter-spaced green text.
5. **Platform pill** — `ANDROID 17`: **blue outline**, transparent fill, uppercase blue text, letter-spaced. OS and version in one pill.
6. **Kind word** — `EMULATOR`: uppercase, letter-spaced, light grey, **no pill**.
7. *(gap)*
8. **Stream mode label** — `● Direct stream · no Appium`: green dot, white text, slightly italic/condensed. Tells the user the picture does not come through an Appium session.
9. **Reboot** — outline button, circular-arrow icon + `Reboot`, with a **NEW** corner badge.
10. **Screenshot** — outline button, camera icon + `Screenshot`, **NEW** corner badge.
11. **Install build** — **solid blue** primary, download icon + `Install build`. Rightmost.

## States and variants

| State | Look | Source |
|---|---|---|
| Online emulator | ONLINE green, EMULATOR word | SEEN |
| Offline / in use / real device | INFERRED other pill colours; kind word changes | INFERRED |
| Stream mode via Appium | INFERRED alternative label ("via Appium") | INFERRED — the phrase "no Appium" implies the other mode exists |
| Actions disabled (offline / held by someone else) | not seen | INFERRED |
| Reboot confirm / progress | not seen | INFERRED |

Grains:
- Status (ONLINE) uses a filled pill, platform uses an outline pill, kind uses no pill — three levels of emphasis for three facts, in decreasing importance.
- The stream-mode label is phrased as **what it is not** ("no Appium") — useful to a test author who wonders whether watching the screen interferes with a session.
- No lock / claim control is visible anywhere in the header. Actions appear available without claiming (inferred; cannot confirm).

## Interactions

- Back: navigate to `/devices` (inferred keeps filters? unknown).
- Reboot / Screenshot / Install build: device jobs; feedback not visible.
- Install build: inferred dialog to pick a build.

## Data it needs

- `devices`: name, platform, osVersion, status, connection kind.
- Stream session: protocol/source in use (`backend/src/modules/streaming/streaming.service.ts:60` — `protocol` per capture; capture sources under `streaming/sources`).
- Device jobs (`backend/src/modules/device-jobs/`) for reboot/screenshot; install runs (`backend/src/modules/device-installs` / `frontend/src/features/device-installs`).

## Copy

- `Direct stream · no Appium` — mode · consequence.
- Verb-first button labels.

## Our status — Partial

| Piece | Status | Evidence |
|---|---|---|
| Header with name, UDID subtitle, Back | Present ("Back to devices", ghost) | `frontend/src/features/devices/pages/DeviceViewerPage.tsx:39-52` |
| Status | Present, in the Details card, not the header | `DeviceViewerPage.tsx:93` |
| Platform + version | Present in Details | `:100-103` |
| Stream state banner | Present ("Live", "Connecting…", "Reconnecting…", …) and protocol switch MJPEG / experimental | `components/DeviceStream.tsx:13-21`, `:222-231` |
| Stream **mode** label (direct vs via Appium) | Missing | — |
| Reboot, Screenshot | Present but **only for the lock holder**, inside a Control card (reboot has a confirm dialog) | `components/RemoteControls.tsx:61-67`, `:183-195`; gated by `canControl` (`DeviceViewerPage.tsx:35`, `:64`) |
| Install build from the viewer | **Missing** — the install dialog is opened only from Builds | `features/builds/components/BuildDetailDialog.tsx:8` is the only importer of `InstallDialog` |
| Stop stream | Present | `DeviceViewerPage.tsx:44` |

## Research

- Page header pattern: title + key status + primary action at the right (GitHub repo header, Grafana dashboard header).
- Destructive action (Reboot) confirm: our confirm dialog is right; the reference shows no evidence of one.
- Accessibility:
  - Status pills: text carries the state; dot decorative.
  - Icon + text buttons (fine). If collapsed to icons at narrow widths, keep `aria-label`.
  - Async results of Reboot/Screenshot announced with `role="status"`.

## Realistic build plan

| # | Ticket | Size | Notes / risks |
|---|---|---|---|
| 1 | Frontend: move status / platform+version / kind into the page header as pills; keep Details for the rest | S | Visual only |
| 2 | Frontend: "Install build" in the viewer header opening `InstallDialog` pre-filtered to this device's platform and preselected to this device | M | `InstallDialog` currently starts from a build; needs a "start from device" mode (pick build list). Respect operator/admin role |
| 3 | Frontend: stream mode label from the stream hook's protocol/source ("Direct · MJPEG" / "Direct · H.264 (experimental)") | S | Only claim "no Appium" if true for the capture source in use — check `streaming/sources` per platform before wording |
| 4 | Decide: should Reboot/Screenshot be available without holding the lock? Screenshot is read-only → allow for operators; Reboot stays behind the lock | S (decision) + S | Changing gates touches `canControl` and backend device-job auth — check `device-jobs.routes.ts` |
| 5 | Tests: Install build button hidden for viewers; screenshot allowed without lock if decided | S | — |

## Acceptance checks

- The viewer header shows the device's state, platform+version and kind as text.
- An operator can open the install dialog from the viewer with this device already selected; a viewer-role user does not see the button.
- The stream label names the protocol actually in use and changes when the user switches protocol.
- Reboot always asks for confirmation and reports its result in a polite status message.
