# 11 — Forecast mode ("will it run?")

Photo: 192427.

## Purpose
A read-only, 7-day answer to "will each fire start clean?", comparing the **saved** plan with the **proposed** one. The plan names it the first piece to build: it is read-only and uses data we hold (`docs/reconciliation-plan-2026-11.md` §11.5 item 20).

## Anatomy
1. **Summary card** (centre, full width):
   1. "**SAVED TIME**" label (small, upper case, letter-spaced), then "**13:40 · 22:40**" in monospace, then a huge green "**100%**".
   2. A large white **→** arrow.
   3. "**PROPOSED**" label, "**09:45 · 22:45**" in monospace, huge green "**100%**".
   4. Text block, regular white: "**14 of 14 runs in the next 7 days start clean at the proposed time.**" / "None of the 6 picked devices overlaps another schedule (through p90, 89 min)."
   5. A **Proposed | Saved** segmented toggle. "Proposed" is selected, with a light-blue fill and **near-invisible light text** (a contrast bug). "Saved" is unselected, with white text.
2. **Seven day cards** in a row ("Thu Dec 03" … "Wed Dec 09"), each a rounded dark card with a bold date header. Inside, one row per fire:
   - A teal-tinted box with a green border holding the time in bold monospace ("09:45") and a **"CLEAR"** pill (upper case, letter-spaced).
   - Pill fills vary: bright green on Thu, Fri, Tue, Wed; **white with dark text** on Sat, Sun, Mon. It is unclear whether this is a deliberate second state (for example "clear, low confidence") or glare. Uncertain; do not copy without a defined meaning.
3. **Past fires are counted.** At the photo time (about 19:24 Thu), the Thu 09:45 fire is already in the past, yet it is listed as CLEAR and counted in "14 of 14". The horizon should start at *now* (or at the first fire after Apply), or past fires should be marked "past", not "clear".

## States and variants
| State | Look | Seen? |
|---|---|---|
| All clear | 100% green, all CLEAR pills | SEEN |
| Proposed view | toggle on Proposed; cards show proposed times | SEEN |
| Saved view | INFERRED: cards show saved times and scores |
| **Some clashes** | INFERRED (owner): the percentage turns red or amber ("71%"), with text "10 of 14 runs start clean; 4 clash on Tue, Fri". The fire row gets a red border and a "**CLASH**" pill (red fill, white text, ✕ icon) plus a second line "<device> busy until 14:22". The day card header gets a ⚠ |
| Better / worse than saved | INFERRED: a delta chip between the two percentages ("+29 pts", green; "−14 pts", red) |
| Tail risk | INFERRED: "TIGHT" pill (amber, ◐) when it is clean at p50 but overlaps by p90 |
| Past fire | INFERRED: muted row, "PAST" pill, excluded from the % |
| No duration measured | INFERRED: "—" instead of %, with "not measured yet" (lesson 53) |

## Interactions
- Proposed | Saved toggle switches what the day cards show.
- Clicking a fire row (INFERRED) jumps to Grid on that day.
- "Full forecast ↗" in the frame (01) leads to the scheduler-wide forecast.

## Data it needs
- `perFire[{ at, day, status: clear|clash|tight|past|unknown, clashes[] }]` for both plans, from the engine (13).
- "Start clean" vs "through p90": the reference text uses both. Define one rule. Ours: *clear* = no overlap of `[fire, fire+p90)` with any booking on any picked device.

## Copy
- "{k} of {n} runs in the next 7 days start clean at the proposed time." / "None of the {d} picked devices overlaps another schedule (through p90, {p90} min)."
- In red: "{k} of {n} runs start clean. {n-k} clash on {days}."

## Our status
**Missing.** The parts exist: `upcomingFires` (`backend/src/modules/schedules/cadence.ts:169-177`) and the conflict horizon of 7 days (`schedules.service.ts:19`). There is no per-fire result, no saved/proposed comparison, and no p90.

## Research
- Fix the toggle contrast: the selected segment's text must reach 4.5:1 (WCAG 1.4.3). https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html
- Pills must carry the meaning in text (CLEAR / CLASH / TIGHT / PAST), not fill colour (WCAG 1.4.1).
- A "before → after" pair with a delta is a common comparison pattern (pricing pages, A/B test summaries). Keep the two numbers the same size so the comparison is fair.

## Realistic build plan
| # | Ticket | Size | Depends | Risk |
|---|---|---|---|---|
| B1 | `GET /api/schedules/:id/forecast?days=7&times=…&devices=…` → per-fire statuses for saved and proposed (server-side, also usable by the scheduler-wide "Full forecast") | M | 13, 02-B2 | — |
| F1 | `ForecastView`: summary pair + delta, Proposed/Saved toggle, 7 day cards, pills with text, past-fire handling | M | B1 | — |
| T1 | Test: horizon starts at now; a fire earlier today shows "PAST" and is excluded from the % | S | B1 | — |

## Acceptance checks
- At 19:24 the Thu 09:45 fire shows "PAST" (or is omitted), and "n of N" counts only future fires.
- One clashing fire shows a red "CLASH" pill with the clashing device and the time it ends in text, and the summary drops below 100% in red/amber with a written count.
- The selected Proposed/Saved segment has text contrast ≥ 4.5:1.
- The "Saved" view uses the saved times even when a proposal exists.
