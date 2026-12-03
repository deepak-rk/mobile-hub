# 08 — Scenario row and expanded live steps

Photos: 192031, 192032, 192037, 192042 (192038 is motion-blurred; nothing new).

## Purpose
List every scenario that has started, one compact row each, and let the user open a scenario — including the one running now — to see its steps arrive one by one with their times. This is what turns "1 of ~70" into "it is on step 2 of the login scenario, which took 4 s".

## Anatomy
List container: one bordered card; rows separated by thin rules.

Collapsed row (left to right):
1. **Status pill** — uppercase letter-spaced, small: "PASSED" (light green fill, dark green text) or "RUNNING" (amber/peach fill, amber text).
2. **Scenario name** — bold white, sentence case, full name (can be long: "<area> – <what> – <variant suffix>").
3. Right side: **attempt marker** — a small "1" with a tiny icon (looks like a check-tick/arrow glyph; most likely the attempt number). Exact glyph not legible. (INFERRED: attempt/retry count.)
4. **Duration** — "20.1s" white for finished; "13.8s so far" in amber for running.
5. **Chevron** — "›" collapsed, "⌄" expanded.

Expanded finished scenario (192037):
6. Indented meta line, mono, grey: "Started 19:19:28 · took 20.1s".
7. Step lines, mono: "✓ Given <step text with quoted data references>" and the step duration right-aligned ("20.1s"). The ✓ is a small green tick. Data references are shown unresolved (`"$<dataset>.<key>"`), as written in the feature file.

Expanded running scenario (192042):
8. Meta line "Started 19:20:17" — no "took" yet.
9. Completed steps stream in: "✓ Given a fresh … is added for "<ref>" from "<file>.json"" with "4.4s" right.
10. **No "running step" line here** (the Cinema pane shows "● next step running…"; the Scenarios tab does not). SEEN absence.

## States and variants
| State | Look | Evidence |
|---|---|---|
| Passed row | Green pill, white duration | SEEN 192031 |
| Running row | Amber pill, amber "so far" duration ticking | SEEN 192031 (13.8s), 192042 (24.1s) |
| Expanded passed | Started · took; steps with ✓ and durations | SEEN 192037 |
| Expanded running | Started; finished steps only | SEEN 192042 |
| Failed row | Prior notes (photo 38, other area): red pill, failing step in red + error inline, per-row counts (screenshots / passed / failed / skipped steps) |
| Retry | INFERRED from the attempt marker; "2" would mean a second attempt |
| Skipped/undefined step | INFERRED "–" marker (seen in replay per prior notes) |

Small grains:
- 192037 → 192042: the passed row collapsed again when the running row was opened. Either an accordion (one open at a time) or the user closed it; can't tell. (INFERRED)
- A one-step scenario shows the step time equal to the scenario time (20.1 s / 20.1 s) — hooks are not shown as steps (setup time is folded into the step or not counted).
- Running duration is amber, finished is white: the colour marks "still changing".
- Step text keeps the Gherkin keyword in the same weight as the rest (no bold keyword); our list bolds the keyword, which scans better.
- No step-level screenshots or commands while running.

## Interactions
- Click row (or chevron) toggles expand.
- Running row's "so far" ticks each second (client-side, from `startedAt`).
- New steps append live to an expanded running row; a newly started scenario appends a new row at the bottom; when a scenario finishes its pill flips RUNNING→PASSED and duration freezes.
- Filter chips (component 07) restrict rows.

## Data it needs
Per scenario: `id`, `title`, `status` incl. `running`, `startedAt`, `durationMs`, `attempt`, steps `[{keyword, text, status, durationMs, startedAt}]`, and (after) error, screenshots, commands.
- After the run we already have all of this from Allure (`backend/src/modules/execution/scenario-details.ts:13-46`: steps with nested commands, durations, error, tags, parameters, images, retries, merged examples).
- During the run: finished scenarios are available from result files (component 07 fix). **Steps of the running scenario are not**: Allure keeps steps in memory and writes them with the result at test end. Needs step-start/step-finish events from the runner (component 12).

