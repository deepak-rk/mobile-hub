# 12 — Live View tabs strip and the Appium capabilities tab

Photos: 191752 (capabilities tab active); tab strip also in 191755, 191757, 191804, 191806.

## Purpose

- Tab strip: keep five device detail views (capabilities, installed apps, app setup, console, recent runs) in one place under the connection panel.
- Capabilities: give a test author the exact JSON to paste into their own Appium config for this device.

## Anatomy

### Tab strip
1. Bordered panel; tabs in a row at its top: `Appium capabilities · Installed apps · App setup · Console · Recent runs`.
2. Sentence case, ~15px. **Active**: bold white + **blue underline** (~2px, text width). Inactive: regular, slightly dimmer white.
3. A hairline under the whole strip.

### Capabilities tab
4. **Code block** — darker inset panel, rounded, monospace ~13px, pretty-printed JSON with 2-space indent.
5. Syntax colours: keys and strings light (white/blue-white), **numbers in yellow** (`240`), booleans white.
6. Keys shown, in order: `platformName`, `platformVersion`, `appium:automationName` (`UiAutomator2`), `appium:deviceName`, `appium:udid`, `appium:noReset` (`true`), `appium:newCommandTimeout` (`240`).
7. **Copy icon** (two-squares glyph, no label) at the block's top-right corner, inside the block.

## States and variants

| State | Look | Source |
|---|---|---|
| Android emulator | as above | SEEN |
| iOS | INFERRED XCUITest + iOS keys |
| Copied | not seen |

Grains:
- `platformVersion` is **not** prefixed with `appium:` while the others are — mixed. In Appium 2 only W3C standard caps (`platformName`, `browserName`, …) go unprefixed; `platformVersion` should be `appium:platformVersion`. Ours prefixes it correctly.
- `noReset: true` and `newCommandTimeout: 240` are opinionated defaults the lab hands out — saves a common first-run mistake (sessions killed after 60 s idle).
- No server URL in the block: the user still has to know where Appium for this device listens.

## Interactions

- Tab switch by click; keyboard unknown.
- Copy → clipboard; no visible feedback in the photo.

## Data it needs

`platform`, `osVersion`, `name`, `udid`; lab defaults for `noReset`, `newCommandTimeout`; Appium endpoint (`devices.appiumPort`, `remoteAppium {host, port}` — `device.model.ts:24`, `:38`).

## Copy

Code only.

## Our status — Partial

- `frontend/src/features/devices/components/AppiumCapabilities.tsx:15-24` builds `platformName`, `appium:deviceName`, `appium:udid`, `appium:platformVersion`, `appium:automationName`; Copy button with "Copied" (`:30-44`). Rendered as a card at the bottom of the viewer's left column (`DeviceViewerPage.tsx:86`), not in tabs.
- Missing vs reference: `noReset`, `newCommandTimeout`; syntax colours; the Appium server URL (neither has it).
- The component's comment says mobile-hub "doesn't run Appium sessions itself" (`AppiumCapabilities.tsx:10-12`) — likely stale now that `backend/src/agent/appium-runner.ts` exists; check before relying on it.
- **No tab strip** on our viewer: sections are stacked cards (`DeviceViewerPage.tsx:56-150`).

## Research

- Appium capabilities and the `appium:` vendor prefix: https://appium.io/docs/en/latest/guides/caps/ . `newCommandTimeout` default 60 s; `noReset` semantics in the UiAutomator2 driver docs: https://github.com/appium/appium-uiautomator2-driver#capabilities .
- Tabs: APG Tabs pattern — `role="tablist"`, arrow keys move between tabs, Tab moves into the panel, `aria-selected`, `aria-controls`: https://www.w3.org/WAI/ARIA/apg/patterns/tabs/ . Keep the active tab in the URL (`?tab=apps`) so a link opens the right view.
- Syntax colours must still meet 4.5:1 on the code background; copy announces "Copied".

## Realistic build plan

| # | Ticket | Size | Notes / risks |
|---|---|---|---|
| 1 | Frontend: tab strip on the viewer — Capabilities · Installed apps · App setup · Console · Recent runs; URL-synced; APG keyboard | M | Check whether `react-design-kit` has Tabs; don't hand-roll if it does. Console/App setup tabs can show honest "not built yet" until their tickets land — or be omitted until then (prefer omitting) |
| 2 | Frontend: add `appium:noReset` and `appium:newCommandTimeout` from config defaults | S | Put defaults in `mobilehub.org.yaml` under the existing Appium block, not hard-coded |
| 3 | Frontend: show the Appium server URL for this device when known (`remoteAppium` or host + `appiumPort`) | S | Only when it is reachable from the user's network — else say so |
| 4 | Frontend: light JSON highlighting (keys / strings / numbers / booleans) without a new dependency | S | ~20 lines; no syntax-highlighting library |
| 5 | Tests: tab keyboard nav; JSON parse of the copied text equals the shown object | S | — |

## Acceptance checks

- Arrow keys move between viewer tabs; the active tab is in the URL and survives reload.
- The copied capabilities parse as JSON and include `appium:newCommandTimeout` with the configured value.
- Every non-standard key is prefixed `appium:`.
- Highlight colours meet 4.5:1 in both themes.
