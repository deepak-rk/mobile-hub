# 13 — Status vocabulary: broken vs failed (cross-cutting)

Photos: 192120, 192123, 192210.

## Purpose

One run, five scenarios that *errored* (broken) rather than *asserted false* (failed). The distinction tells the reader where to look first — environment/test code vs the app. It only helps if every view uses the same word and colour for it.

## Anatomy — how the reference shows the same five scenarios

| Place | Word | Colour | Photo |
|---|---|---|---|
| Overview tiles | BROKEN 5, FAILED 0 | amber number; failed "0" red | 192120 |
| Scenarios summary | BROKEN 5, FAILED 0 | amber number, amber bar segment | 192123 |
| Filter chip | **Failed · 5** | neutral chip | 192123 |
| Scenario row pill | **FAILED** | red | 192123 |
| Cinema outcome bar | **5✖** | **red** bar segment and red ✖ | 192210 |
| Cinema scenario pill | **FAILED** | red | 192210 |
| Run status | FAILED | red | all |

So the counts say "0 failed, 5 broken", and the list, filter and cinema say "5 failed". A reader who filters by "Failed · 5" and then looks back at "Failed 0" has to work out that the two words mean different things.

## States and variants

The five Allure statuses: passed, failed, broken, skipped, unknown (not run) — plus run-level statuses (queued, preparing, running, passed, failed, cancelled). Only broken is inconsistent in the reference.

## Interactions

None; this is vocabulary.

## Data it needs

Present: `ScenarioDetail.status` and `testSummary` keep broken separately (`scenario-details.ts`, `execution-run.model.ts:205, 227`).

## Copy

Proposed single vocabulary:
- **Failed** — an assertion did not hold (the app may be wrong).
- **Broken** — the test errored before it could decide (environment, data, test code).
- **Failing** — the umbrella word for "failed or broken" in filters and tab counts ("Failing · 5").
- **Not run** — Allure `unknown`.

## Our status — Partial (better words, wrong colour)

- Words: we keep Broken distinct in the badge (`lib/status.ts:118`), the bar legend (`RunDetailPage.tsx:80`) and use "Failed" for the combined filter (`ScenarioList.tsx:178-182, 363`). Same filter ambiguity as the reference.
- **Colour: broken maps to `--status-smoke`** (`lib/status.ts:118`, `RunDetailPage.tsx:80`), which is **teal** `#4fd1c5` dark / `#0b675f` light (`styles/tokens.css:45, 121`). The code comment at `RunDetailPage.tsx:76-79` says "Amber, not red" — the comment and the colour disagree. An amber token exists: `--status-warning: #e3b341` (`tokens.css:53`), but it is documented as "not a device status: notes and caution text", and `--accent` is also amber (`tokens.css:38`), so amber may collide with chrome. A deliberate decision is needed, not a silent swap.
- Run-level: `failureKind` (test / infra / precondition) is a third axis that the reference lacks; keep it separate from test-level broken.

## Research

- Allure: failed = product defect, broken = test defect; default categories "Product errors" / "Test errors"; integrations differ in how they assign broken ([test statuses](https://allurereport.org/docs/test-statuses/), [categories](https://allurereport.org/docs/categories/)). Allure's own palette uses red for failed and yellow/amber for broken.
- WCAG 1.4.1 (use of colour): the word must carry the meaning; colour is reinforcement. Two reds for two meanings, or one colour for two words, both break the reinforcement.

## Realistic build plan

1. **Decision** (S, owner): broken colour token — options: (a) new `--status-broken` amber distinct from `--accent` (e.g. orange `#f0883e` dark / darker for light theme) with contrast checked in both themes; (b) keep teal and fix the comment. Recommendation: (a), matches Allure convention readers already know.
2. **FE** (S): apply the token in `lib/status.ts`, `TestSummaryPanel`, the scenario summary (07), rows (08), cinema bar (12); rename the combined filter to "Failing".
3. **Tests** (S): a status-meta test asserting broken ≠ failed token and both pass contrast; snapshot of a broken row showing BROKEN.

## Acceptance checks

- Every view that shows a broken scenario uses the word "Broken" and the same colour.
- Any count that combines failed and broken is labelled "Failing" (or states "failed or broken").
- The broken colour differs from both failed and the accent colour and has ≥ 3:1 contrast as a bar segment and ≥ 4.5:1 as text in both themes.
- The code comment describing the broken colour matches the token actually used.
