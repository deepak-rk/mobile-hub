# 12 — Live step-event pipeline (backend; what components 07, 08 and 11 depend on)

Not a visible component: the plumbing the reference must have behind "Now running", streaming steps and "next step running…". Evidence of its existence: 192031, 192042, 192054.

## Purpose
Get scenario-start, step-start, step-finish and scenario-finish events out of the test runner *while it runs*, onto the hub, and out to every viewer of the run — fast enough that a 3-second step is visible as it happens, robust enough that a viewer who opens the page late, or a hub restart, still sees a consistent picture.

## Anatomy (the pipeline, end to end)
1. **Runner** (WebdriverIO + Cucumber in our projects; `framework` is a free string in config, `backend/src/config/org-config.schema.ts:132`).
2. **Event source** — one of:
   - a. a small WebdriverIO reporter added to the run,
   - b. Cucumber's NDJSON message stream (`--format message:<file>`),
   - c. Allure result files (what we use today — finished tests only),
   - d. parsing the console log (fragile).
3. **Transport to the hub** — a file in the workspace the hub tails (same model as `live-results.ts`), or a local HTTP/WS endpoint the reporter posts to.
4. **Hub store** — per-run live scenario list + current step, persisted (late joiners, restarts).
5. **Fan-out** — the existing run WebSocket (`/api/execution/:id/stream`, `execution.routes.ts:709-728`; in-process emitter `execution.events.ts:9-20`), new event types.
6. **Reconciliation** — when the Allure result for a scenario lands, it replaces the live record (Allure is authoritative for the final state, with retries collapsed: `live-results.ts:51-55`).

## States and variants
| Situation | Behaviour |
|---|---|
| Runner instrumented (a or b) | Running scenario + live steps |
| Not instrumented, Allure present | Finished scenarios appear live (every ≤ 5 s); no RUNNING row; "Scenario running…" without name |
| No Allure, no instrumentation | Stage progress only; Scenarios tab says results appear at the end |
| Retry | `onTestRetry`/`onSuiteRetry` (a) or a new `testCaseStarted` with attempt > 0 (b): attempt counter increments, steps reset |
| Parallel workers (`maxInstances` > 1) | Several RUNNING scenarios at once; "Now running" must become a list — one device per run in our model keeps this rare |
| Hub restart mid-run | Store reloads from DB; the tail resumes at the saved offset |

## Interactions
None user-facing. Back-pressure: coalesce to ≤ 4 WS messages/s per run; the store writes at most once per second per run (same "skip a tick, don't stack writes" rule as `execution.service.ts:1455-1463`).

## Data it needs
Event shape (proposal, NDJSON, one line each):
`{t:'scenarioStart', id, title, feature, attempt, at}` · `{t:'stepStart', scenarioId, idx, keyword, text, at}` · `{t:'stepEnd', scenarioId, idx, status, durationMs, error?, at}` · `{t:'scenarioEnd', id, status, durationMs, at}`.
Stored on the run (or a side collection keyed by `runId`, capped): `liveScenarios[]`, `progress {done, passed, failed, broken, running, expected, expectedFrom}`.

## Copy
For the uninstrumented case, an honest line on the Scenarios tab: "Live steps need the run reporter. Finished scenarios appear as they complete." — the "coming soon / depends on X" pattern the reference uses elsewhere.

## Our status
**Partial.**
- Finished-test events from Allure files, incremental and capped: Present — `backend/src/modules/execution/scenario-status/live-results.ts:23-59`, polled every 5 s (`execution.service.ts:34`), written only to the status board (`scenario-status.service.ts` `applyLiveResults`).
- Not exposed to the run page (component 07 finding), no running/step events, no WS event types for them (`execution.events.ts:3-6` has `status`, `stage`, `log` only).
- Runs execute on the hub, so the workspace file is local to the process that tails it (`executor.kind` is always `hub` today, `execution-run.model.ts:139`). When execution moves to agents (plan §6.3), the agent must forward these events — design the event shape once for both.

