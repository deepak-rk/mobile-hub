# 11 · Progress gauge (half donut)

Photos: 192445 (whole gauge), 192447 (partly cut off at left).

## Purpose

Headline of the summary: how far through the execution's scenarios we are.

## Anatomy (192445)

1. Section heading "● OVERALL": small **blue dot**, then uppercase, bold, wide letter-spacing label, then a hairline rule running right. (All sections use this heading style: OVERALL, PLATFORM, ENTITY.)
2. **Semicircle gauge** (180°, opening downward), thick stroke (~30 px), round-ish ends:
   - Left half filled **salmon-red**, right half **light grey/white** (192445).
   - The red is the share of scenarios that have **run** — and they all failed. So the arc's **length = progress** and its **colour = outcome** of what ran (INFERRED: passed would be green; mixed may be segmented).
3. Centre text: "50%" large bold white (~40 px), below it "21 / 42 run" small.
4. The gauge sits left of the tiles grid ([12](12-summary-tiles.md)), vertically centred.

## States and variants

| State | Seen |
| --- | --- |
| 50% run, all failures | SEEN 192445 |
| 0% (nothing run) | INFERRED: all grey, "0 / 42 run" |
| All passed | INFERRED green |
| Mixed outcomes | INFERRED: segmented or majority colour — not knowable |
| Total 0 (no scenarios seeded) | INFERRED: must not show "NaN%" or "0%" |

Important misreading risk: a big "50%" next to a 0% pass rate. Users read the biggest number on a test summary as a pass rate. The caption "21 / 42 run" is small.

## Interactions

None visible. Not a link.

## Data it needs

`run = completed + failed` and `total = all in-scope nodes` from the scoped tree; total needs feature seeding ([10](10-summary-header-and-actions.md) ticket 3-4).

## Copy

"50%" + "21 / 42 run". Suggested: put the unit in the big figure's label: "50% run" and the caption "21 of 42 scenarios".

## Our status: **Missing**

We chose a **meter list instead of dial gauges** on purpose (accountability row "KPI gauges": "one row per ratio, not dial gauges"), built as `role="meter"`-like bars with `aria-valuenow/valuetext` (`frontend/src/features/execution/components/KpiMeters.tsx:20-32`). Recommend the same here: a horizontal stacked progress bar, consistent with our choice and easier to read.

## Research

- Gauges show one value against a range; for "how much done, and how it went" a **stacked bar** carries both without the colour-means-two-things problem (Stephen Few, "Bullet graph design spec": https://www.perceptualedge.com/articles/misc/Bullet_Graph_Design_Spec.pdf ; Grafana documents bar gauge as an alternative to the radial gauge: https://grafana.com/docs/grafana/latest/panels-visualizations/visualizations/bar-gauge/).
- ARIA: `role="progressbar"` (or `meter`) with `aria-valuenow`, `aria-valuemax`, and `aria-valuetext="21 of 42 scenarios run, all 21 failed"` — https://www.w3.org/WAI/ARIA/apg/patterns/meter/ .
- Non-text contrast 3:1 for the arc segments against the background (WCAG 1.4.11).

## Realistic build plan

| # | Ticket | Size | Depends |
| --- | --- | --- | --- |
| 1 | `ProgressStack` component: stacked bar of passed/failed/running/scheduled/not-run, big "21 of 42 run" text, `aria-valuetext` naming outcomes | S | — |
| 2 | Empty/zero-total handling ("No scenarios yet — Refresh features") | S | 1 |
| 3 | Unit tests: zero total, all passed, mixed | S | 1 |

## Acceptance checks

- With 21 of 42 run (21 failed) the component says "21 of 42 run" and shows a red segment of half the width; screen readers hear the outcome, not only the percentage.
- Total 0 shows guidance, never "NaN%" or "0%".
- Segment colours meet 3:1 against the track.
