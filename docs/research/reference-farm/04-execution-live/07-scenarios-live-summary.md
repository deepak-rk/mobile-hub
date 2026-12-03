# 07 — Scenarios tab: live summary ("N of about M", estimate provenance, now running, filter chips)

Photos: 191942 (before first scenario), 192031, 192032 (close-up), 192037, 192042.

## Purpose
While tests run, tell the user how far through the suite the run is, how it is going (passed / failed), what is running this second, and how much is left — and be honest that the total is an estimate and where it came from.

## Anatomy
Before the first scenario (191942):
1. A single bordered strip with grey text "Waiting for the first scenario to start…". Nothing else (no counts, no chips).

Executing (192031/192032):
2. **Summary card** (bordered), top row of four stat columns separated by thin vertical rules. Each: small uppercase letter-spaced label over a big bold number.
   - **SCENARIOS DONE** — "1" big white + " / ~70" smaller grey mono.
   - **PASSED** — "1" in green.
   - **FAILED** — "0" in white/grey (not red at zero).
   - **PENDING** — "68" white.
3. **Now running** — on the same row, right of the stats: amber dot + amber text "Now running: <scenario name>" (sentence case, single line, truncates).
4. **Segmented progress bar** — full width, thin: a green segment (passed) then an amber segment (running) at the left end; rest is empty track. A red segment would follow green for failures (INFERRED).
5. **Provenance caption** under the bar, small white/grey: "Expected total is from the last comparable run (<short commit-like id>) — it can drift if feature files changed since."
6. **Filter chips** row under the card: "All · 2" (selected: filled blue, white text), "Failed · 0", "Running · 1", "Passed · 1" (unselected: outlined, white text). Middle dot between label and count.

## States and variants
| State | Look | Evidence |
|---|---|---|
| Waiting for first scenario | One-line placeholder | SEEN 191942 (still preparing app) |
| Executing, no failures | Green+amber bar, FAILED 0 neutral | SEEN 192031 |
| Executing with failures | INFERRED: FAILED number red, red bar segment, Failed chip count |
| No comparable run | INFERRED: "1 / ?" or no total; caption explains |
| Finished | Prior notes photo 38: "SCENARIOS FINISHED 11 / 11 · PASSED · FAILED · BROKEN" — label switches DONE→FINISHED, tilde disappears, BROKEN column appears |
| Selected chip | Filled blue | SEEN "All · 2" |

Small grains (several missed by prior notes):
- **The estimate's provenance is stated in words**, with the id of the run it came from and when it can be wrong. This is the clearest honesty device in the whole area.
- **PENDING = expected − done − running** (70 − 1 − 1 = 68). It counts the running scenario separately; DONE does not include it.
- **Chip counts cover only scenarios seen so far** ("All · 2" while "/ ~70"): the list is of started scenarios, not the whole expected suite. Not-yet-started scenarios are not listed (they are unknown by name when selection is by tag).
- **FAILED at 0 is not red** — colour is applied only when there is something to see. (The KPI tiles do the opposite and keep colour at zero; the two rules coexist: tiles are categories, these are alarms.)
- The "Now running" line duplicates the RUNNING row below; it is there so the summary alone answers "what now" when the list is filtered.
- "~70" with a tilde in the stat, header and cinema — the same estimate everywhere.
- Header progress and this bar disagree (header ~75 % at 1/~70; this bar ~2 %). This bar is the honest one. See component 04.

## Interactions
- Chips filter the scenario list below; one selected at a time (radio-like).
- Everything updates live; between 192031 (2m 40s) and 192042 (2m 51s) the "so far" duration of the running row moved 13.8 s → 24.1 s, so the running timer ticks client-side and counts arrive by event/poll.
- Clicking "Now running" probably scrolls to/expands that row (INFERRED; not seen).

