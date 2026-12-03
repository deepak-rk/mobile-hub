# 04 — Day picker with per-day status dots

Photos: 192306, 192309 (close-up), 192312 (close-up), 192356, 192405, 192424 (Capacity, no dots).

## Purpose
Picks which of the next 7 days the grid (06) and capacity bars (10) show. Each day shows at a glance whether that day is clear, so the user can jump straight to a bad day.

## Anatomy
1. **Container.** A rounded pill-group with a slightly lighter fill, top-right of the grid card, on the same row as the device search (06).
2. **Seven day cells**, starting **today** (Thu Dec 03 … Wed Dec 09). Each cell has two lines: the weekday in bold title case ("Thu") and the date below it, smaller ("Dec 03").
3. **Selected cell.** Darker navy tile with brighter text (SEEN: Thu).
4. **Status dot.** A small filled circle at the top-right corner of each cell, overlapping the weekday text. In 192309 and 192312 Thu, Fri and Sat are clearly **green**. Sun to Wed look paler (whitish-green) in 192312. It is uncertain whether this is glare, or a second state such as "computed with fewer samples" or "beyond the data window". Treat it as unclear, not as a designed state.
5. **Capacity mode** shows the same picker **without dots** (SEEN 192424), because there the day is a filter, not a verdict.

## States and variants
| State | Look | Seen? |
|---|---|---|
| Day clear | green dot | SEEN |
| Day selected | dark tile | SEEN |
| Day with clash | red dot **plus** a count badge ("2") or a ✕ glyph; colour alone is not enough | INFERRED (owner's red state) |
| Day tail-risk only | amber half-filled dot (◐) | INFERRED (proposal) |
| Day with no fires (cadence skips it, e.g. weekdays-only) | hollow grey ring, label "no run" in the tooltip | INFERRED |
| Day not checkable (missing data) | grey "?" dot | INFERRED |
| Capacity mode | no dots | SEEN 192424 |

## Interactions
- Click or Enter selects the day, and the grid timeline header updates ("Thu · Dec 03 <zone>", 06).
- Keyboard: treat as a single-select tablist or radio group (arrow keys move, Home/End).
- Tooltip per day: "Tue Dec 08: 13:40 clashes on 2 devices; 22:40 clear".
- When the verdict turns red, there is no auto-jump. Offer "Go to Tue →" in the banner (03).

## Data it needs
- From the engine (13): `perDay[{ date, fires[{at, status, clashingDevices}] }]` in the schedule's zone.
- Days are calendar days in the **schedule's zone**, not the viewer's browser zone. Show the zone in the grid header (SEEN).

## Copy
- "Thu" / "Dec 03". Accessible name: "Thursday 3 December, clear" or "Tuesday 8 December, 2 clashes".

## Our status
**Missing.** No 7-day view of a schedule exists. `upcomingFires` (`backend/src/modules/schedules/cadence.ts:169-177`) can list fires but nothing groups them per day.

## Research
- APG Tabs (for the day switcher): https://www.w3.org/WAI/ARIA/apg/patterns/tabs/
- WCAG 1.4.1: the dot colour must be backed by shape or text (✓ / ✕ / ◐, or a count). https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html
- Small dots (about 6 px) do not meet 3:1 non-text contrast reliably on a light tile. Use 8 px or more and give the dot a dark outline.

## Realistic build plan
| # | Ticket | Size | Depends | Risk |
|---|---|---|---|---|
| F1 | `DayPicker` (7 cells, zone-aware labels, status glyph + colour, optional `showStatus=false` for Capacity) | S | 13 perDay | Zone date maths in the browser (use `Intl`, as `cadence.ts` does) |
| T1 | Test: DST transition week renders 7 distinct days; a weekdays-only cadence shows "no run" on Sat/Sun | S | F1 | — |

## Acceptance checks
- The first cell is today **in the schedule's zone**, even when the browser is in another zone where it is already tomorrow.
- A day with a clash shows a red dot with a ✕ or a count, and its accessible name includes "clash".
- Capacity mode shows the same 7 days with no status glyphs.
