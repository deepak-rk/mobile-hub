# 07 — Scheduling Assistant (reference farm)

A modal opened from a schedule. It re-plans the schedule's fire times and devices against everything else booked in the next 7 days. It has four modes (Grid, Ask, Capacity, Forecast) around a shared facts header, verdict banner, side panels and footer.

**Photos covered** (`Album 4 compressed`): 20261203_192306, 192309, 192312, 192356, 192405, 192411, 192417, 192419, 192421, 192424, 192427. All of them show the **clear** (green) verdict. The **red conflict state** is designed from the owner's description and marked INFERRED.

## Components
1. [Modal frame](01-modal-frame.md): mode tabs with two-line labels, Simple/Detailed, Full forecast ↗, Esc.
2. [Schedule facts header](02-schedule-facts-header.md): variant, branch, cron, zone, measured p50/p90, needs per platform.
3. [Verdict banner](03-verdict-banner.md): `0/6` green clear state, plus a full red conflict design (counts, days, worst clash, links, Apply blocking).
4. [Day picker](04-day-picker.md): 7 days from today with per-day status dots.
5. [Proposed-runs steppers](05-proposed-runs-steppers.md): ◀ time ▶ per fire, "all", and the shared-minute cron rule.
6. [Timeline grid](06-timeline-grid.md): hour axis, all-devices lane, draggable fire blocks, saved marker, host groups, device rows, p50→p90 hatched tails, dashed proposals.
7. [Suggestions panel](07-suggestions-panel.md): move/swap cards, score pill, Preview, Fix it.
8. [Devices for this schedule](08-devices-for-schedule-panel.md): one device per variant × platform, with a hover reason.
9. [Ask mode](09-ask-mode.md): plain-language constraint input, chips, stated vocabulary.
10. [Capacity mode](10-capacity-mode.md): per-host 30-min load bars, dashed proposed load.
11. [Forecast mode](11-forecast-mode.md): saved vs proposed %, per-day cards with CLEAR pills, Proposed/Saved toggle.
12. [Footer](12-footer-apply.md): proposed summary, Cancel, Apply to schedule.
13. [Duration and conflict engine](13-duration-and-conflict-engine.md): the backend model every panel depends on.

## What matters most (build order)
1. **Engine (13) + measured p50/p90 (02).** Without durations nothing else is honest. Our current guard compares start times only (30 min) and can both miss and invent clashes.
2. **Verdict banner with the red state (03)**, wired to a structured 409. This is the owner's top concern, and it is cheap once the engine exists.
3. **Forecast (11).** Read-only, and the plan already puts it first.
4. **Timeline grid + steppers (06, 05)**, with keyboard moves (WCAG 2.5.7).
5. **Suggestions (07), Devices panel (08), Capacity (10).**
6. **Ask (09)** last.

Structural prerequisites that are **not** in the reference UI but block most of this: schedules with several times per day (05) and several devices/variants per schedule (02-B5, plan §11.5 item 17).

## Our status in one line
Everything here is **Missing**, except fire generation and a crude start-time conflict guard (`backend/src/modules/schedules/cadence.ts`, `schedules.service.ts:55-70`) and a single-device schedule dialog (`frontend/src/features/schedules/components/ScheduleDialog.tsx`).
