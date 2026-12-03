# 03 — Verdict banner (clear vs conflict)

Photos: 192306, 192312 (close-up), 192356, 192405, 192419 (close-up), 192421. Every photo shows the **clear** state. The **red conflict state is described by the owner** and is designed below as INFERRED (from owner).

## Purpose
This is the single answer to "will this plan collide with anything in the next 7 days?". It is the loudest element on the page, so a clash cannot be missed. It updates live while the user drags or steps a fire, so the effect of each move shows immediately.

## Anatomy (clear state, SEEN)
1. **Card.** Top-right of the facts header (02), about 1/4 of the modal width. Rounded about 12 px, **2 px bright-green border**, fill a **teal-to-green gradient** (darker teal at left, lighter green-teal at right). It is the only saturated large surface on the screen, which is why it draws the eye.
2. **Big count.** A huge "**0**" (about 3× the title size, bold, green-white). Next to it a small green "**/6**" that sits lower. The format is *devices with a clash / devices picked*. So **0 is good** and a higher number is worse.
3. **Headline.** Bold white: "**All 6 devices free on 7 of 7 days**".
4. **Sub-line.** Regular white, slightly smaller: "At 13:40, 22:40 even through p90 (89 min)." After a drag it reads "At 09:45, 22:45 even through p90 (89 min)." (SEEN 192356). So the sub-line names the **proposed** times, the duration used for the check (**p90**, not p50), and that duration's minutes.
5. There is no icon in the clear state (no check mark is visible). The meaning rests on colour plus the words "free" and "0".

## States and variants
| # | State | Count | Headline | Sub-line | Colour / emphasis | Source |
|---|---|---|---|---|---|---|
| 1 | **Clear** | `0/6` | "All 6 devices free on 7 of 7 days" | "At 09:45, 22:45 even through p90 (89 min)." | green border, teal-green gradient | **SEEN** |
| 2 | **Conflict** | `3/6` in red | "3 of 6 devices clash on 4 of 7 days" | "Worst: Tue Dec 08 at 13:40, a device stays busy with another schedule until 14:22 (p90). Clear on Thu, Fri, Mon." | **red** border (2 px), dark-red to red gradient, white text, a ⚠ icon before the headline | INFERRED (owner) |
| 2a | Conflict, action row | — | — | Third line: "**Show 2 fixes →**" link (moves focus to the first suggestion card, 07) and "**Go to Tue →**" (selects that day in the grid, 04/06) | underline links, white | INFERRED (proposal) |
| 3 | **Tail risk** (optional, owner to decide) | `2/6` in amber | "Starts clean, but 2 devices may still be busy on 3 of 7 days" | "Free through p50 (30 min); overlaps after ~52 min on Tue, Fri, Sun." | amber border, dark-amber fill, ◐ icon | INFERRED (proposal; the owner described two states, so this could fold into red) |
| 4 | No duration measured | `–/6` | "Not measured yet: checked with a 30 min estimate" | "The check firms up after 5 finished runs." | neutral slate border, no gradient, ⓘ icon | INFERRED (lesson 53: no measurement is not 0) |
| 5 | Checking | spinner in place of the count | "Checking 7 days…" | — | neutral; keep the previous colour dimmed during a drag so it does not flash | INFERRED |
| 6 | Can't check | `?/6` | "Couldn't check for clashes" | "Apply is still checked by the server." + Retry | neutral with a red-outline icon | INFERRED |
| 7 | Nothing picked | `0/0` | "Pick at least one device" | — | neutral | INFERRED |
| 8 | Some devices unknown | normal state + a fourth line | e.g. clear, plus "1 device offline, not checked" | | the extra line in amber text | INFERRED |

### Conflict state in detail (owner's request)
- **What counts as a clash.** For each picked device and each fire of this schedule in the 7-day horizon, take the half-open interval `[fire, fire + p90)`. It clashes if it intersects any other booking on the **same `(machineId, udid)`**: another enabled schedule's fire through *its* p90, a run that is still going, or (later) a reservation or host drain. Touching ends (back-to-back) are **not** a clash. Engine: see 13.
- **The numerator** ("3/6") is the number of picked devices with at least one clash anywhere in the horizon. The denominator is the number of devices picked.
- **Days** ("on 4 of 7 days") are the calendar days in the **schedule's time zone** on which at least one fire clashes. A fire belongs to the day it *starts*, so a 22:40 fire that overruns past midnight counts on its start day.
- **Worst clash** is the one with the longest overlap. Ties go to the earliest. Show day, fire time, the other booking's name **only if the viewer can see that schedule** (else "another schedule"), and when it ends at p90.
- **"Clear on …"** lists the days that are clear so the user sees the pattern (for example only weekends clash). If 5 or more days clash, write "Clear on 2 days" instead.
- **Every other region turns red in step:** day-picker dots for clashing days (04); red overlap hatching on the device rows (06); the forecast day cards get "CLASH" pills (11); suggestion cards appear (07); the footer gets a red reason (12).
- **Apply in the red state.** The backend already refuses clashes with a 409 (`schedules.service.ts:55-70`). So in red the Apply button is **disabled**, with the reason "Resolve 3 clashes to apply" next to it. A disabled button with no reason is a known usability trap. In the tail-risk state Apply is allowed and shows a one-line warning.

