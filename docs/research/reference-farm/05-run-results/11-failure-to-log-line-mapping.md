# 11 — Failure → log line mapping (backend)

Not a visible component; it is what makes "View in log (line 4,881) →" (09) and the failure chip (10) trustworthy. Evidence: 192126 (link), 192133 (destination).

## Purpose

For every failed or broken scenario, know the line number in the run log where its failure is reported — reliably, for any framework the platform runs, in logs of 25k+ lines, and without the line being off by a page.

## What the reference does (as far as the photos show)

- The link targets line 4,881, which is the reporter's **step summary line** `✖ Then I should not see … » [ /features/…feature ]` — not the `Error:` line (4,877) nor the `Error in "3: Then …"` line (4,876).
- That is consistent with a text search for the failing step's text with the `✖` marker. INFERRED; the mechanism is not visible.
- Fragility of that approach: the same step text appears in every scenario that uses the step (the step "Given I collect the transaction of …" failed in two consecutive scenarios — the second search would hit the first scenario's line unless the search is bounded by scenario start); retries print it again; parallel workers interleave lines (`[0-0]`, `[0-1]` prefixes).

## Anatomy of a reliable mapping (proposed)

1. **Line counter at the single writer.** The hub writes the run log (`fs.createWriteStream(run.logPath)`, `execution.service.ts:1173`; ~15 `logStream.write` call sites, e.g. `:646, :822, :834, :838`). Wrap the stream once: count `\n` in every chunk *after redaction*, carry a partial-line remainder across chunks, and every 1,000 lines append `{line, byteOffset, t}` to a sidecar index. This is also what 10's paging needs.
2. **Time anchors.** Each index entry and each scenario carries time: Allure results have `start`/`stop` (ms) per scenario and per step (`scenario-details.ts:29-30`, `RawStep.start/stop` at `:57-65`). The index gives "which lines were written between t1 and t2" to within one 1,000-line block; record a finer `{line, t}` sample every ~1 s of output to narrow it to seconds.
3. **Bounded text match.** Within the line window of the scenario's [start, stop + grace] interval, search for, in order of preference:
   1. the first line of `error.message` (after applying the **same redaction** used on the log — otherwise a redacted secret in the message never matches);
   2. the failing step's name with a failure marker (`✖`, `✗`, `×`, `Error in "`) — framework-specific patterns declared in config, not hard-coded;
   3. any line matching the framework's generic error pattern.
   Prefer the *last* match before `stop` (the report line comes after the error); store both the error line and the step-summary line if found.
4. **Worker affinity.** If the framework prefixes lines with a worker id (`[0-0]`), and the result says which worker ran it (Allure `thread`/`host` labels), restrict matches to that prefix.
5. **Persist the answer.** Store `logLine` (and `logLineKind: 'error' | 'step' | 'time-only'`) on the scenario result the hub keeps (alongside `testSummary.testCases[]`, `execution-run.model.ts:221-235`), computed once at collection time (the `collecting` stage), not on every page view.
6. **Honest fallback.** No text match → link to the first line of the time window with the label "View log around the failure (≈ line N)". No time data → no link, inline trace (current behaviour).

Live runs: the same mapping can run incrementally when `live-results.ts` picks up a finished result file (it already reads result files as they appear).

## States and variants

| Outcome | UI |
|---|---|
| Exact match | "View in log (line N) →", highlighted line |
| Time window only | "View log around the failure (≈ line N) →", window highlighted, no single line |
| No data | inline stack trace only |
| Log truncated/rotated | link disabled with reason |

## Data it needs

- Present: log path, redaction function, Allure raw results with start/stop per scenario and step, `error.message`, step names, retries.
- Missing: log line index; per-scenario `logLine`; per-framework failure-marker patterns in config (`mobilehub.project.yaml` automation section — config-driven per `CLAUDE.md`).

## Our status — Missing

No line counting, no index, no stored line per failure. `log-tail.ts` reads only the last 64 KB. `scenario-details.ts` reads results but never touches the log.

## Research

- GitHub Actions avoids heuristics: the producer emits `::error file=…,line=…::message` and the UI links annotations directly ([workflow commands](https://docs.github.com/en/actions/writing-workflows/choosing-what-your-workflow-does/workflow-commands-for-github-actions)). Our equivalent would be a reporter plugin printing a marker (`##mobilehub scenario-failed id=<historyId>`). Most reliable, but it requires changing the project's test code — the platform must not assume that (config-driven principle), so it can only be an **optional** accelerator, with the heuristic as default.
- Allure keeps logs as attachments per test rather than line references; some reporters (WDIO allure reporter) can attach the per-test console output — another optional exact source, again project-dependent.
- Buildkite: line anchors are stable because the log is stored once and line-addressed ([managing log output](https://buildkite.com/docs/builds/managing-log-output)) — same as our index approach.

## Realistic build plan

1. **BE — counted log writer** (M): one `RunLogWriter` wrapping the stream: redact → write → count lines (handle `\r\n`, lone `\r`, partial lines) → index every 1,000 lines and time samples every 1 s → publish the WS event. Replace all `logStream.write` sites in `execution.service.ts`. Test with chunk boundaries mid-line and mid-UTF-8 character.
2. **BE — index reader + lazy build for old runs** (S).
3. **BE — mapper** (M): at `collecting`, for each failed/broken result: time window → candidate lines → match per the order above → persist `logLine` + kind. Patterns from project config with sensible defaults for WDIO/cucumber.
4. **BE — API** (S): include `logLine` in `GET /:id/scenarios` and `testCases[]`.
5. **Config** (S): `automation.logMarkers.failure` (regex list) in the project schema, documented.
6. **Tests** (M): fixtures for two scenarios failing on the same step (must map to different lines), a retried scenario (maps to the last attempt), interleaved workers, redacted secret in the error message, missing results (no link).

Risks: clock alignment between the device-side runner timestamps and the hub's write time (same host for hub-run processes, so small; agent-run Appium does not affect where the runner runs); very chatty logs where one second holds thousands of lines (text match still bounds it); index correctness depends on *every* write going through the wrapper.

## Acceptance checks

- Two scenarios failing on the same step text get two different, correct line numbers.
- A retried scenario links to its final attempt's failure.
- A failure whose message contained a secret still maps (redaction applied before matching).
- Every mapped line, opened in the viewer, contains either the error text or the failing step text; a time-only mapping is labelled as approximate.
- The mapping is computed once per run and stored; viewing the scenarios list does not read the log.
