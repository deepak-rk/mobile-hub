# 06 — Stage table (Overview)

Photo: 192120 (finished, failed). Live versions are in prior notes (191939: PENDING; 192026: RUNNING).

## Purpose

Show where the run's time went and which pipeline stage broke, so "the clone failed" is never confused with "the tests failed".

## Anatomy

A bordered table card, full width, rows separated by hairlines.

Header row (small uppercase, bold, letter-spaced, white): **STAGE · STATUS · DURATION · LOGS · ERROR**. Columns: STAGE ~25% width, STATUS ~15%, DURATION ~18%, LOGS ~12%, ERROR the rest.

Rows (stage names in sentence case, medium weight):

| Stage | Status pill | Duration | Logs | Error |
|---|---|---|---|---|
| Pulling | PASSED | 2s | – | — |
| Restoring Cache | PASSED | 37s | – | — |
| Installing | PASSED | 13s | – | — |
| Executing | **FAILED** | 24m 25s | – | `Process exited with code 1` (red text, sans, small) |

- **Status pills**: small, uppercase, letter-spaced, rounded rectangle. PASSED = light green fill with dark/white green text (lower saturation); FAILED = red fill, white text.
- **Duration**: monospace-ish bold, white.
- **LOGS**: an en dash `–` on *every* row — the column exists but holds nothing for this run.
- **ERROR**: a longer em dash `—` when none; red text when present.

There is part of another element below the table (an edge visible at the bottom of the photo) — not readable.

## States and variants

| State | Look | Seen? |
|---|---|---|
| Passed stage | green PASSED pill | SEEN 192120 |
| Failed stage | red FAILED pill + red error text | SEEN 192120 |
| Pending | PENDING pill (grey) | prior notes 191939 |
| Running | RUNNING pill (blue), duration ticking | prior notes 192026 |
| Logs link present | probably a link to the stage's log section | INFERRED; never seen filled |
| Skipped stage (cache miss, no install needed) | unknown | UNKNOWN |

## Observations

- **Unaccounted time.** 2s + 37s + 13s + 24m 25s = **25m 17s**, but the run took **42m 14s**. About 17 minutes are in no stage — queue wait, device prep, report generation or teardown. The table silently hides it. A stage table should add up, or say what is outside it.
- **Dead column.** LOGS is "–" in every row. A column that is always empty teaches readers to ignore it; either fill it (link to the stage's first log line) or drop it.
- Error text duplicates the banner (05).

## Interactions

None seen. Expected: LOGS → Log tab at the stage's first line (INFERRED from the column name).

## Data it needs

Ours (`execution-run.model.ts:60-64, 251-257`): `stages[]` with `name` (`pulling | restoring_cache | installing | app_preflight | execute | collecting`), `status` (`pending | running | done | error | skipped`), `startedAt`, `endedAt`, `error`. We have **six** stages (preflight and collecting are extra) and a `skipped` status the reference doesn't show.

Missing: the log line where each stage starts (for a LOGS link) — comes from 11's line index if stage boundaries are recorded when the stage begins writing; and queue time (`createdAt` → first stage `startedAt`) is derivable.

## Copy

Stage names as nouns/gerunds: Pulling, Restoring cache, Installing, App preflight, Executing, Collecting. Status words PASSED / FAILED / RUNNING / PENDING / SKIPPED. Suggested footer: "Queued 3m 02s before the first stage · 17m outside stages" when non-trivial.

## Our status — Partial

`RunDetailPage.tsx:398-421`: an ordered list of stages with an icon (coloured by status), label, `status · duration`, and the error under the stage. Equivalent content; not a table; no logs link; no accounting of time outside stages. `StageStrip.tsx` (48 lines) is the compact list version for live runs.

## Research

- GitHub Actions: job → steps list, each step with status icon, name and duration, clicking expands that step's log in place; the failing step auto-expands ([using workflow run logs](https://docs.github.com/en/enterprise-server@3.19/actions/how-tos/monitor-workflows/use-workflow-run-logs)). That is the "LOGS" column done properly: the step *is* the link.
- Buildkite: groups containing failed steps are expanded automatically ([collapsed group steps changelog](https://buildkite.com/resources/changelog/342-collapsed-group-steps-on-the-build-canvas)).
- Accessibility: if rendered as a table, use `<table>` with `<th scope="col">`; status pills need text (they have it). If the duration is the key value, right-align it in mono for scanning.

## Realistic build plan

1. **FE — stage table** (S): table with STAGE, STATUS (`StatusBadge`), DURATION (mono, right-aligned), ERROR; a LOGS link only when a line is known (never an always-empty column). Add a "queued" pseudo-row (from `createdAt`) and an "outside stages" note when the gap > 5% of the run.
2. **BE — stage start lines** (S, after 11): when a stage starts, record the current log line count on the stage (`stages[].logLine`). Cheap once the line counter exists.
3. **FE — logs link** (S): `…/log?line=<stage.logLine>`.
4. **Tests** (S): six stages incl. skipped; durations sum + gap note; error rendering; link only when line known.

## Acceptance checks

- Every stage row shows status as text, duration, and error when present.
- If stage durations plus queue time differ from the run duration by more than 5%, the difference is stated.
- A LOGS link, when shown, opens the log tab with that stage's first line in view; no row shows a placeholder link.
- A failed stage is identifiable without colour.
