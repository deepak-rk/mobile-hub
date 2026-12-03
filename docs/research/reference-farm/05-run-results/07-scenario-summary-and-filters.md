# 07 — Scenario summary bar and filter chips (Scenarios tab)

Photos: 192123, 192126, 192129 (close-up of chips).

## Purpose

Top of the Scenarios tab: how many finished and how they split, then one click to see only what needs attention.

## Anatomy

### Summary card
A bordered card with a row of four stat blocks separated by thin vertical dividers, then a bar.

1. **SCENARIOS FINISHED** — label small uppercase bold letter-spaced; value `11` large bold mono + ` / 11` smaller mono (the total de-emphasised).
2. **PASSED** — `6` mono, green.
3. **FAILED** — `0` mono, red (kept red at zero).
4. **BROKEN** — `5` mono, amber/yellow.
5. **Bar** — full card width, ~4px tall, rounded ends; segments in order green (6/11 ≈ 55%) then amber (5/11). No gap between segments, no labels on the bar, no red segment because failed = 0.

No SKIPPED here (Overview tiles have it). While live, prior notes show `SCENARIOS DONE 1 / ~70` plus PENDING and a "Now running" line and a provenance note for the "~" estimate (192031) — the label changes from DONE to FINISHED when the run ends (INFERRED from the two photos).

### Filter chips
A row of four chips under the card, left-aligned, ~8px apart. Each chip: rounded rectangle, label + ` · ` + count, medium weight.

| Chip | Look |
|---|---|
| `All · 11` | **selected**: filled bright blue, white text |
| `Failed · 5` | outlined, light border, white text |
| `Running · 0` | outlined (shown although 0 and the run is over) |
| `Passed · 6` | outlined |

**Failed · 5 includes the 5 broken** (failed = 0). There is no Broken chip and no Skipped chip.

## States and variants

| State | Look | Seen? |
|---|---|---|
| Finished, broken only | as above | SEEN 192123 |
| All selected | blue fill | SEEN |
| Another chip selected | presumably blue fill moves | INFERRED |
| Live | DONE label, PENDING count, "Now running", multicolour bar, Running chip > 0 | prior notes 192031 |
| Zero-count chip | still shown, still clickable (Running · 0) | SEEN |

## Interactions

- Chip click filters the list below (INFERRED; single-select, behaves like a segmented control).
- No search box, no sort control, no tag/feature filter visible.

## Data it needs

All held: scenario statuses from `GET /api/execution/:id/scenarios` (`execution.routes.ts:653`, `scenario-details.ts`), or `testSummary` counts. Running counts live from `scenario-status/live-results.ts`.

## Copy

- "Scenarios finished N / M" (finished run), "Scenarios done N / ~M" (live, with the estimate explained).
- Chip labels: All, Failed, Running, Passed — each with ` · count`.
- Suggest: label the combined chip honestly as **"Failed or broken · 5"**, or keep "Failed" with the broken count shown in a tooltip/sub-label, so the 0 on the summary and the 5 on the chip do not contradict each other.

## Our status — Partial

`ScenarioList.tsx`:
- Filters All / Failed / Passed / Skipped (`:176, :361-366`); Failed matches failed **or** broken (`:178, :182`) — same choice as the reference. Skipped includes `unknown` (`:183`).
- Zero-count chips are hidden (`:377`) — better than the reference's dead "Running · 0".
- Chips are `<button aria-pressed>` in a `role="group"` (`:375-385`) — accessible.
- **No summary bar/counts** in the list itself (the bar lives in `TestSummaryPanel`, a separate card on the same page). Once tabs split the page (02), the Scenarios tab needs its own summary.
- No Running chip (the list is only rendered when results exist).

## Research

- Allure's overview pairs a status donut with category counts; its tree view uses status toggle buttons (one per status, multi-select) rather than single-select chips — useful when someone wants failed + broken but not skipped ([Allure features overview](https://allurereport.org/docs/features-overview/)).
- ARIA: a single-select chip row is a radio group (`role="radiogroup"` + `role="radio"`, arrow keys) or toggle buttons with `aria-pressed` (what we have). Either works; keep ours.
- The bar is decoration if the counts are next to it: give it `aria-hidden` and keep the counts as text, or `role="img"` with a label (ours does the latter, `RunDetailPage.tsx:97-101`).

## Realistic build plan

1. **FE — ScenarioSummary** (S): finished/total, passed, failed, broken, (not run when > 0), and the bar, reusing `TestSummaryPanel`'s segment logic (extract the segment builder; don't duplicate it). Place at the top of the Scenarios tab.
2. **FE — chips** (S): add `Broken` as its own chip *or* rename Failed to "Failed or broken" (decide with 13); keep hiding zero chips; add `Running` while live.
3. **FE — URL state** (S): `?status=failed` so tiles (04) and links can open a filtered list.
4. **Tests** (S): counts match the list; zero chips hidden; failed+broken filter.

## Acceptance checks

- Summary numbers equal the number of rows shown under each chip.
- The chip that shows failures never shows a number that contradicts a visible "Failed 0" without explanation.
- A chip with a zero count is not offered on a finished run.
- Filter state is in the URL and survives reload.
