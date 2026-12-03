# 08 · Runner — saved, named executions and their summary

Research from photographs of the reference device farm's **Runner** tab (Execution page). Generic wording only; names from the photos are left out.

## Photos covered

| Photo | Shows |
| --- | --- |
| 20261203_192437 | Runner tab: Create Test Execution form (empty) + Executions table |
| 20261203_192442 | Same tab in edit mode: Edit Test Execution card with the "applies from the next run" caption |
| 20261203_192445 | Execution summary, left half: Back, Overall/Android/iOS tabs, gauge, tiles, platform bars |
| 20261203_192447 | Execution summary, right half: Run All / Refresh Features / Refresh, tiles, platform and variant bars |

The parent page chrome (stat tiles Running/Queued/Passed/Failed, tab bar Current runs / Trigger new / History / Runner NEW / Scheduler NEW) belongs to the execution area and is not repeated here.

## Components

1. [Create execution form](01-create-execution-form.md) — name, branch, suite, variants, tag expression; defines without running.
2. [Fan-out hint](02-fan-out-hint.md) — "Creates 1 execution: Android + iOS × N variants".
3. [Branch picker with refresh](03-branch-picker-with-refresh.md) — searchable, count in placeholder, refresh icon.
4. [Suite and tag expression](04-suite-and-tag-expression.md) — optional suite + required tag expression, used together.
5. [Variant multi-select](05-variant-multi-select.md) — chips, any subset.
6. [Executions table](06-executions-table.md) — search, owner filter, bulk checkbox, columns.
7. [Run N and schedule badges](07-run-and-schedule-badges.md) — run counter pill, "S" dot.
8. [Row status counts](08-row-status-counts.md) — scenario counts per state as pills.
9. [Edit execution](09-edit-execution.md) — versioned definition, edits apply from the next run.
10. [Summary header and actions](10-summary-header-and-actions.md) — Back, platform tabs, Run All, Refresh Features, Refresh.
11. [Progress gauge](11-progress-gauge.md) — half donut, "21 / 42 run".
12. [Summary tiles](12-summary-tiles.md) — total, passes, failures, running, scheduled, no run.
13. [Breakdown bars](13-breakdown-bars.md) — per platform and per variant, "pass-through".

## Where we stand (checked in code)

| Piece | Status | Evidence |
| --- | --- | --- |
| Shared named form snapshots | Present (presets) | `backend/src/modules/presets/presets.ts:12-96` |
| Multi-variant launch sharing a group id | Present (one device) | `backend/src/modules/execution/execution.routes.ts:66-68`, `execution-run.model.ts:151` |
| Runs freeze their inputs | Present | `execution-run.model.ts:133` (`snapshot`), `:165` (`commands`) |
| Reruns (all / failed-only / bulk) | Present | `execution-run.model.ts:158`, `execution.routes.ts:454-478` |
| Status tree, five node states | Present, per project | `scenario-status/scenario-state.model.ts:12,73`; `StatusBoard.tsx` |
| Branch refresh | Backend only | `execution.routes.ts:240`; `execution.api.ts:169-181` never sends it |
| Saved execution record, Run N counter, versions | Missing | — |
| Tree scoped per execution, counts | Missing | unique index `scenario-state.model.ts:73` |
| Scenario list from feature files ("not run" before running) | Missing | `suite-provider.ts:51` parses title + tags only |
| Suite + tag expression together | Missing | `automation-commands.ts:101-117` (one string) |
| Device allocation for platforms × variants | Missing | `execution.routes.ts:60` requires one device |

## What matters most (ranked)

1. **The status tree must be scoped per saved execution** ([12](12-summary-tiles.md)). Ours is keyed by project × platform × variant, so two executions of one project would overwrite each other. Every count on these screens depends on it. Large, risky (index change, all writers), do it first and test on real Mongo.
2. **Run All needs devices for platforms × variants** ([10](10-summary-header-and-actions.md)). The reference form has no device field; ours requires one device per run and puts a variant group on one device. Start with saved device targets per platform (like schedules), not an allocator.
3. **"Not run" needs a scenario list before anything runs** ([10](10-summary-header-and-actions.md) "Refresh Features"). Requires parsing scenarios and matching tag expressions; mismatch with runner-reported ids would leave phantom rows.
4. **Definition vs run** ([09](09-edit-execution.md), [07](07-run-and-schedule-badges.md)): a `SavedExecution` with `runCounter` and `version`; runs stamped with `{id, runNumber, version, attempt}`. Our runs already freeze inputs, so "edits apply from the next run" is cheap once the record exists. Reruns = attempts within Run N (GitHub `run_attempt` model).
5. **Do not copy the misleading wording**: "100% pass-through" on an all-failed platform ([13](13-breakdown-bars.md)) and a big "50%" gauge that is progress, not pass rate ([11](11-progress-gauge.md)).

## Corrections to the prior notes

- "pass-through" is run share, not pass rate (iOS: 21/21 run, 100% pass-through, 0 passed).
- The Run N pill is absent at Run 1 (row 1 has none; its edit caption says the next run is Run 2), so "never run" and "run once" look alike.
- Every visible row has the "S" badge; "has a schedule" is a likely but unproven reading.
- The STATUS column counts scenarios of the execution's tree (row 1 "× 21 ○ 21" = summary FAILURES 21, NO RUN 21), not runs.
- The summary page shows no execution name or run number.
- The edit caption lists branch, suite, entity and tag, not the name: renaming is not versioned.
- Only the FAILURES tile colours its number; zero tiles use words ("none active", "none queued").

## Owner decisions needed

- Saved executions: new collection, or grow presets into them (presets carry a device and commands; executions do not)?
- Does a saved-execution run also update the project-wide Board?
- Device choice for Run All: saved targets per platform (v1) vs an allocator (later)?
- New dependency `@cucumber/tag-expressions` for validation and matching, or a small parser?