## Research
- **WebdriverIO reporters** receive `onSuiteStart`, `onTestStart`, `onTestPass/Fail/Skip`, `onTestRetry`, `onTestEnd`, `onSuiteEnd`, plus `onBeforeCommand/onAfterCommand`. With Cucumber, each Gherkin step is reported as a test and the scenario as a suite (unless `scenarioLevelReporter` is set). https://webdriver.io/docs/customreporter/ (opened). Reporters can write to a file via `outputDir`/`logFile`, which fits the "hub tails a file" model.
- **Cucumber messages**: NDJSON envelopes `testCaseStarted`, `testStepStarted`, `testStepFinished`, `testCaseFinished`, `testRunFinished`; cucumber-js ≥ 7 emits them with `--format message:<file>`; custom formatters subscribe to the same stream. https://github.com/cucumber/messages, https://github.com/cucumber/cucumber-js/blob/main/docs/custom_formatters.md (search results only, not opened). With WebdriverIO's Cucumber framework the cucumber-js formatter option is not the usual path; option (a) is the native one there.
- **Allure**: the JS reporters write `<uuid>-result.json` when a test finishes; steps are buffered in memory until then (our own observation, `live-results.ts:7-8`). Allure TestOps' `allurectl watch -- <test command>` streams results to the server *as files appear* — i.e. per finished test, same granularity as ours. https://docs.qameta.io/allure-testops/ecosystem/allurectl/ (search result, not opened).
- **Appium**: the server can report per-command timings (`eventTimings` capability) and logs every command; useful for "the step is stuck in a 30 s implicit wait", but it has no notion of Gherkin steps. A complement, not a source. (From prior knowledge; not re-checked.)
- **CI UIs**: GitHub Actions streams step logs over a live connection and marks the running step; GitLab fetches the job trace incrementally by offset — the late-joiner pattern for (4). https://docs.github.com/en/actions/monitoring-and-troubleshooting-workflows/monitoring-workflows/using-workflow-run-logs, https://docs.gitlab.com/ee/api/jobs.html (not opened in this session).

### How to inject the reporter without owning the test repo
The platform does not own the automation repo layout (config-driven: `automation` block). Options, best first:
1. **Wrapper config**: the hub writes `wdio.hub.conf.<ext>` in the workspace that imports the project's config and appends the hub reporter, then runs `wdio run wdio.hub.conf`. No change to the user's repo; works for any WebdriverIO project. Risk: ESM vs CJS configs, and configs exporting a function — handle both, fall back to (3).
2. **Opt-in in the repo**: document a one-line reporter entry for teams that prefer it.
3. **No instrumentation**: Allure-only live (finished scenarios), stated honestly in the UI.

## Realistic build plan
1. **Hub reporter package** (M): a ~150-line WebdriverIO reporter writing NDJSON events to `$HUB_EVENTS_FILE`; unit-tested against a recorded event sequence. Lives in this repo (not a new dependency for users to install).
2. **Wrapper config injection** (M): generate the wrapper for WebdriverIO projects when `automation.liveSteps !== false`; CJS + ESM + function-export cases; fall back silently to Allure-only with a log line.
3. **Events tailer** (S): incremental NDJSON reader modelled on `live-results.ts` (offset, partial-line buffer, capped per poll, never final).
4. **Store + progress** (M): per-run live scenarios, `progress`, persisted at ≤ 1 write/s; snapshot endpoint `GET /execution/:id/live`.
5. **WS events** (S): `scenario`, `step`, `progress` added to `ExecutionEvent`, coalesced.
6. **Reconciliation** (S): Allure result replaces the live record by key; final summary stays the only authority on what did not run (lesson 60, referenced in `live-results.ts:14-16`).
7. **Agent path** (later, M): the agent forwards the same NDJSON over its hub connection.
8. Tests: tailer with partial lines and truncation; wrapper generation for each config style; a full fake run (start→steps→retry→end) drives the store to the same final state as the Allure summary; late joiner snapshot equals the streamed state.

Risks: a reporter bug must never fail the user's run (wrap every handler, swallow and log); event volume on long suites (cap steps per scenario, as `scenario-details.ts:48-51` does); clock skew is irrelevant while runner and hub share a host, real once agents execute — use runner timestamps for durations, hub time only for ordering.

## Acceptance checks
- In a WebdriverIO project with no changes to its repo, a live run shows the running scenario's name within 2 s of it starting and each step within 2 s of it finishing.
- Killing the reporter (simulated exception in every handler) leaves the run's pass/fail unchanged and the UI falls back to Allure-only live.
- After the run, the scenario list equals the Allure-derived list exactly (same ids, statuses, retries collapsed).
- A viewer opening the run mid-way sees the same state as one who watched from the start.
- A hub restart mid-run resumes the live view without duplicating steps.