### Why it catches the eye (and stays accessible)
- Size: the biggest numeral on the page. Position: top-right, the first place the eye lands after the title. The saturated fill contrasts with a navy UI.
- **Colour is never the only signal (WCAG 1.4.1):** the count changes (0 → 3), the headline changes ("free" → "clash"), and an icon appears (⚠). The border could also turn dashed or double in red, a shape change that holds in greyscale.
- Red/green colour-blind users (about 8% of men) cannot tell #2e7d32 from #c62828 by hue alone. Use a red that is clearly darker or lighter than the green and keep the icon. Okabe-Ito vermillion (#D55E00) against bluish-green (#009E73) is a safe pair.
- Text on the gradient must reach 4.5:1 across the whole gradient. Check at the lightest end. The border must reach 3:1 against the navy (WCAG 1.4.11).
- No pulsing or flashing. At most one 200 ms colour cross-fade on a state change, none under `prefers-reduced-motion`.

## Interactions
- Live recompute while the user drags or steps (SEEN 192356: the times in the sub-line follow the proposal). Compute client-side each frame on cached bookings. Announce to screen readers only when the **state category** changes (clear ↔ conflict ↔ tail), and once per drop, not per pixel.
- Clicking the banner in red selects the worst clash's day and scrolls the device row into view (INFERRED).
- Refresh bookings every 60 s while the modal is open and when the tab regains focus, because other people edit schedules too. If the verdict flips without a user action, say so ("Changed: another schedule was added at 13:30").

## Data it needs
- Picked devices `(machineId, udid)`, proposed fire times, schedule time zone, own p90 (02).
- Bookings per device for `[now, now+7d+p90)`: other enabled schedules' fires (`upcomingFires`, `cadence.ts:169`) with each one's own p90; active and queued runs (`executionruns` status, `deviceUdid`, `machineId`); device online state (`devices.status`).
- Visibility of other schedules' names (RBAC; we have roles `operator`/`admin`, `schedules.routes.ts:37`).
- **Missing:** per-schedule p90; multi-device and multi-time schedules; interval-overlap logic (today's guard compares **start times only**, within 30 min, `CONFLICT_WINDOW_MS`, `schedules.service.ts:15`, and `closestClash`, `cadence.ts:180-191`).

## Copy
- Clear: "All {n} devices free on {d} of {D} days" / "At {times} even through p90 ({p90} min)."
- Conflict: "{k} of {n} devices clash on {d} of {D} days" / "Worst: {Day Mon DD} at {HH:MM}, {device} stays busy with {other} until {HH:MM} (p90)." / "Clear on {days}."
- Write "clash" (the word users see elsewhere), not "conflict detected". Use 24-hour times in monospace.

## Our status
**Missing.** The only signal today is a 409 `SCHEDULE_CONFLICT` with a sentence (`schedules.service.ts:29-37`), rendered as a red `role="alert"` box in `ScheduleDialog.tsx:121-123`. That check:
- looks at one device only;
- compares **start times** within 30 min, so a 90-min run starting 31 min after another passes;
- ignores durations, running runs and ad-hoc work;
- returns no structured data the UI could draw.

## Research
- WCAG 2.2 SC 1.4.1 Use of Color: https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html
- SC 1.4.11 Non-text Contrast (border, icon): https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html
- SC 4.1.3 Status Messages: verdict changes go in a `role="status"` (polite) region, not `role="alert"`, which interrupts. https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html
- Okabe & Ito colour-universal-design palette: https://jfly.uni-koeln.de/color/
- Outlook's Scheduling Assistant marks attendee conflicts per row and gives a summary of who is free. It shows the same "summary + per-row evidence" split. https://support.microsoft.com/office/use-the-scheduling-assistant-and-room-finder-for-meetings-in-outlook-2e00ac07-cef1-47c8-9b99-77372434d3fa
- Interval overlap test for half-open intervals: `a.start < b.end && b.start < a.end`.

## Realistic build plan
| # | Ticket | Size | Depends | Risk |
|---|---|---|---|---|
| B1 | Engine `evaluate(plan, bookings, tz)` → `{ clashingDevices, clashDays[], worst, tailOnly, perFire[] }`. Pure, unit-tested (see 13) | M | 13 | DST days, fires crossing midnight |
| B2 | Replace the start-time 30-min guard with the same engine on save. Return a **structured 409** (`clashes: [{machineId, udid, at, otherScheduleId, overlapMs}]`) | M | B1, 02-B2 | Behaviour change: schedules that passed before may now be refused. Needs a migration note and a PR note on the public route |
| B3 | `GET /api/schedules/:id/assistant?days=7` → facts + bookings for the visible devices | M | B1 | Payload size (29 devices × 7 days). Return intervals, not buckets |
| F1 | `VerdictBanner` with the 8 states, `role="status"`, icon + text + colour, reduced-motion | S | B1 | Gradient contrast |
| F2 | Wire the red state to the day picker, grid, forecast, suggestions and footer through the shared derived state | S | F1, 01-F2 | — |
| T1 | Tests: clear, hard clash, tail-only, back-to-back (no clash), midnight crossing, DST change day, no-history fallback | M | B1 | — |

## Acceptance checks
- With another schedule on the same device at 14:00 (p90 60 min) and ours at 13:40 (p90 89 min), the banner shows `1/1`, red, "1 of 1 devices clash on 7 of 7 days", and the worst line names Thu 13:40.
- Moving ours to 15:00 turns it green in the same frame. The screen-reader region announces "All 1 devices free…" exactly once after the drop.
- Back-to-back (ours ends 14:00, theirs starts 14:00) is green.
- A fire at 22:40 with p90 89 min clashing at 00:05 next day counts on the 22:40 fire's day.
- In greyscale (CSS `filter: grayscale(1)`) a tester can still tell clear from clash by the icon and the text.
- Apply is disabled in red and shows the reason text. The server returns a structured 409 if the UI is bypassed.
- With 0 finished runs, the banner shows the "not measured yet" state and never claims "even through p90".
