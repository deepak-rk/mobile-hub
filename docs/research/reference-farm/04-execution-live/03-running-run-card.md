# 03 — Running run card (stage boxes, progress, last log lines, follow, cancel)

Photo: 191929 (three cards visible; the page lists six).

## Purpose
Show, for each live run, enough to answer "is it moving, where is it, on what device, and do I need to step in?" without opening it — and the two actions that matter while it runs: follow it, or stop it.

## Anatomy
The card is a wide rounded rectangle, dark fill, **amber outline** (all running cards share it). Three zones: left/centre identity + stages, right log + actions.

Identity (top-left):
1. **Status pill** "● Running" — small rounded pill, amber outline/fill, amber dot, sentence case.
2. **Title** bold: "<variant> · <suite>" then a lighter "@<tag>". Variant is the first word.
3. **Meta line** (mono for the id): "run-<epoch ms>-…<short hash>" (middle truncated with an ellipsis), "· <branch>" (bold), "· Started 4s ago", "· by" + round avatar + user name.

Device (top-right of the identity zone):
4. **Device chip** — small round avatar with a host initial (blue circle, letter), then device name bold ("<phone model>"). The initial identifies the host.

Stage boxes (one row of four equal boxes):
5. **PULLING** — done: teal/green fill, uppercase letter-spaced label, ✓ at top-right, duration "2s" below.
6. **CACHE** — active: amber outline (2 px), dark fill, amber label, a small amber dot at top-right, and an **in-box indeterminate amber progress line** across the box instead of a duration.
7. **INSTALL** — pending: neutral dark fill, thin blue-grey border, label, "—".
8. **EXECUTING** — pending: same as INSTALL.

Overall progress:
9. **Progress bar** under the boxes — thin track; amber fill to 25 %; right label "25% · Cache" (percent, middle dot, active stage name). 25 % = 1 of 4 stages done, so the bar is stage-count based, not time based.

Right zone:
10. **"LIVE LOG · LAST 5 LINES"** — uppercase small heading.
11. **Log box** — inset darker box, mono, numbered lines ("1 [setup] Workspace ready — branch: Deve…", "2 [setup] Restoring npm cache..."); lines are truncated with an ellipsis, not wrapped. Only 2 of 5 lines exist so far; the box keeps its full height (empty space below).
12. **"Follow run →"** — full-width filled primary blue button.
13. **Stop button** — small square button with a red outline and a red filled square icon (stop glyph), to the right of Follow. No text label.

Bottom-right floating round blue button (a book/guide icon) appears on every page — it is the help/tour launcher, not part of the card.

## States and variants
| State | Look | Evidence |
|---|---|---|
| Stage done | Teal fill + ✓ + duration | SEEN 191929 |
| Stage active | Amber outline, dot, moving bar, no number | SEEN 191929 |
| Stage pending | Neutral, "—" | SEEN 191929 |
| Stage failed | INFERRED: red fill/outline + ✗ + error; card turns red and leaves the list |
| Executing stage active | INFERRED: shows scenario progress ("12/~70") — the detail page switches to scenarios (192026) |
| Log empty | INFERRED: empty box (box height reserved, SEEN partly with 2 lines) |
| Queued run card | INFERRED: blue outline, queue position, no stages |
| Cancel in progress | Not seen |

Small grains:
- "Started 4s ago" while PULLING already shows "2s" — the clock is the run's, the stage time is its own; both are honest.
- The "25%" is stage-count progress; on a run where cache takes 1 minute and execution 45 minutes, "25%" badly overstates progress. The detail page switches to scenario progress once executing (component 04); the card's bar should do the same.
- All six cards started within ~15 s of each other with the same suite and tag on different variants/devices — the card list is how a fan-out (one trigger, many devices) looks.

## Interactions
- "Follow run →" opens the run detail (URL `/execution/run-<id>`, SEEN 191939).
- Stop cancels the run (INFERRED: a confirm step is likely; not seen). It has no visible text — needs an accessible name and a tooltip.
- Log box updates live (INFERRED polling or stream; the lines are not timestamped).
- Hover on the active stage probably shows the sub-step (INFERRED).

