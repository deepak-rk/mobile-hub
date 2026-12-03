# 09 — Log tab while tailing

Photo: 191945 (run preparing; dependency install output).

## Purpose
Show the raw run output as it is written, readable (numbered, warnings stand out), with a clear sign that it is live and how much there is, and a way to get the whole file.

## Anatomy
A bordered panel under the tab bar:
1. **Header row**: "Log" (bold), then "● TAILING" (amber dot and amber uppercase letter-spaced word — the same "live" amber as elsewhere), then "46 lines" (mono, grey).
2. **"Download full log"** — right-aligned text link in blue.
3. **Body** — dark inset area, mono font, small:
   - **Line-number gutter** — right-aligned grey numbers (21 … 41 visible), separate column.
   - **Text** — lines with `npm warn` are rendered **amber/yellow**; ordinary lines (e.g. "> prepare", "> husky", "added 61 packages…") are white. So the viewer colours lines by severity.
   - **Long lines wrap** under the text column (not under the gutter), keeping the number on the first visual line only.
4. Body scrolls; the header reports 46 lines while lines 21–41 are visible — the view is scrolled within a fixed-height box, following the end (INFERRED from visible range ending near the total).

## States and variants
| State | Look | Evidence |
|---|---|---|
| Live tailing | "● TAILING · N lines" | SEEN 191945 |
| Warning lines | Amber text | SEEN |
| Normal lines | White text | SEEN |
| Error lines | INFERRED red text |
| Finished | INFERRED: label changes (no TAILING); prior notes mention a jump to a failure line ("View in log (line 4,881)") from the scenarios error box |
| User scrolled up | Not seen; INFERRED tailing pauses |
| Empty | Not seen |

Small grains:
- The line count is the *total* lines, shown live — useful to judge "is it moving" without reading.
- Line numbers make the deep link "line 4,881" from a scenario error possible (other area) — line numbering is the foundation for that feature.
- Severity colouring is by content (`warn`), apparently pattern-based, not by stream (stderr/stdout).
- Lines are not timestamped.
- "Download full log" implies the view may hold only part (a window), and the full file is separate.

## Interactions
- Auto-follow while at the bottom (INFERRED).
- Download full log (link).
- Deep-link to a line from elsewhere (prior notes; other area).

## Data it needs
- Line stream with stable line numbers from the start of the file: our WS sends `{type:'log', line}` (`backend/src/modules/execution/execution.events.ts:6`) — text chunks, not numbered lines, and a late joiner gets only lines after connecting.
- Total line count: not tracked.
- Stored log: `GET /execution/:id/logs` (full) and `?tail=N` (≤ 50 lines) — `execution.routes.ts:501-519`.

## Copy
- "Log", "TAILING", "46 lines", "Download full log".
- Generic: "Paused — scrolled up. Jump to latest" (we already have "Jump to latest").

## Our status
**Partial.**
- `LogViewer` (`frontend/src/features/execution/components/LogViewer.tsx:451-501`): stream-state banner (Live / Connecting / Reconnecting / Disconnected / Sign in) — better than the reference, which shows no connection state; auto-follow only when at the bottom, "Jump to latest" button; keyboard-focusable `<pre>` with an accessible name. Keeps the last 2,000 lines (`api/useRunStream.ts:329`).
- Missing: line numbers, total line count, severity colouring, wrapping under a gutter, ANSI handling (the list's `LogTail` strips ANSI, `LogTail.tsx:9`; the viewer does not), and **backfill for late joiners**: while a run is live the page shows only lines received since the socket opened; the stored log is fetched only when the stream is not live (`pages/RunDetailPage.tsx:249`). Opening a run 10 minutes in shows a near-empty log.
- Download: Present (`RunDetailPage.tsx:313-320`).

## Research
- GitHub Actions log viewer: line numbers with per-line permalinks (`#step:3:120`), ANSI colour rendering, group folding, search (https://docs.github.com/en/actions/monitoring-and-troubleshooting-workflows/monitoring-workflows/using-workflow-run-logs). Buildkite renders ANSI and supports timestamps toggle and deep links to lines (https://buildkite.com/docs/pipelines/configure/managing-log-output).
- Late joiners: the standard is "fetch the tail via HTTP with a byte/line offset, then subscribe from that offset" (GitLab job trace uses offset-based incremental fetch: https://docs.gitlab.com/ee/api/jobs.html#get-a-log-file).
- Large logs: render windowed/virtualised; load older pages on scroll up.
- Accessibility: the log is not `aria-live` (correct in ours); provide a "Skip log" link or keep the log in its own tab; colour is not the only cue for warnings — add a text/icon marker or rely on the existing "warn" word in the line.

## Realistic build plan
1. **BE: numbered, offset-addressable log** (M): `GET /logs?from=<line>&limit=<n>` returning `{lines, firstLine, totalLines}`; the WS `log` event carries `lineNo`. Count lines as they are written (the writer already passes every chunk). Risk: chunks are not line-aligned — buffer partial lines.
2. **FE: backfill then follow** (M): on open, fetch the last 500 lines, then apply WS lines with `lineNo > last`; de-duplicate on reconnect. Fixes the late-joiner gap.
3. **FE: gutter + wrap + ANSI→styles + severity** (M): render ANSI colours (small parser, no dependency) or strip; highlight lines matching `error|ERR!|✖` red, `warn` amber, with an icon for non-colour cue.
4. **FE: header** (S): "Live · N lines" (reuse `StreamStatusBanner`), Download full log.
5. **FE: deep link** (S): `?tab=log&line=4881` scrolls to and highlights a line, loading the page around it. Foundation for error → log line (other area) and stage → log (component 06).
6. Tests: late joiner sees earlier lines; reconnect does not duplicate; partial-line chunks render once complete; deep link to a line outside the window loads it.

## Acceptance checks
- Opening a run that has written 3,000 lines shows the last 500 immediately and continues live without gaps or duplicates.
- Each line shows its line number; `?line=N` lands on line N highlighted.
- Warning and error lines are distinguishable without colour.
- The header shows connection state and the total line count, updating live.
