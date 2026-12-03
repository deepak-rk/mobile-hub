# 12 · Summary tiles (total, passed, failed, running, scheduled, not run)

Photos: 192445, 192447 (clearest).

## Purpose

Six counts of the execution's scenarios by state, each with a one-line interpretation.

## Anatomy (192447)

A 3 × 2 grid right of the gauge; tiles equal width, ~12 px gaps, slate fill lighter than the section, rounded corners, **a 3 px coloured top border** that encodes the state.

| Pos | Label (uppercase, bold, small, letter-spaced) | Number (large bold) | Caption (small) | Top border |
| --- | --- | --- | --- | --- |
| 1,1 | TOTAL | 42, white | "scenarios in view" | none visible / neutral |
| 1,2 | PASSES | 0, white | "0% pass rate" | green |
| 1,3 | FAILURES | 21, **salmon-red number** | "100% failure rate" | red |
| 2,1 | RUNNING | 0, white | "none active" | purple |
| 2,2 | SCHEDULED | 0, white | "none queued" | cyan/blue |
| 2,3 | NO RUN | 21, white | "50% not yet run" | light grey/white |

Details:
- Only the FAILURES number takes its state colour; other numbers stay white even when non-zero (NO RUN 21 is white). The failure tile draws the eye on purpose.
- Captions switch to words at zero: "none active", "none queued" (not "0%").
- Rates use different denominators: pass rate and failure rate are over **scenarios run** (0/21, 21/21); "not yet run" is over **total** (21/42). Not stated on screen.
- "scenarios in view" implies the counts follow the platform tab ([10](10-summary-header-and-actions.md)).

## States and variants

| State | Seen |
| --- | --- |
| Half run, all failed | SEEN 192445, 192447 |
| Zero tiles with word captions | SEEN (RUNNING, SCHEDULED) |
| Platform tab filtered | INFERRED |
| Nothing run: rates with 0 denominator | INFERRED: must say "no runs yet", not "0% pass rate" |
| Loading / error | INFERRED |

## Interactions

None visible. Clicking a tile to filter a scenario list would be useful; there is no scenario list on this page in the photos (the page is cut at the ENTITY section; more may be below).

## Data it needs

Counts per state from a tree **scoped to this saved execution** (and to the platform tab).

Ours: `ScenarioState` is unique on `{project, platform, variant, testId}` (`backend/src/modules/execution/scenario-status/scenario-state.model.ts:73`) and `getStatusTree(project)` returns groups without counts (`backend/src/modules/execution/scenario-status/scenario-status.service.ts:186-222`). Two saved executions of the same project would **share and overwrite** each other's nodes. The reference keeps a tree per execution (the counts in the row and the summary match per execution).

States map: PASSES ← `completed` (includes skipped — decide whether to split), FAILURES ← `failed` (includes broken; lesson 65 says show broken apart), RUNNING ← `executing`, SCHEDULED ← `scheduled`, NO RUN ← `ready`.

## Copy

- Uppercase short labels; numeric captions as rates; words at zero ("none active").
- Suggest stating the base: "0% of run", "100% of run", "50% of all".
- Lesson 53 in our repo: "no measurement is not 0" — a pass rate with nothing run must read "no runs yet".

## Our status: **Missing** (data partly present)

The five node states exist (`scenario-state.model.ts:12`). Counts per group are not computed; tree is per project.

## Research

- KPI tiles: label, value, and context line is the standard stat-tile structure (Grafana stat panel: https://grafana.com/docs/grafana/latest/panels-visualizations/visualizations/stat/). Coloured top border + coloured value only for the alarm state keeps attention on failures.
- Colour is not the only signal: labels carry the meaning (WCAG 1.4.1). Red text "21" on slate must meet 4.5:1 (or 3:1 as large text ≥ 24 px).
- Use `<dl>` (term = label, description = number + caption) or headings so screen readers get label-value pairs.

## Realistic build plan

| # | Ticket | Size | Depends | Risk |
| --- | --- | --- | --- | --- |
| 1 | Backend: add `scope` to `ScenarioState` ( `''` = project board as today, or a saved execution id); change the unique index to `{scope, project, platform, variant, testId}`; writers take scope from `run.savedExecution?.id`. Migration: existing docs get `scope: ''` | L | [09](09-edit-execution.md) ticket 3 | Index change on a live collection; the writers have single-writer guards and replay (`resultAt`) — every writer and resync path must pass scope. Test against real Mongo (`MONGO_TEST_URI`). Decide whether a saved-execution run also writes the project board (two writes) |
| 2 | Backend: `GET /saved/:id/summary?platform=` returning counts per state, per platform, per variant, plus totals; computed with one aggregation | M | 1 | |
| 3 | Backend: cache counts on `SavedExecution.counts` after each tree write for the table | S | 2 | stale cache; recompute on read if older than the newest node |
| 4 | Frontend: `SummaryTiles` with zero/empty wording rules | S | 2 | |
| 5 | Split `completed` into passed/skipped and `failed` vs broken in counts (store the result status on the node) | M | 1 | touches bubble-up and Board badges |

## Acceptance checks

- Two saved executions on the same project and variant do not change each other's counts.
- Tiles sum: passed + failed + running + scheduled + not run = total.
- Pass and failure rates show "no runs yet" when nothing has run.
- Selecting the iOS tab changes every tile to iOS-only numbers.
- Row counts in the table equal these tiles.
