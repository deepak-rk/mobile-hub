# 08 · Row status counts (STATUS column)

Photos: 192437 (readable), 192442 (blurred, same rows).

## Purpose

Show, per execution, where its scenarios stand right now: how many passed, failed, are pending or not yet run, without opening it.

## Anatomy (192437)

Small filled pills, ~24 px tall, glyph + number, placed side by side; only non-zero states appear.

1. **Failed**: orange-red fill, light text, "×" glyph + count ("× 21", "× 6", "× 220", "× 33", "× 67").
2. **Not run**: slate/grey fill, light text, hollow circle "○" + count ("○ 21").
3. **Passed**: pale green fill, light green text, "✓" + count ("✓ 28", "✓ 33", "✓ 53"). In the photo the passed pill has **noticeably lower contrast** than the failed one.
4. **Blue pill** (row 3): blue fill, circular-arrow glyph + count ("488"-like). Most likely running or scheduled. INFERRED.
5. Order when several: passed first, then failed (rows 4-6); failed then not-run (row 1).

Cross-check: row 1 shows "× 21 ○ 21" and its summary (192445) shows FAILURES 21, NO RUN 21, TOTAL 42. **So the column is the execution's scenario tree counts, not run counts.**

## States and variants

| State | Seen |
| --- | --- |
| failed + not run | SEEN row 1 |
| failed only | SEEN row 2 |
| one blue state only | SEEN row 3 (meaning inferred) |
| passed + failed | SEEN rows 4-6 |
| all passed | INFERRED |
| nothing yet (never run, tree not seeded) | INFERRED; probably all "○" |

## Interactions

None visible. Clicking a count to open the summary filtered to that state would be a natural extension (INFERRED, not seen).

## Data it needs

Per saved execution: counts of `completed`/`failed`/`executing`/`scheduled`/`ready` nodes. Ours: `ScenarioState.status` uses exactly those five (`backend/src/modules/execution/scenario-status/scenario-state.model.ts:12`), but nodes are keyed by **project × platform × variant** (`scenario-state.model.ts:73`), not by execution. Our board maps `ready` to a "not run" badge (`frontend/src/features/execution/lib/boardStatus.ts`).

Note `completed` covers passed and skipped; `failed` covers failed and broken. If the row is to say "passed", either split `completed` or label it "completed".

## Copy

Glyph + number only; no words. Needs an accessible label per pill ("21 failed").

## Our status: **Missing** at this level

`ResultBar` shows a single run's test summary as a stacked bar with an `aria-label` (`frontend/src/features/execution/components/ResultBar.tsx:6-12`); reusable for the row as a bar, or a pill set can be built.

## Research

- Glyph + colour + number satisfies "colour is not the only signal" (WCAG 1.4.1). Check text contrast in each pill: 4.5:1 for the number (https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html). The reference's pale passed pill likely fails.
- Allure and CI tools show "passed/failed/broken/skipped" in a fixed order; keep the order fixed (do not reorder by size) so the eye finds the same state in the same place each row.

## Realistic build plan

| # | Ticket | Size | Depends |
| --- | --- | --- | --- |
| 1 | `StateCounts` component: fixed order (passed, failed, running, scheduled, not run), hide zeros, `aria-label` per pill, contrast-checked tokens | S | — |
| 2 | Row counts from the scoped tree (cached on the record) | M | [12](12-summary-tiles.md) ticket 1 |
| 3 | Test: counts equal summary tiles for the same execution | S | 2 |

## Acceptance checks

- For any execution, the row's numbers equal the summary tiles.
- Zero states are not shown; an execution with nothing run shows only "not run N".
- Every pill text meets 4.5:1 against its fill in both themes.
- A screen reader reads "28 passed, 220 failed".
