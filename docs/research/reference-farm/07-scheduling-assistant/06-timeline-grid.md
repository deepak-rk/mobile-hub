# 06 — Timeline grid (Grid mode, "drag & fix")

Photos: 192306, 192309, 192312, 192356, 192405, 192411.

## Purpose
This view is the evidence behind the verdict. For the selected day it shows every candidate device as a row on a 24-hour axis: its existing bookings (with their likely overrun), this schedule's proposed placement, and the draggable fire blocks. The user can see *why* a time is clear or clashing and fix it by dragging.

## Anatomy (top to bottom, left to right)
1. **Toolbar row.**
   - "Search devices…" input: dark fill, rounded, placeholder only.
   - Counter "**6 picked · 29 shown**" in regular white.
   - Day picker (04) at the right.
2. **Steppers band** (05).
3. **Axis header row.** The left cell holds "**Thu · Dec 03**" in bold, then the zone name in regular weight. The axis starts at "0" and labels every 2 h: "02, 04 … 22", two digits, monospace, white. Minor ticks mark the hours between.
   **No "now" line is drawn**, although the photos were taken at about 19:24 on the shown day (the menu-bar clock reads 7:24 PM in 192421). This is a gap.
4. **"All devices" lane** (top, separated by a rule).
   - Left: "**All devices 6 picked**" in bold, and below it an Android glyph "3/3" and an Apple glyph "3/3".
   - Right: light-cyan rounded bars with no hatching. They appear to be the **merged busy time of the picked devices** (01:00-03:30, 04:00-06:30, 08:00-09:30, 16:00-17:30, 20:00-21:30). This reading is INFERRED.
   - **The fire blocks** are this schedule's runs: larger, light-cyan fill, a **thick bright-blue border**, a slight glow, and the label `⁝⁝13:40⁝⁝` in monospace with grip dots on both sides (the dots signal "draggable"). The block width ≈ the p90 duration. The 22:40 block is clipped at the right edge (it runs past midnight).
   - **"saved" marker** (SEEN only after a move, 192356/192405): a **dashed vertical white line** at the saved time with a small "saved" label at its top. One appears at 13:40 and one at 22:40. It is absent when the proposal equals the saved time (192306).
5. **Host group header.** Slightly lighter strip, a **green dot** and the host name in bold. At the right, muted: "**8 devices · 21% booked**". Several groups follow; only the first is visible without scrolling. The 29 shown = 8 + 8 + 6 + 7 across 4 hosts, which matches Capacity (10).
6. **Device rows** (about 60 px tall):
   1. **Pick checkbox.** White square; when checked, blue fill with a white tick (SEEN on 2 rows in the first group).
   2. **Device name** in bold white.
   3. **Affinity badge:** a light-blue filled pill, `★ <VARIANT> ×85`, upper case, letter-spaced, monospace-like. It names the variant this device has run most and how many times ("×85" = 85 recent runs of that variant here). The badges are mixed: different rows show different variants.
   4. Sub-line: a platform glyph (green Android / white Apple), then "Android 17 · EMULATOR" or "iOS 26.1 · SIMULATOR". The OS version is in title case and the device kind in upper case.
   5. **Availability pill** at the right of the label column: "**AVAILABLE**", green fill, darker green border, dark-green upper-case letter-spaced text. Every row in the photos is AVAILABLE.
   6. **Booking blocks** in the timeline: a **solid blue head** (start → p50) followed by a **yellow/black diagonal-hatched tail** (p50 → p90). These are *other* work already booked on the device. The hatching means "might still be running".
   7. **Proposed outlines** (on picked rows only): dark-blue fill with a **dashed light-blue border**, at the proposed fire, about p90 wide. SEEN on the 2 picked rows at 13:40 and 22:40, and after the drag at 09:45.
7. **Grid lines.** Faint vertical line every hour, horizontal separators between rows.
8. **Drag tooltip** (192356, 192405): a dark-grey rectangle under the cursor, small white text: "**Drag to move this run · Shift+drag moves all ·** 09:45 – 11:14 (p90)". The end time is start + p90. The cursor is a grab hand.

## States and variants
| State | Look | Seen? |
|---|---|---|
| Idle, proposal = saved | fire blocks at the saved times, no saved marker | SEEN 192306 |
| Dragging / moved | block at the new time, dashed "saved" line at the old one, tooltip | SEEN 192356, 192405 |
| Row picked | blue checkbox + dashed proposed outline | SEEN |
| Row not picked | empty checkbox, no outline | SEEN |
| **Clash on a row** | INFERRED (owner): the overlap region of the dashed outline and a booking is drawn **solid red with a white ✕-hatch**, the outline border turns red, a ⚠ appears in the row label, and the row is sorted or highlighted. The overlap must be visible without colour (pattern + icon) | INFERRED |
| Tail-only overlap | INFERRED: overlap drawn in amber on the hatched tail only | INFERRED (proposal) |
| Device busy/offline/reserved | pill "BUSY" (amber), "OFFLINE" (grey), "RESERVED" (blue outline), "DRAINED" (host not taking schedules) | INFERRED; only AVAILABLE is seen |
| Host group unhealthy | grey or red dot instead of green | INFERRED |
| Search with no match | "No devices match '…'" row | INFERRED |
| Run past midnight | clipped at 24; the next day should show the spill at 00:00 | SEEN clipped / INFERRED spill |

