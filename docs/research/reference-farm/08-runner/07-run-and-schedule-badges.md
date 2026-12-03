# 07 · Run N badge and schedule badge

Photos: 192437 (clear), 192442.

## Purpose

At a glance on each row: how many times this execution has been run, and whether a schedule feeds it.

## Anatomy

1. **Run N pill**, right of the name, same baseline: blue fill, lighter blue/white bold text "Run 3", "Run 6", "Run 7", rounded ~4 px, ~12 px text.
2. **S badge**: a tiny **amber/yellow circle** with a dark "S", positioned **raised at the top-right corner** of the last element (of the Run pill, or of the name when there is no pill), like a notification dot.
3. Row 1 (created most recently) has **no Run pill but has the S badge**. The edit caption for that same execution says the next run is "Run 2" (192442), so it is at Run 1: **the pill only appears from Run 2**. Run 1 is implied.

## States and variants

| State | Seen |
| --- | --- |
| No pill (Run 1 or never run — indistinguishable) | SEEN 192437 row 1 |
| Run N ≥ 2 | SEEN rows 2-6 |
| S badge present | SEEN on every visible row |
| S badge absent | INFERRED (every visible row has it, so it might mean something else, e.g. "saved"/"suite"; NOT CERTAIN) |

Uncertainty: since every visible row carries "S", it could mean "schedule-enabled", "saved", or "suite set". The prior notes read it as "has schedule"; the scheduler screens show schedules that "Feed a Runner execution", which supports that reading, but it is not proven by these photos.

Problem: "never run" and "run once" look the same.

## Interactions

Not visible; a tooltip or link to the schedule is likely. Hover state unknown.

## Data it needs

- `runCounter` on the saved execution (monotonic, incremented on each launch, never reused even if a run is deleted).
- `scheduleIds` or a count of schedules pointing at it. Ours: `Schedule.target` is one device/project/branch/suite (`backend/src/modules/schedules/schedule.model.ts:48-55`), no link to a saved execution; runs carry `scheduleId` (`backend/src/modules/execution/execution-run.model.ts:143`).

## Copy

"Run N". Single letter badges ("S") are cryptic: give a tooltip and accessible name ("Scheduled: <schedule name>, next in 3h").

## Our status: **Missing**

No run counter; reruns link to the run they repeat (`rerun.of`, `execution-run.model.ts:158`), which is a chain, not a number.

## Research

- GitHub Actions: `run_number` (per workflow, increments per run, never reused) and `run_attempt` (re-runs of the same run) — https://docs.github.com/en/actions/learn-github-actions/contexts#github-context . Jenkins: `BUILD_NUMBER` per job. This maps cleanly: **Run N = one launch of the saved execution; our reruns are attempts within Run N.**
- A letter in a coloured dot fails WCAG 1.4.1 if colour is the meaning; the letter helps, but add text for assistive tech (https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html). Amber on navy with dark text should be checked for 3:1 (non-text) and 4.5:1 for the letter.

## Realistic build plan

| # | Ticket | Size | Depends | Risk |
| --- | --- | --- | --- | --- |
| 1 | Backend: atomic `$inc` of `runCounter` when a launch is created; stamp `savedExecution: {id, runNumber, version}` on each `ExecutionRun` | S | [09](09-edit-execution.md) | race on two simultaneous launches; `findOneAndUpdate` with `$inc` handles it |
| 2 | Reruns keep the parent's `runNumber` and get `attempt` | S | 1 | analytics already excludes failed-only reruns; keep that |
| 3 | Frontend: pill always shown when ≥1 run ("Run 1"), "Not run yet" text when 0 | S | 1 | |
| 4 | Schedule link: `Schedule.savedExecutionId` (optional) and badge with schedule name tooltip | M | scheduler area work | overlaps the scheduler's multi-target redesign |

## Acceptance checks

- Launching twice gives Run 1 then Run 2, even under concurrent launches.
- Rerunning failed tests of Run 2 does not create Run 3; it shows as attempt 2 of Run 2.
- A never-run execution reads "Not run yet", not blank.
- The schedule badge has an accessible name naming the schedule.