## Data it needs
- From `executionruns`: `_id`, `status`, `variant`, `suite`, `branch`, `startedAt`, `triggeredBy` (name/avatar), `deviceUdid`, `machineId`, `stages[] {name, status, startedAt, endedAt}` — all present (`backend/src/modules/execution/execution-run.model.ts:60-101`).
- Tag expression: the run model has no separate tag field — `suite` is the selector (`execution-run.model.ts:93`). If tag expressions become a run input (area 08, Runner), store them as their own field so the card can show "@tag" apart from the suite.
- Device display name (not UDID) and host short label: join with `devices` on `{machineId, udid}`.
- Last N log lines: `GET /execution/:id/logs?tail=N` exists (`backend/src/modules/execution/execution.routes.ts:515-519`, `log-tail.ts`).
- Scenario progress for the executing stage: live results reach the board (`scenario-status/live-results.ts`) but not the run record; needs `run.progress {done, expected, expectedFrom}` (component 07).

## Copy
- Heading "LIVE LOG · LAST 5 LINES" says exactly what the box is and how much.
- "Started 4s ago · by <name>" relative and attributed.
- Button "Follow run →" (verb, arrow means navigation).
- Generic: stop button tooltip "Cancel run"; confirm text "Cancel this run? The device is released and the run is marked cancelled."

## Our status
**Partial.** Current runs are table rows, not cards (`frontend/src/features/execution/components/RunTable.tsx`), with:
- Stage strip under every started run: Present — `components/StageStrip.tsx:420-447` (six segments, each with its own measured time, running one animated). Ours already measures the active stage's time so far, which the reference does not.
- Log tail: Present, 3 lines polled every 3 s — `components/LogTail.tsx:5-17`; strips ANSI codes. No line numbers, no heading.
- Overall progress bar / percent: Missing.
- Follow button: Partial — the run id and project link to the detail (`RunTable.tsx` run column).
- Per-row cancel: Missing; cancel exists only as bulk (`RunListPage.tsx:171-174`) and on the detail page (`pages/RunDetailPage.tsx:321-331`).
- Device name (not UDID), host initial, triggered-by avatar, tag: Missing on the row (UDID shown in mono).
- The compact `LiveRunCard` (`components/CurrentRunPanel.tsx:317-356`) shows one run only, beside the Trigger form.

## Research
- GitHub Actions and GitLab pipeline views show per-job stage chips with state icons plus duration; the in-progress one spins (https://docs.gitlab.com/ee/ci/pipelines/#view-pipelines). Buildkite shows job rows with elapsed time and a log tail on expand (https://buildkite.com/docs/pipelines/build-page).
- Progress honesty: Nielsen Norman's progress-indicator guidance — use determinate progress only when the fraction is real; otherwise use indeterminate plus a label of the current step (https://www.nngroup.com/articles/progress-indicators/). The reference's "25%" on stage count violates this.
- Accessibility: the stage row is a list (`<ol>`), each item's state in text ("Cache, running"); the moving bar needs `prefers-reduced-motion` to stop (https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion). The icon-only stop button needs `aria-label="Cancel run <short id>"` (WCAG 4.1.2). The log tail must not be an `aria-live` region (it would read out every line) — ours correctly sets `aria-live="off"` (`LogTail.tsx:30`).
- Destructive action: the stop control should be visually separated from the primary action and confirm (APG alertdialog: https://www.w3.org/WAI/ARIA/apg/patterns/alertdialog/).

## Realistic build plan
1. **FE: `RunCard` for the Current tab** (M): identity line, device chip (name from devices join), stage strip (reuse `StageStrip`), log tail (reuse `LogTail`, add heading + line numbers), Follow link, Cancel. Keep the table for History. Depends on 2 for the device name.
2. **BE: include `deviceName` and host label on the list response** (S) — one lookup per page of runs, not per row.
3. **FE: per-card cancel with confirm** (S), role-gated (operator/admin, same rule as `RunDetailPage.tsx:271`), hidden not disabled for others.
4. **FE: progress bar** (S) only once component 07's `progress` exists; before executing, show "Stage k of n · <stage>" in text without a percent.
5. **FE: queued card** variant (S): queue position (already on the run: `queuePosition`) and the device it waits for.
6. Tests: card renders each stage state; cancel hidden for viewer role; reduced motion stops the animated bar; log tail is not live-announced.

## Acceptance checks
- A preparing run shows its stages with done/active/pending distinguishable without colour (icon or text).
- The card shows the device's display name and host, not only the UDID.
- Cancel is reachable by keyboard, has an accessible name, asks for confirmation, and is absent for viewers.
- During execution the card's progress reflects scenarios done / expected, not stage count.
- With `prefers-reduced-motion: reduce` nothing on the card animates.