## Data it needs
- **Done / passed / failed / broken / running**: from per-scenario events. We already parse each finished result during the run (`backend/src/modules/execution/scenario-status/live-results.ts:23-59`, polled every 5 s, `execution.service.ts:34,1455-1463`) — but only write them to the status board (`applyLiveResults`), not to anything the run page reads.
- **Running scenario (name, start)**: Allure writes a result file only when a test ends (our own note, `live-results.ts:8`), so "now running" cannot come from Allure. Needs a step/scenario-start event from the runner (component 12).
- **Expected total**: count of scenarios in the last *comparable* run — same project, platform, variant, suite selector (and tag expression), finished, not a failed-only rerun — from its `testSummary.total` (stored: `execution-run.model.ts:118`). Store on the run at execute start: `progress.expected`, `progress.expectedFrom: runId`, `progress.expectedCommit` if known.
- Better than a past run when possible: a **dry run** count (`cucumber-js --dry-run`, or WebdriverIO's Cucumber with `dryRun: true`) gives the exact number for the current checkout in seconds, no device needed. Use the comparable run only as a fallback. (INFERRED option; the reference uses the past-run method.)

## Copy
- "Waiting for the first scenario to start…"
- "SCENARIOS DONE 1 / ~70", "Now running: <name>".
- "Expected total is from the last comparable run (<id>) — it can drift if feature files changed since." Adopt nearly verbatim (generic already).
- When no estimate: "Total unknown until the run ends — no earlier comparable run."
- Chips: "All · n", "Failed · n", "Running · n", "Passed · n".

## Our status
**Missing while live; Present after the run.**
- `ScenarioList` (`frontend/src/features/execution/components/ScenarioList.tsx:180-233`) has filter chips All / Failed / Passed / Skipped with counts and `aria-pressed`, and polls every 5 s while live (`api/execution.api.ts:419-426`).
- But **during a run it shows nothing**: `GET /execution/:id/scenarios` reads `<artifactsPath>/allure-results` (`backend/src/modules/execution/execution.routes.ts:653-659`), and that folder is only filled by `persistAllureResults` after the suite ends (`execution.service.ts:918-930`, called at `:1519`). The live results sit in the workspace (`resultsDirCandidates(run.workspacePath)`), which the route never reads. `ScenarioList` returns `null` on an empty array (`ScenarioList.tsx:191`), so the panel is simply absent until the end. The 5 s polling during the run is wasted.
- No summary stats, no estimate, no "now running", no Running chip.
- Plan item §11.4 #12–13 records the gap (`docs/reconciliation-plan-2026-11.md:277-283`).

## Research
- Progress with an uncertain total: show "about" and its source; never a precise-looking percent of an estimate (NN/g progress indicators: https://www.nngroup.com/articles/progress-indicators/). GitHub Actions matrix shows "3 of 12 jobs completed" with exact totals because it knows them — when the total is only estimated, say so.
- Test UIs that stream progress: Playwright's UI mode and HTML reporter list tests as they start/finish, with a running spinner (https://playwright.dev/docs/test-ui-mode); Jest's interactive reporter prints "Tests: 3 passed, 1 failed, 12 total" during the run; Cypress Cloud shows per-spec live status (https://docs.cypress.io/cloud/features/recorded-runs). All of these have the total because they enumerate tests up front — the argument for a dry-run count.
- Accessibility: the summary numbers should be one `aria-live="polite"` region updated at most every ~10 s with a sentence ("3 of about 70 done, 0 failed"), not per change; the progress bar gets `aria-valuetext` with "about". Chips are a toggle group (`aria-pressed`, as ours already are). Failed count must have a text label, not only red.

## Realistic build plan
1. **BE: make live results readable by the run page** (M). Either point `/scenarios` at the workspace results while the run is in flight (read-only, bounded, same parser) or keep an in-memory/DB `liveScenarios` per run updated by the existing 5 s poll. Prefer storing a compact per-run list (`scenarioProgress[]: {id, title, status, start, durationMs}`) so late joiners and restarts are consistent. Risk: workspace deleted at end — switch the route to `artifactsPath` exactly when the copy finishes; test the hand-off.
2. **BE: expected total at execute start** (S): last comparable finished run's `testSummary.total`, stored as `progress.expected/expectedFrom`. Comparable = same project, platform, variant, suite, not failed-only rerun. Null when none.
3. **BE (optional, M): dry-run count** before execute, behind config (`automation.dryRunCommand`); falls back to 2. Risk: adds seconds to every run and must not touch the device.
4. **BE: running scenario** (L, depends on component 12 step events): `progress.running {title, startedAt}`.
5. **FE: summary card** (M): DONE n / ~M, PASSED, FAILED (red only when > 0), BROKEN (when > 0), PENDING (only with an estimate), Now running, segmented bar, provenance caption. Waiting placeholder before the first event. Running chip.
6. Tests: route returns workspace results mid-run and artifact results after; pending never negative (clamp and drop "~" when done exceeds estimate: "71 / ~70" → "71 so far"); caption names the source run; no estimate path.

## Acceptance checks
- During a run, each finished scenario appears on the Scenarios tab within 10 s of its result file being written.
- With a comparable earlier run of 70 scenarios, the summary reads "1 / ~70" and the caption names that run's short id.
- With no comparable run, no total and no PENDING are shown, and the caption says why.
- When done exceeds the estimate, the display never shows a negative pending.
- FAILED is red only when greater than zero, and always labelled in text.
