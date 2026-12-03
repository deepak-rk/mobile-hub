# 06 — Overview: info card and stage table

Photos: 191939 (preparing, iOS), 192026 (executing, Android).

## Purpose
Give the plain facts of the run (device, branch, start, duration, who) and a per-stage account — which stage passed, how long each took, where its log and error are — so a failure can be placed in a stage before anyone reads a log.

## Anatomy
**Info card** (bordered, dark):
1. Four columns on the first row, each a small uppercase letter-spaced label over a bold value:
   - **DEVICE** — device display name.
   - **BRANCH** — branch name.
   - **STARTED** — absolute local date-time "dd/mm/yyyy, hh:mm:ss" (mono-ish digits).
   - **DURATION** — "—" while running.
2. Second row: **TRIGGERED BY** — round avatar + full name.

**Stage table** (bordered, header row with uppercase labels):
3. Columns: **STAGE** | **STATUS** | **DURATION** | **LOGS** | **ERROR**.
4. Rows (four): Pulling · Restoring Cache · Installing · Executing. Names in sentence/title case, bold.
5. STATUS pills, small uppercase letter-spaced:
   - **PASSED** — light green fill, dark green text (done stages).
   - **PENDING** — slate/blue-grey fill (191939, Executing).
   - **RUNNING** — amber/peach fill with amber text (192026, Executing).
6. DURATION — "2s", "1m 7s", "20s"/"16s"; "—" for pending and for the running stage (no "so far").
7. LOGS — "—" on every row in both photos.
8. ERROR — "—" on every row.
9. **"Download logs"** — outlined button under the table, left-aligned.

## States and variants
| State | Look | Evidence |
|---|---|---|
| Stage passed | Green pill + duration | SEEN 191939, 192026 |
| Stage pending | Slate pill, "—" | SEEN 191939 |
| Stage running | Amber pill, duration "—" | SEEN 192026 |
| Stage failed | INFERRED (prior notes photo 37): red FAILED pill, duration, error text in ERROR column |
| Duration while running | "—" (not live) | SEEN both |
| Logs per stage | "—" even for passed stages | SEEN both |

Small grains:
- **DURATION shows "—" while running**, although the header's elapsed ticks right above it. The same fact is shown two ways on one screen; one is stale. Show the elapsed "so far" in the card too, or drop the field until the end.
- **The LOGS column is always "—"**, even for finished stages. Either per-stage log slices are not implemented, or are only for failures. A column that is always empty is noise; ours should either link to the stage's first log line or not have the column.
- **The running stage shows no time so far** — our `StageStrip` already does better ("measured so far").
- The STARTED value is absolute, while the list card says "Started 4s ago". Both forms are useful; a tooltip with the other form is the usual answer.
- Only four stages; app preparation is folded into "Installing" (see component 04's disagreement between header and table).

## Interactions
- "Download logs" downloads the full run log (INFERRED; it is a button, not a link).
- LOGS column presumably links to a stage's log section when present (INFERRED).
- Rows update live as stages change (192026 vs 191939 are two different runs; live update INFERRED).

## Data it needs
- Info: `deviceUdid`→device name, `branch`, `startedAt`, `endedAt`, `triggeredBy` (+ avatar from users) — all present.
- Stage rows: `stages[] {name, status, startedAt, endedAt, error}` — present (`backend/src/modules/execution/execution-run.model.ts:60-61`, schema `:254`).
- Per-stage log anchor: Missing. We could record the log byte offset / line number at each stage start (`stages[].logStartLine`) — cheap, and it lets LOGS jump into the Log tab.

## Copy
- Labels: DEVICE, BRANCH, STARTED, DURATION, TRIGGERED BY; STAGE, STATUS, DURATION, LOGS, ERROR.
- Pills: PASSED, PENDING, RUNNING (and FAILED by inference).
- Generic: running duration as "1m 12s so far"; an empty error cell as "—" is fine, an always-empty column is not.

## Our status
**Partial — stronger data, different layout.**
- Stage list with icon, label, status, duration and per-stage error: Present — `frontend/src/features/execution/pages/RunDetailPage.tsx:398-421`, labels in `lib/stageMeta.ts:456-463` (six stages incl. "Put app on device" and "Collect results & clean up"). Not a table; no LOGS column; running stage shows `formatDurationBetween(startedAt, undefined)` which only refreshes on refetch.
- Details list: Present — `RunDetailPage.tsx:450-497` (project, failure kind, branch, variant, stopped-by, rerun-of, suite, group, device link, host, duration, started relative, ended). More than the reference; "Triggered by" is missing from Details.
- Download log: Present, shown only once a log is proven to exist (`RunDetailPage.tsx:313-320`) — the reference shows the button unconditionally.
- Failure-kind sentence ("Infrastructure — the run could not complete (not counted in pass rate)"): ours only; keep.

## Research
- GitHub Actions lists steps with their own durations and expands each into its log slice — the per-step log link the reference's LOGS column hints at (https://docs.github.com/en/actions/monitoring-and-troubleshooting-workflows/monitoring-workflows/using-workflow-run-logs).
- Tables for tabular data: `<table>` with `<th scope="col">`; status pills need text, not colour only (WCAG 1.3.1, 1.4.1).
- Absolute vs relative time: show one, expose the other in `title` and in a `<time datetime>` element for assistive tech (https://developer.mozilla.org/en-US/docs/Web/HTML/Element/time).

## Realistic build plan
1. **BE: `logStartLine` per stage** (S): when a stage starts, record the current line count of the run log. Old runs: null.
2. **FE: stage table** on Overview (S): Stage | Status | Duration (live "so far" for running, ticking with the page timer) | Log (link "line N" → Log tab at that line; hidden column if no stage has one) | Error. Depends on 1 and component 05.
3. **FE: info card** (S): Device (link), Branch, Started (absolute + relative tooltip), Duration (live so far / final), Triggered by. Add "Triggered by" to our data display (`triggeredBy` exists).
4. Tests: running stage duration advances with fake timers; Log column hidden when no stage has an anchor; failed stage shows the error.

## Acceptance checks
- While a stage runs, its duration cell shows a ticking "so far" value matching the header elapsed minus earlier stages (±1 s).
- Clicking a stage's log link opens the Log tab scrolled to that stage's first line.
- No column in the stage table is empty for every row.
- "Triggered by" shows the user's name (or "schedule <name>" for scheduled runs).