## Interactions
- **Drag a fire block** horizontally (snap: 5 min, INFERRED) and the proposal updates live. **Shift+drag moves all fires** together (tooltip). With cron, the minute is shared anyway (05).
- **Checkbox** picks or unpicks a device for the proposal. NEEDS (02) and the verdict update.
- Hovering a booking (INFERRED) shows what it is: "Another schedule · 01:10-01:40 p50, to 02:20 p90". Show the name only if the viewer can see it.
- Search filters rows by name, variant, OS, host.
- Keyboard (not visible in the reference; our requirement):
  - Fire blocks are focusable; ←/→ = ±5 min, Shift+←/→ = ±60 min, Enter/Space toggles "grab"; Esc cancels the grab.
  - Rows: Tab to the checkbox.
  - The steppers (05) are the full alternative.

## Data it needs
- Devices: `devices` collection: `machineId` (`device.model.ts:60`), `udid`, `name`, `platform`, `osVersion`, `connectionType` (`emulator`/`simulator`/`usb`/`network`), `status`, `lock`.
- Host groups: `machineId` → host display name, device count.
- "% booked" for a host for the day = booked device-minutes (through p90) / (devices × 1440). **Define it in a tooltip**. The reference does not say whether it uses p50 or p90; Capacity says "(p90)".
- Affinity: count of `executionruns` by `(machineId, deviceUdid, variant)` over a window (for example 90 days). `variant` is on runs (`execution-run.model.ts:93`). Needs an aggregate and probably a cache.
- Bookings: as in 03/13.
- **Missing:** p50/p90 for *other* schedules; multi-device picks; reservations; the affinity aggregate; host drain flag.

## Copy
- Tooltip: "Drag to move this run · Shift+drag moves all · {start} – {end} (p90)".
- Counter: "{picked} picked · {shown} shown".
- Group: "{n} devices · {pct}% booked".

## Our status
**Missing.** We have no timeline component. `@tanstack/react-virtual` is already a dependency (`frontend/package.json:19`) and helps with 29+ rows. There is **no drag-and-drop library**; adding one (such as dnd-kit) needs approval. Pointer events plus keyboard handlers for one-axis dragging are about 100 lines and probably enough.

## Research
- WCAG 2.2 SC 2.5.7 Dragging Movements (single-pointer alternative required): https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html
- dnd-kit accessibility guide (keyboard sensor, live-region announcements, focus restore): https://docs.dndkit.com/guides/accessibility. Useful as a reference for *what to announce* even if we hand-roll it ("Picked up 13:40 run. Now at 09:45, clear on 7 days. Dropped.").
- APG Grid pattern if rows×time become cells (probably overkill; prefer list of rows + focusable blocks): https://www.w3.org/WAI/ARIA/apg/patterns/grid/
- Outlook Scheduling Assistant (attendee rows × time, busy blocks, a movable meeting band): https://support.microsoft.com/office/use-the-scheduling-assistant-and-room-finder-for-meetings-in-outlook-2e00ac07-cef1-47c8-9b99-77372434d3fa. Google Calendar "Find a time" (calendars side by side, one day): https://support.google.com/calendar/answer/6294878
- The hatched p50→p90 tail is a good non-colour encoding of uncertainty, so keep it. Check that the yellow hatch on blue still reads in greyscale; it does because hatching is a pattern.
- Reduced motion: no glow or animation on the dragged block under `prefers-reduced-motion`.

## Realistic build plan
| # | Ticket | Size | Depends | Risk |
|---|---|---|---|---|
| B1 | Assistant payload: devices grouped by host, per-device bookings `[start,p50End,p90End,kind,label?]` for 7 days, host % booked | M | 13, 02-B2 | Cost of computing p90 for every other schedule; cache per schedule, invalidate on run end |
| B2 | Affinity aggregate `(machineId, udid, variant) → count` (90 days), cached 1 h | S | — | Slow `$group` on big history; add index or nightly rollup |
| F1 | `Timeline` (axis, lanes, rows virtualised, booking blocks with hatched tail, proposed outline, saved marker, **now line**) | L | B1 | Rendering perf at 30+ rows × many blocks; use CSS absolute positioning, not SVG per block |
| F2 | Fire-block drag (pointer events, 5-min snap, Shift = all, tooltip) + keyboard grab/move | M | F1, 05 | Touch and pointer capture; scroll while dragging |
| F3 | Clash rendering (red overlap with ✕-hatch, ⚠ in row label, "jump to clash") | S | F1, 13 | — |
| F4 | Pick checkboxes + search + counters | S | F1 | — |
| T1 | Component tests: a moved block shows the saved marker; keyboard moves update the proposal; a clash row has an accessible "clashes" label | M | F1-F3 | — |

## Acceptance checks
- A booking with p50 30 min and p90 89 min renders a solid head of 30 min and a hatched tail of 59 min.
- After dragging 13:40 → 09:45, a dashed "saved" line remains at 13:40 and the tooltip reads "09:45 – 11:14 (p90)".
- Shift+drag of one fire moves both fires by the same offset.
- Keyboard: focus the 13:40 block, press ← 47 times (or Shift+← 4 times then ← 11 times), and the proposal reads 09:45.
- A clash region is visible in greyscale (pattern + icon) and the row's accessible name includes "clashes".
- A "now" line is drawn on today's view, and fires earlier than now are visually de-emphasised.
- 30 device rows scroll smoothly (no dropped frames while dragging on a mid-range laptop).
