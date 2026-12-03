# 07 — Past fires list

Photos: 20261203_192228 (bars most legible, colours visible), 192237 (all four rows), 192233 and 192239 (with a row expanded), 192221 (first row only).

## Purpose

The schedule's history: one line per fire, so the user sees whether each fire passed, how many scenarios ran, and how many runs it actually started, and can open any fire to see its runs.

## Anatomy

Section below Targets.

1. **Header** — "PAST FIRES", uppercase, letter-spaced, bold. No count, no filter, no pagination visible.
2. **Rows** in a bordered box, newest first. Each row:
   1. **Expand chevron** — ">" at left; becomes "v" when expanded (192233, 192239).
   2. **Status pill** — uppercase, letter-spaced, rounded:
      - "PENDING": dark-grey fill, light text (fire in progress).
      - "50% PASS", "63% PASS": yellow fill, dark text, light weight.
      - "42% PASS": red/orange fill, white bold text.
   3. **Fire time** — bold "Thu, Dec 3, 01:40 PM" (weekday, month, day, 12-hour time). No year, no zone.
   4. **Aggregate bar** (centre) — a horizontal stacked bar of fixed width, rounded ends. Segments, left to right: **green** (passed), a **thin red** sliver, then **amber/yellow** for the rest (192228). The red vs amber meaning cannot be read from the photos; most likely failed vs broken/skipped, or failed vs not-run. In 192237 the same bars look cream with an amber divider (glare/angle) — the colours are the 192228 ones.
   5. **Scenario count** — monospace "206/406" (passed / total across all runs of the fire) right of the bar.
   6. **Run count** — "6 runs", small, right aligned. It sits slightly **above** the row's baseline (it is vertically offset to the top of the row in every photo), as if it belongs to the header line of the row.
   7. Pending row: instead of the bar, monospace "running…" at the bar's position; "6 runs" still shown.
3. **Expanded row** — the row gets a slightly lighter background and the runs appear beneath it (component 08).

Seen data: pending (6 runs), 50% 206/406 (6 runs), 63% 256/406 (6 runs), **42% 57/133 (2 runs)**. The last fire ran only 2 of its targets and the UI does not say why (busy devices? targets added later? launch failures?). The total 133 vs 406 shows it, but nothing explains it.

Also: the pending fire at "Thu, Dec 3, 07:17 PM" is not on the schedule's 13:40/22:40 grid, so it was a manual Run now — **there is no marker for manual fires**.

## States and variants

| State | Look | Seen? |
|---|---|---|
| Running | grey "PENDING", "running…" | SEEN 192228 |
| Finished, amber band | yellow pill | SEEN |
| Finished, red band | red pill | SEEN |
| Finished, ≥ 80% | green pill | INFERRED |
| Partially launched (fewer runs than targets) | no special look ("2 runs") | SEEN, unexplained |
| Skipped fire (nothing launched) | not seen; should be listed, not silently missing | INFERRED |
| Launch failed (infra) | not seen | INFERRED |
| Manual fire | not distinguished | SEEN (absence) |
| Many fires | no pagination visible; list may grow unbounded | INFERRED |
| Expanded | lighter row, runs below | SEEN 192233, 192239 |

## Interactions

- Click chevron (or row) to expand / collapse; multiple can be open (not verified).
- Running fire updates live: pill, "running…", counts.
- Hover on the bar: should show segment counts (passed / failed / broken / skipped / not run). Not seen.
- No link to a combined report for the fire seen at this level.

## Data it needs

A fire record (component 13): `scheduleId, firedAt, source (scheduled|manual), targets snapshot, runIds[], per-target launch outcome`. Aggregates are sums over its runs' `testSummary` (`backend/src/modules/execution/execution-run.model.ts:118`; `total, passed, failed, broken, skipped` in `allure-summary.ts:20-28`).

Ours: runs already carry `source: 'schedule'` and `scheduleId` (`execution-run.model.ts:141-143, 292-293`; set at `backend/src/modules/execution/execution.service.ts:229-230`), so "runs of this schedule" is queryable today. What is missing is the grouping of runs into fires and the record of targets that did **not** launch. Runs of one multi-variant trigger already share a `groupId` (`execution.service.ts:93, 1825-1841`) — a fire can reuse that: one `groupId` per fire.

## Copy

- Pill: "Running", "{n}% pass", "Skipped", "Did not start".
- Partial launch: "2 of 6 runs · 4 skipped (device busy)" instead of a bare "2 runs".
- Manual marker: a small "manual" or "Run now by {user}" label after the time.
- Empty: "No fires yet. The first is {next fire}."

## Our status

**Missing.** Only `lastOutcome` (last launch result) and `lastRunId` are kept (`backend/src/modules/schedules/schedule.model.ts:35-36`); the UI links that one run (`frontend/src/features/schedules/pages/SchedulesPage.tsx:18-23`). Accountability page 8 row "Past fires" is G (gap) (`docs/accountability-2026-11.html:418`).

## Research

- Jenkins build history and GitHub Actions run lists are the direct analogues: newest first, status icon + time + duration, paginated. Both label the trigger (cron vs manual). https://docs.github.com/en/actions/monitoring-and-troubleshooting-workflows/using-workflow-run-logs
- Buildkite shows a fan-out build as one build with N jobs and a per-job status strip — same model as fire → runs.
- Stacked bar accessibility: give the bar `role="img"` and an `aria-label` with the counts ("206 passed, 12 failed, 188 other of 406"); colour must not be the only cue — the count text is beside it, which helps. Non-text contrast 3:1 between adjacent segments (WCAG 1.4.11).
- Disclosure pattern for expanding rows: button with `aria-expanded` controlling the runs region. https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/
- Keep pagination ("Show 20 more") from the start; schedules firing twice a day produce 700+ fires a year.

## Realistic build plan

| # | Ticket | Size | Depends on | Risk |
|---|---|---|---|---|
| T1 | BE: `GET /api/schedules/:id/fires?before=&limit=20` — fire records with aggregates (sum of runs' testSummary; running count) | M | 13 | Aggregating at read time over runs is fine for 20 fires × ≤ 20 runs; cache not needed yet |
| T2 | FE: past-fires list — pill (03), time, stacked bar, counts, runs n/m with skipped reason, manual marker, "show more" | M | T1, 03 | none |
| T3 | FE: live refresh while any fire is running (poll 10 s while running, stop when none) | S | T2 | Poll load: only the open schedule |
| T4 | FE: stacked bar component (passed / failed / broken+skipped / not run) with aria-label | S | none | Agree segment meanings; do not copy the reference's unexplained red sliver |
| T5 | Tests: aggregation unit tests (null testSummary = not finished, not zero), route test (pagination, scheduleId scoping), RTL disclosure | M | T1-T4 | none |

## Acceptance checks

- A fire where 4 of 6 targets were skipped shows "2 of 6 runs" and the reason on hover or expand.
- A manual fire is labelled as manual with who started it.
- A running fire shows "Running" and its counts grow as runs finish, without reload.
- Runs that are still running are not counted as failures in the bar.
- The list loads 20 fires and fetches more on demand.
- Expand/collapse works with Enter/Space and announces expanded state.