## Copy
- "Started 19:19:28 · took 20.1s", "Started 19:20:17" (running), "13.8s so far".
- Pills: PASSED, RUNNING (and FAILED, BROKEN, SKIPPED).
- Generic: a running scenario with no step finished yet — "Running first step…".

## Our status
**Present after the run, Missing while live.**
- Row/expand: `<details>` per scenario with status badge, title, feature, tags, "retried n×", merged-examples note, duration — `frontend/src/features/execution/components/ScenarioList.tsx:111-173`. Failed scenarios open by default (`:114`). Ours shows more than the reference: tags, feature, parameters, setup commands folded (`:103-109`), per-step share-of-time bar (`:77-91`), nested WebDriver commands (`:44-58`), step screenshots.
- Running state: Missing — `ScenarioStatus` has no `running` (`backend/src/modules/execution/scenario-details.ts:12`), and live data never reaches this list (see component 07, `execution.routes.ts:653-659`).
- Started-at time in the expanded body: Missing (we have `start` in the data, `scenario-details.ts:29`, unused in the UI).
- Ticking "so far": Missing.

## Research
- Streaming step results is what Cucumber's own message protocol provides: `testCaseStarted`, `testStepStarted`, `testStepFinished`, `testCaseFinished` as NDJSON envelopes (https://github.com/cucumber/messages; custom formatters in cucumber-js receive them via an event stream: https://github.com/cucumber/cucumber-js/blob/main/docs/custom_formatters.md).
- With WebdriverIO + Cucumber, each Gherkin step is reported to reporters as a *test* (`onTestStart`/`onTestPass`/`onTestFail`/`onTestEnd`), the scenario as a *suite* (`onSuiteStart`), and retries via `onTestRetry`/`onSuiteRetry` (https://webdriver.io/docs/customreporter/). That gives step-level live events without changing the feature files.
- Expand/collapse: native `<details>/<summary>` is accessible by default (ours uses it); if rows become buttons, use the APG disclosure pattern with `aria-expanded` (https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/). Appending steps to an open row must not move focus; do not make the step list `aria-live` (too chatty) — announce only scenario completions, throttled.
- Reduced motion: the ticking "so far" is text, fine; avoid animated insert effects or honour `prefers-reduced-motion`.

## Realistic build plan
1. **BE: per-run live scenario store** (M) shared with component 07: `{id, title, status: running|passed|failed|broken|skipped, startedAt, durationMs, attempt, steps[]}`; capped (e.g. 300 steps per scenario, 5,000 scenarios — same caps as `scenario-details.ts:48-51`).
2. **BE: step events from the runner** (L) — component 12. Until then, rows appear when a scenario finishes, with full steps (from its result file), and no RUNNING row.
3. **BE: push over the existing run WebSocket** (S): new event types `scenario` and `step` on `ExecutionEvent` (`execution.events.ts:3-6`), plus a snapshot endpoint for late joiners. Throttle to ≤ 4 messages/s per run; coalesce.
4. **FE: running row** (M): amber pill, ticking "so far", steps appended, "Running first step…", "Started hh:mm:ss" line. Keep our richer finished view. Replace the live row by the Allure-derived detail when the scenario's result file lands (the result is authoritative).
5. Tests: event sequence start→step→step→finish renders the right states; result-file detail replaces the live row without losing expansion; retry increments attempt and keeps the newest; 1,000-step scenario stays responsive (virtualise if needed).

## Acceptance checks
- With step events available, a running scenario's finished steps appear in its expanded row within 2 s of finishing, each with its duration.
- Without step events (runner not instrumented), finished scenarios still appear live, and no fake RUNNING row is shown.
- Expanding a row is preserved when its status changes from running to passed.
- The "so far" duration advances each second and stops at the final duration.
- Screen readers hear "Scenario <name> passed" once per scenario, not every step.
