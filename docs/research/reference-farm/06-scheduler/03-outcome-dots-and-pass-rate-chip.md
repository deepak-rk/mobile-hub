# 03 — Last-five dots and pass-rate chip (shared indicators)

Photos: 20261203_192224 (dots in rows, sharpest), 192221, 192228 / 192233 / 192237 (detail "Last 5 fires" card and past-fire pills), 192239.

These two small indicators appear in three places: the list row (02), the "Last 5 fires" fact card (05) and the past-fires list (07). They should be one component each, used everywhere.

## Purpose

Show a schedule's recent health in a glance: the dots give the trend (are things getting better or worse), the chip gives the current level.

## Anatomy

### Dots
1. Five circles, about the height of lowercase text, small gap between them, inline before the device count.
2. Fill kinds seen:
   - **Hollow** (thin grey outline, no fill) — no fire in that slot (schedule has fewer than five fires).
   - **Grey filled** — a fire with no pass rate yet or no result (in-progress, skipped, or no data).
   - **Red** — low pass rate.
   - **Orange / red-orange** — low-ish pass rate (seen for a 42% fire).
   - **Yellow / amber** — middling (50%, 63%).
   - Green — never seen; implied for ≥ 80%.
3. **Order: oldest on the left, newest on the right.** Evidence: the selected schedule's dots read hollow, orange, yellow, yellow, grey (192228); its past fires, newest first, are pending, 50%, 63%, 42%. Read right-to-left that is grey = pending, yellow = 50, yellow = 63, orange = 42, hollow = no fifth fire. New schedules show hollow slots on the left and filled ones on the right ("○○○●●", 192224), which fits.

### Pass-rate chip / pill
1. Rounded rectangle, solid fill, uppercase text "PASS" after the percentage, wide letter-spacing.
2. **Red fill**, white bold text: ≈3%, ≈7%, 16%, ≈20%, ≈27%, ≈43% (list), 42% (past fire).
3. **Yellow fill**, dark text, lighter weight and wider tracking: 50% (list and past fire), 63% (past fire).
4. **Grey fill** "NO DATA" (paused rows) and a dark-grey "PENDING" pill (in-progress fire, past fires list).
5. The "≈" prefix appears on some list chips but not others (see component 02); not used on past-fire pills.
6. Bands, from what is seen: red < 50, yellow 50-79, green ≥ 80 (green and the 80 boundary INFERRED from the "0/4 at ≥ 80 % pass" caption in component 05).

The past-fire percentages are floored: 206/406 = 50.7% → "50%", 256/406 = 63.1% → "63%", 57/133 = 42.9% → "42%" (192228). Flooring is a sensible choice: it never shows 100% unless all passed.

## States and variants

| State | Dot | Chip | Seen? |
|---|---|---|---|
| No fire yet in slot | hollow | — | SEEN 192224 |
| Fire running | grey filled | grey "PENDING" (past fires) / hidden (list) | SEEN 192228, 192239 |
| < 50% | red / orange | red | SEEN |
| 50-79% | yellow | yellow | SEEN |
| ≥ 80% | green | green | INFERRED |
| Paused, no data | grey | grey "NO DATA" | SEEN 192221 |
| Fire skipped (device busy, previous still running) | ? | ? | Not seen. We produce this outcome today (`backend/src/modules/schedules/schedules.service.ts:164-165`); it needs its own look |
| Fire failed to launch (infra) | ? | ? | Not seen; must differ from "tests failed" |

The orange-vs-red split for 42% vs ≤ 27% suggests more than three bands, or that orange is just red rendered at a dot's size. Uncertain.

## Interactions

- Hover / focus on a dot: should show "Thu Dec 3 13:40 · 50% · 206/406". Not seen in the photos.
- Click a dot: could jump to that fire in the past-fires list. Not seen; nice to have.

## Data it needs

Per fire: `firedAt`, status (running / done / skipped / launch-failed), `passed`, `total`. All missing; see component 13. Per-run counts come from `testSummary` (`backend/src/modules/execution/execution-run.model.ts:118`; fields `total, passed, failed, broken, skipped` in `allure-summary.ts:20-28`).

Decide and document one formula: pass rate = sum(passed) / sum(total) across the fire's runs (scenario-weighted, what the reference shows). Note our analytics deliberately count only test failures, not infra (`execution-run.model.ts:28-29`); a run that never started contributes no scenarios, so the fire must also show "1 run did not start" separately, or the rate looks better than reality.

## Copy

- Chip: "50% pass"; "No data"; "Running"; "Skipped".
- Tooltip / accessible name of the dots: "Last 5 fires, oldest first: none, 42%, 63%, 50%, running".

## Our status

**Missing.** No dots, no chip, no per-fire pass rate. The only per-schedule outcome is `lastOutcome.result` (started / queued / skipped / failed), which is the launch result, not the test result (`backend/src/modules/schedules/schedule.model.ts:22, 36`; shown as text in `frontend/src/features/schedules/pages/SchedulesPage.tsx:12-27`).

## Research

- Colour bands with text: GitHub Actions and Buildkite show status icons with distinct shapes (check, cross, clock) plus colour. Allure's report uses green/red/yellow/grey with labels. Our dots are tiny; add shape for the extremes (e.g. hollow vs filled is already a shape cue; add a small cross or ring for "launch failed").
- WCAG 1.4.1 (colour not the only signal) and 1.4.11 (non-text contrast 3:1 for the dot against the background): https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html
- Yellow chip with dark text is fine; red chip with white text needs a dark enough red (≥ 4.5:1).
- Give the dot group `role="img"` with an `aria-label` summarising the five fires, so screen readers do not read five empty spans.

## Realistic build plan

| # | Ticket | Size | Depends on | Risk |
|---|---|---|---|---|
| T1 | FE: `passBand(rate)` helper (null → none; <50 red; <80 amber; else green), floored percent, unit tested | S | none | Agree the bands with the owner |
| T2 | FE: `<PassRateChip rate status />` and `<FireDots fires />` components with tooltip and aria-label | S | T1 | none |
| T3 | BE: list endpoint returns last 5 fire summaries per schedule | M | 13 | see 02-T4 |
| T4 | Tests: chip text never shows 0% for null; dots oldest→newest; skipped/launch-failed render distinct | S | T2 | none |

## Acceptance checks

- A fire with 206 of 406 scenarios passed shows "50% pass" in amber.
- A schedule with two fires shows three hollow dots then two filled ones, and its accessible name lists them oldest first.
- A running fire shows a grey dot and "Running", never a percentage.
- A fire where no run started shows "Did not start" (or similar), not "0% pass".
- All chip colours meet 4.5:1 text contrast in both themes.
