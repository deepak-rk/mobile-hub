# 17 — Console and Recent runs tabs (not opened in the photos)

Photos: tab labels visible in 191752, 191755, 191757, 191804, 191806. **Neither tab was opened in any photo.** Everything below about their content is INFERRED from the label and from how the rest of the reference works.

## Purpose (inferred)

- **Console**: stream the device log (Android logcat; iOS syslog) while watching the screen.
- **Recent runs**: the runs that used this device, newest first, with outcome — the expanded form of the five dots on the card.

## Anatomy

SEEN: two text tabs, inactive style (regular weight, dimmer white), last two of five in the strip. Nothing else is known.

## States and variants

All INFERRED. Console: connecting, streaming, paused, filtered, device offline. Recent runs: none, list, loading.

## Interactions

INFERRED: Console probably has a filter (tag/level) and pause; Recent runs rows link to run detail.

## Data it needs

- Console: a read-only, capped, streaming device job (`adb logcat -v time`, `xcrun simctl spawn <udid> log stream`), masked for secrets, rate-limited.
- Recent runs: runs by `{machineId, deviceUdid}` — we store this (`runHealth` in `backend/src/modules/devices/device-overview.service.ts`; analytics device history `frontend/src/features/analytics/pages/AnalyticsPage.tsx:249` links `?tab=history&deviceUdid=`).

## Copy

Unknown.

## Our status

| Tab | Status | Evidence |
|---|---|---|
| Console | **Missing** | no logcat anywhere in `backend/src` or `frontend/src` (grep); accountability page 8 row = G; plan §11.1 item 1 |
| Recent runs | **Partial** | last 10 runs as dots on the card (`features/devices/components/RunHealthStrip.tsx`); per-device history exists on Analytics (`AnalyticsPage.tsx:249`); nothing on the viewer |

## Research

- Logcat formats and filtering: https://developer.android.com/tools/logcat . Android Studio's Logcat (package filter, level, search) is the reference UX.
- Log streaming over WebSocket: our install and run streams already use `useResilientWebSocket` (`frontend/src/features/execution/api/useRunStream.ts:88`) — reuse.
- Accessibility: a live log must **not** be an `aria-live` region (it would flood screen readers); offer pause, and keep the scroll position when the user scrolls up (no auto-jump). Respect reduced motion for auto-scroll animation.
- Secrets: device logs often contain tokens; mask with the same rules as agent logs (plan §11.2 item 5) before they leave the host.

## Realistic build plan

| # | Ticket | Size | Notes / risks |
|---|---|---|---|
| 1 | Recent runs tab: list of the last 20 runs on this device (status, suite, when, duration, link) from an existing query (extend overview or execution list with `machineId`+`deviceUdid` filter) | S | Check the execution list route's filters first |
| 2 | Agent: `logcat_stream` job — spawn `adb -s <udid> logcat -v time -T 500`, push lines over the agent socket, hard caps (lines/s, total bytes, max duration 15 min), masking | L | New long-lived job type; must stop when the viewer leaves; one stream per device fanned out to N viewers (same lesson as video capture) |
| 3 | Hub: relay with fan-out, per-viewer backpressure | M | Mirror the streaming module's shared-capture design |
| 4 | Frontend: Console tab — virtualised list, level filter, text filter, pause, "N lines dropped" notice | M | No new dependency if possible |
| 5 | iOS simulator: `simctl spawn log stream` | M | Later |
| 6 | Tests: caps enforced; masking; stream stops on last viewer leaving | M | — |

## Acceptance checks

- Recent runs shows the device's last runs with status in text and links to each run.
- Opening Console on an online Android device shows new log lines within 2 s; closing the last viewer stops the agent process within 10 s.
- A line containing a configured secret pattern is masked before it reaches the browser.
- When the rate cap is hit, the tab says how many lines were dropped.
