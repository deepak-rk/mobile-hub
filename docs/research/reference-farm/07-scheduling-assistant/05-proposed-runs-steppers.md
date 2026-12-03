# 05 — Proposed-runs steppers and the shared-minute (cron) rule

Photos: 192306 (initial hint), 192309 (close-up), 192356, 192405, 192411 (close-up, after a move).

## Purpose
A precise, keyboard-friendly way to move each fire. It doubles as the non-drag alternative WCAG 2.2 asks for. It also makes a cron limitation visible: every fire shares one minute value.

## Anatomy
1. **Band.** A full-width bright-blue band (stronger blue than the cards) directly under the search/day-picker row.
2. **Label at the left changes with state** (a small but real detail):
   - Before any change (SEEN 192306): a yellow pointing-hand icon, **"Move a run:"** in bold, then regular "drag a coloured block on the timeline, or use the arrows".
   - After a change (SEEN 192356, 192411): the label becomes **"Proposed runs"** in bold. The hint text is gone.
3. **One stepper per fire.** A rounded dark box with a thin border, holding "◀", the time in bold monospace (`13:40`, later `09:45`), and "▶". In the photos there are two fires (13:40, 22:40).
4. **"◀ all ▶" stepper.** Same box, with the word "all" instead of a time. It moves every fire together.
5. **Rule caption** at the right, regular white: **"Runs share one minute (cron), so moving a run's minute moves all."** SEEN in every Grid photo.
6. Evidence of the rule: moving the first fire from 13:40 to 09:45 also moved the second from 22:40 to **22:45** (SEEN 192356). The hours are independent; the minute is shared.

## States and variants
| State | Look | Seen? |
|---|---|---|
| Untouched | hint label with hand icon | SEEN 192306 |
| Changed | "Proposed runs" label, new times | SEEN 192356 |
| Fire in clash | INFERRED: the time box gets a red outline + ⚠, and its accessible name says "clashes on 2 days" |
| At a limit (for example, moving would collide with the other fire's hour) | INFERRED: arrow disabled with a tooltip |
| Single-fire schedule | INFERRED: just one stepper; the "all" stepper is hidden |

## Interactions
- ◀ / ▶ step the fire. The step size is not visible. 13:40 → 09:45 needed a minute change of +5, so steps are likely 5 min, or the minute was changed by the drag (06). INFERRED: 5 min per click, Shift+click 60 min.
- Hours of each fire move independently. A minute change applies to all fires (cron `M H1,H2 * * *`).
- Everything else recomputes live: verdict (03), day dots (04), outlines (06), forecast (11), footer (12).

## Data it needs
- Proposed times `string[]` (HH:MM) in the schedule's zone.
- Our cadence has one `at` per weekly schedule (`backend/src/modules/schedules/cadence.ts:100-105`). There is no cron in the backend or the frontend (no cron dependency in either `package.json`).

## Design decision for us (state it in the PR)
The shared-minute rule is a **side effect of storing the plan as one cron line**, not a user need. Two options:
1. **Extend our own cadence to `at: string[]`** (several times per day, each with its own minute). This gives no shared-minute rule, a simpler UI (no caption, no "all" coupling), and fits our existing `weekly` model. **Recommended.**
2. Adopt cron (needs a parser dependency; ask first, per the root CLAUDE.md). Keep the caption and coupling exactly as the reference does.
Either way, keep the "all" stepper. Moving every fire by the same offset is useful in its own right.

## Copy
- Untouched hint: "Move a run: drag a block on the timeline, or use the arrows."
- If we keep cron: "Runs share one minute (cron), so changing a run's minute changes all of them."

## Our status
**Missing.** `ScheduleDialog.tsx` has a single time field for a weekly cadence. There is no notion of a proposal compared against the saved value.

## Research
- WCAG 2.2 SC 2.5.7 Dragging Movements: any drag must have a single-pointer alternative. The steppers are exactly that. https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html
- APG Spin Button (if the time box is focusable as one control: Up/Down = ±5 min, PageUp/PageDown = ±1 h): https://www.w3.org/WAI/ARIA/apg/patterns/spinbutton/ Otherwise use two `<button>`s with clear names such as "Move the 13:40 run 5 minutes earlier".
- Cron field semantics (minute, hour lists): https://man7.org/linux/man-pages/man5/crontab.5.html

## Realistic build plan
| # | Ticket | Size | Depends | Risk |
|---|---|---|---|---|
| B1 | Cadence `weekly.at` accepts `string[]` (1-6 times, sorted, unique, at least 30 min apart); keep `string` readable for old docs | M | — | `nextWeekly` (`cadence.ts:142-153`) loops times inside days; tests for DST; frontend type `types.ts:1-3` |
| F1 | `FireSteppers` (per fire + all), spinbutton semantics, live region on change, hint → "Proposed runs" label swap | S | B1, 01-F2 | — |
| T1 | Unit: stepping past 23:55 wraps to 00:00 of the *same* weekday set (or is blocked, decide); stepping two fires into the same time is blocked | S | F1 | Wrap semantics are a product decision |

## Acceptance checks
- With the keyboard only, a user can move the 13:40 fire to 09:45 and Apply, without touching the mouse.
- After the first change, the band label reads "Proposed runs" and the hint is gone.
- If we adopt `at: string[]`, changing one fire's minute leaves the other fire's minute unchanged, and the cron caption is not shown.
- Two fires can never be stepped onto the same time (the arrow is disabled with a reason).
