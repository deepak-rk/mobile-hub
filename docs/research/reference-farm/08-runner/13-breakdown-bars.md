# 13 · Per-platform and per-variant breakdown bars ("pass-through")

Photos: 192445 (PLATFORM section), 192447 (PLATFORM and ENTITY sections, clearest).

## Purpose

Show progress and outcome split by platform and by variant, so a user sees "iOS is done and all red, Android hasn't started" at a glance.

## Anatomy (192447)

1. Section heading "● PLATFORM" (blue dot, spaced uppercase, rule), later "● ENTITY" (variants). Same style as OVERALL.
2. Each row is a bordered band (slate outline, rounded), full width:
   1. **Row label** left, uppercase bold ("ANDROID", "IOS"); variant rows have a small variant icon before the name.
   2. **Bar**: thin (~6 px), rounded, spans most of the width. Segments: **salmon-red** for failed, **light grey/white** for not run (and presumably green / purple / blue for passed / running / scheduled).
   3. **Caption under the bar**, monospace, small: "0/21 run · 0% pass-through", "21/21 run · 100% pass-through", "7/14 run · 50% pass-through".
   4. **Count dots** at the right end, above the bar: five coloured dots each followed by a number, e.g. "●0 ●21 ●0 ●0 ●0". Colours follow the tiles (green passed, red failed, purple running, blue scheduled, grey not run). INFERRED order from values: Android "●0 ●0 ●0 ●0 ●21" (21 not run), iOS "●0 ●21 ●0 ●0 ●0" (21 failed), each variant "●0 ●7 ●0 ●0 ●7".
3. Layout quirk: the dots and bar sit on the **row boundary**, so in the photo each row's bar/dots look like they belong to the row above. Visually ambiguous.

## Key finding: "pass-through" means "ran", not "passed"

iOS reads "21/21 run · **100% pass-through**" while all 21 failed (FAILURES 21, PASSES 0). Android reads "0% pass-through" with 0 run. So "pass-through" = share of scenarios that have been **run through**, not pass rate. A reader will take "100% pass" as success. The prior notes copied the term without flagging this. Do not copy the wording.

## States and variants

| State | Seen |
| --- | --- |
| Not started (all grey) | SEEN Android row |
| Complete, all failed (all red) | SEEN iOS row |
| Half run, failed half (red + grey) | SEEN each variant row |
| Passed / running / scheduled segments | INFERRED |
| Many variants (10+) | INFERRED: list grows; no collapse seen |

## Interactions

None visible. Clicking a row to filter (e.g. to that variant) would be natural; not seen.

## Data it needs

Counts per state per platform and per variant from the scoped tree ([12](12-summary-tiles.md) ticket 2). Per-variant counts in the reference sum across platforms (each variant 14 = 7 per platform × 2). Platform × variant cells (6 here) are not shown as a grid; that matrix is the real unit of work (one device run each) and would be the most useful view.

## Copy

- "<run>/<total> run · <x>% pass-through" in mono.
- Suggested: "21 of 21 run · 0 passed · 21 failed", or two figures: "Run 100% · Passed 0%".

## Our status: **Partial**

- The Board shows a card per platform × variant with a bubbled status badge (`frontend/src/features/execution/components/StatusBoard.tsx:120-129`) but no counts or bars.
- `ResultBar` draws a stacked bar from a summary with an `aria-label` (`frontend/src/features/execution/components/ResultBar.tsx:6-12`) — reusable for these rows.
- Variant group siblings on the run page (`frontend/src/features/execution/components/GroupSiblings.tsx`) list a group's runs with status, per launch rather than per execution.

## Research

- Stacked horizontal bars for part-to-whole by category are the standard; keep segment order fixed and label totals in text (https://www.storytellingwithdata.com/ ; Few, "Save the pies for dessert": https://www.perceptualedge.com/articles/visual_business_intelligence/save_the_pies_for_dessert.pdf).
- A small **matrix** (rows = variants, columns = platforms, each cell a mini bar) is how CI tools show matrix builds (GitHub Actions matrix job list, Buildkite matrix), and it maps 1:1 to device runs.
- Accessibility: each bar `role="img"` with an `aria-label` giving the counts, or render the counts as text and mark the bar `aria-hidden`. Dots must not rely on colour: pair each with a label or tooltip ("failed 21").

## Realistic build plan

| # | Ticket | Size | Depends |
| --- | --- | --- | --- |
| 1 | `BreakdownRow` (label, `ResultBar`-style stacked bar, text counts) | S | — |
| 2 | Platform and variant sections from the summary endpoint | S | [12](12-summary-tiles.md) ticket 2 |
| 3 | Platform × variant matrix with each cell linking to the run of the latest Run N for that cell | M | 2, [07](07-run-and-schedule-badges.md) ticket 1 |
| 4 | Tests: wording never says "pass" for run share; sums per section equal total | S | 2 |

## Acceptance checks

- A platform with 21 of 21 run and 21 failed reads "21 of 21 run · 0 passed · 21 failed" (no "100% pass").
- Per-platform totals sum to the overall total; per-variant totals too.
- Each bar's counts are available as text to screen readers.
- In the matrix, clicking a cell opens that cell's run for the latest Run N.
