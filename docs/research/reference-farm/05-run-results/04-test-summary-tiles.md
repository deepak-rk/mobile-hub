# 04 — Test summary tiles (Overview)

Photo: 192120.

## Purpose

The test-level verdict in one glance, separate from the run-level status: a FAILED run can mean "1 of 145 broke" or "everything fell over", and these five numbers tell those apart. Keeping *broken* apart from *failed* tells the reader whether to suspect the app or the environment.

## Anatomy

A bordered card titled **TEST SUMMARY** (small uppercase, bold, letter-spaced) containing five equal-width tiles in one row.

Each tile: a thin hairline-bordered rectangle (dark fill, no tinted background, no coloured left bar), content left-aligned:
- **Number** — large (~24px), bold, **monospace**, coloured.
- **Label** — small uppercase, bold, letter-spaced, white/grey, under the number.

| Tile | Number | Number colour |
|---|---|---|
| 1 | 6 | green |
| 2 | 0 | **red** (kept red at zero) |
| 3 | 5 | amber / orange-yellow |
| 4 | 0 | white / neutral |
| 5 | 11 | white / neutral |

Labels: PASSED, FAILED, BROKEN, SKIPPED, TOTAL. Order is fixed. No pass-rate percentage, no bar in this card (the bar is on the Scenarios tab, 07).

## States and variants

| State | Look | Seen? |
|---|---|---|
| Finished with broken only | as above | SEEN 192120 |
| Zero failed | the "0" stays red — colour encodes the category, not "something is wrong" | SEEN 192120 |
| Zero skipped | neutral "0" | SEEN |
| Live run | numbers presumably grow; prior notes show a "PENDING" count on the Scenarios summary while live | INFERRED for this card |
| No results produced (runner crashed before reporting) | unknown — either zeros or the card hidden | UNKNOWN |

Design note: unlike the Devices page state tiles (tinted cards with coloured left bars, per design notes), these result tiles only colour the number. Calmer; appropriate because the banner and stage table already carry the alarm.

## Interactions

None visible. Natural extension: clicking a tile opens the Scenarios tab filtered to it (INFERRED, not seen).

## Data it needs

All present: `testSummary.{passed, failed, broken, skipped, unknown, total, passRate}` (`execution-run.model.ts:200-210`), produced by `allure-summary.ts`. We also have `unknown` ("not run"), which the reference does not show.

## Copy

Uppercase one-word labels. Suggest adding a sixth "NOT RUN" tile only when `unknown > 0` (lesson: no measurement is not 0), and "Partial results — some result files were not read" when `testSummary.truncated` is set (field exists, `:210`).

## Our status — Partial (different shape, same data)

`TestSummaryPanel` (`RunDetailPage.tsx:65-171`): a stacked bar, a legend with counts, pass rate, "Why they failed" (failures grouped by message with ×count — **ahead of the reference**), and "Failed tests" with failing-step screenshots (also ahead).

Gaps vs the reference:
- Zero categories are filtered out (`:83 .filter((seg) => seg.count > 0)`), so "0 failed" is not stated. For a reader triaging, "0 failed, 5 broken" is itself information (it says: environment, not product). Plan §4 Phase 3 lesson 65 says count summaries always include broken and total; total is shown, but zero-broken/zero-failed disappear.
- **Colour bug**: the comment at `:76-79` says broken is drawn "Amber, not red… Reusing --status-smoke", but `--status-smoke` is **teal** `#4fd1c5` (`frontend/src/styles/tokens.css:45`; `#0b675f` light). `--status-warning: #e3b341` (amber) exists at `tokens.css:53`. `lib/status.ts:118` maps broken → `--status-smoke` too. So the comment and the rendered colour disagree; see 13.

## Research

- Allure: five statuses passed / failed / broken / skipped / unknown; failed = assertion false (product defect), broken = unexpected error (test defect); default categories "Product errors" and "Test errors" ([test statuses](https://allurereport.org/docs/test-statuses/), [categories](https://allurereport.org/docs/categories/)). The docs warn that integrations differ in how they split broken vs failed, so the split is a hint, not a proof.
- Accessibility: colour is a secondary cue — every number has a text label (good). Numbers in the coloured set must reach 3:1 against the tile (WCAG 1.4.11 for graphical objects) and 4.5:1 as text (1.4.3). Amber on dark navy passes; amber on white fails — needs a darker amber in light theme.
- Order consistency across the app (passed, failed, broken, skipped, not run, total) matters more than the exact shape.

## Realistic build plan

1. **FE — tiles row** (S): five tiles (six with NOT RUN when > 0) above the existing bar; keep bar, "Why they failed" and "Failed tests". Show zeros.
2. **FE — broken colour** (S): decide the broken token (see 13) and fix the comment or the token; update `lib/status.ts:118` and the bar together.
3. **FE — tile → filter** (S): each tile links to `…/scenarios?status=<key>`. Depends on 02 and 07.
4. **Tests** (S): zeros render; NOT RUN only when > 0; truncated summary shows the partial note.

## Acceptance checks

- A run with 6 passed, 0 failed, 5 broken, 0 skipped shows all five numbers including both zeros.
- Broken's colour is visibly different from failed's in both themes, and matches the broken colour used in 07, 08, 12.
- Each tile's number has contrast ≥ 4.5:1 against its tile in both themes.
- A run with unread result files says so on the card.
