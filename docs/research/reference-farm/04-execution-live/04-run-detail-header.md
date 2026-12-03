# 04 — Run detail header (status/variant/platform pills, elapsed, sub-step progress, overall progress)

Photos: 191939, 191942, 191945, 191950, 191953 (preparing, iOS); 192026, 192031, 192032, 192037, 192042 (executing, Android); 192054/192056 (scrolled, executing).

## Purpose
Pin down which run this is and where it stands, at the top of every tab: state, variant, platform, suite, device, host, branch, how long it has run, what exactly it is doing now (down to "extracting archive 10 %"), and how far through it is.

## Anatomy
A bordered card spanning the content width (the page is centred, max-width ~1500 px).
1. **Breadcrumb** — "← Execution / run-<epoch>…<hash>" (mono id, middle-truncated). The arrow + "Execution" is a link back.
2. **Pill row**, left:
   - **Status pill** — uppercase letter-spaced, amber fill, dark text: "INSTALLING" (191939–191953), "EXECUTING" (192026+). Reflects the current stage, not just "running".
   - **Variant pill** — small blue filled pill with the variant short code.
   - **Platform pill** — grey/slate filled pill "IOS" or "ANDROID", uppercase.
3. **Title** — suite name, large bold.
4. **Context line** (mono): "@<tag> · <device name> · <host> · branch <branch>". Device name includes the host suffix for Android in one photo ("<model> – <host>"), plain model for iOS.
5. **Elapsed**, top-right: large mono "1m 43s" with small grey "elapsed" under it. Ticks every second (1m 43s → 1m 46s → 1m 49s → 1m 53s → 1m 57s across 191939–191953; 2m 36s → 2m 51s across 192026–192042).
6. **Sub-step bar** (only while preparing): a full-width inset bar with a blue border and lighter fill; left "● PREPARING APP" (small uppercase blue label with dot) then the step text "Extracting archive…" / "Preparing simulator install…"; right the step percent "10%" / "55%". The fill of the bar itself tracks the percent (subtle lighter fill).
7. **Overall progress** — thin track with blue fill and a right label:
   - preparing: "3/4 stages" (bar ~75 %).
   - executing: "1/~70 scenarios", "2/~70 scenarios" (mono, "~" marks the estimate).

## States and variants
| State | Look | Evidence |
|---|---|---|
| Preparing app | Amber INSTALLING pill; sub-step bar with % | SEEN 191939 (10 %), 191945 (55 %) |
| Executing | Amber EXECUTING pill; no sub-step bar; label switches to scenarios | SEEN 192026, 192031 |
| Queued | INFERRED: blue QUEUED pill, queue position instead of elapsed |
| Passed / failed | INFERRED (other area): green/red pill, duration instead of elapsed |
| Sub-step without a known % | Not seen; INFERRED indeterminate |

Small grains:
- **The overall bar does not follow its label once executing.** At "1/~70 scenarios" the blue fill is still about 70–75 % of the track (192026, 192031, 192037); at "2/~70" (192054) it is ~75 %. The bar seems to keep the stage fraction (3 of 4 done + part of the 4th) while the label switched to scenarios. A reader sees "nearly done" when 1 of 70 is done. Don't copy: one progress model, and bar and label must agree.
- **Stage table and header disagree.** On 191939 the stage table shows Installing PASSED (20 s) and Executing PENDING while the header still says INSTALLING and "PREPARING APP · Extracting archive… 10 %". So the reference's "Installing" stage means dependency install, and app preparation is an unlisted sub-phase that still drives the status pill. Our model names this separately (`app_preflight`), which is better; show it as its own stage.
- The status pill uses the stage verb ("INSTALLING", "EXECUTING") rather than a generic "RUNNING" — more informative, but needs a fixed vocabulary.
- Elapsed is large and mono so the digits do not jitter as they change.
- "~70" uses a tilde everywhere the estimate appears (header, scenarios summary, cinema). Consistent.

## Interactions
- Breadcrumb link back to the list.
- Elapsed ticks client-side each second (observed).
- Pill, sub-step and progress update live (observed over ~15 s spans).
- No actions in the header itself — no cancel visible on any detail photo while running. Cancel is only on the list card (component 03). (SEEN absence, 191939–192042.)

## Data it needs
- `status`, current stage (`stages[]` running item), `variant`, platform (`snapshot.platform` if present), `suite`, device display name, `machineId`/host label, `branch`, `startedAt` — present on the run.
- **Sub-step text + percent**: not stored. App preparation (`app-preflight.ts`) logs lines but publishes no structured progress; the stage event is `{type:'stage', stage, status, error?}` only (`backend/src/modules/execution/execution.events.ts:3-6`). Needs `{type:'substep', stage, label, pct|null}` and a `currentSubstep` field on the run for late joiners.
- **Scenario progress**: needs `progress {done, running, expected, expectedFrom}` (component 07).

## Copy
- "elapsed" under the clock; "3/4 stages"; "1/~70 scenarios".
- Sub-step: "<PHASE> <what is happening>…" with an ellipsis for in-progress, then a percent.
- Generic: sub-step labels should be plain verbs ("Copying app to device…", "Installing app…", "Granting permissions…").

## Our status
**Partial.**
- Title, id: `PageHeader title="<project> · <suite>" subtitle={runId}` — `frontend/src/features/execution/pages/RunDetailPage.tsx:287-289`. No breadcrumb, no variant/platform pills in the header (variant is in the Details list, `:460`).
- Status: `StatusBadge` inside the Pipeline card (`:389`), generic status (queued/preparing/running), not the stage verb.
- Elapsed: Missing as a ticking clock; Duration in Details uses `formatDurationBetween(startedAt, endedAt)` (`:493`), which only refreshes when the query refetches.
- Sub-step progress: Missing (no event type for it).
- Overall progress: Missing.
- Actions (cancel, rerun, report, logs) live in the header (`:291-377`) — more than the reference, which is good; keep cancel here too.

## Research
- GitHub Actions job page header: status icon + name + "in progress" + elapsed that ticks, and each step shows its own elapsed (https://docs.github.com/en/actions/monitoring-and-troubleshooting-workflows/monitoring-workflows/using-workflow-run-logs).
- Determinate vs indeterminate progress: use `role="progressbar"` with `aria-valuenow/min/max` only when the fraction is real; omit `aria-valuenow` for indeterminate (https://www.w3.org/TR/wai-aria-1.2/#progressbar). `aria-valuetext="1 of about 70 scenarios"` carries the estimate in words.
- A ticking clock must not be an `aria-live` region (it would announce every second); give it `role="timer"` with `aria-live="off"` (default for timer) (https://www.w3.org/TR/wai-aria-1.2/#timer).
- Use tabular numerals (`font-variant-numeric: tabular-nums`) rather than switching the whole clock to mono, if the type scale prefers it.

## Realistic build plan
1. **FE: header layout** (S): breadcrumb, status pill + variant pill + platform pill, suite title, context line (device name, host, branch), elapsed `role="timer"` ticking from `startedAt` each second (one interval for the page). 
2. **BE: sub-step events** (M): add `substep` to `ExecutionEvent`; emit from app preflight (download, extract, install, permissions) and dependency install where a fraction is known (bytes downloaded / total from the build provider; extraction entries). Persist the latest as `run.currentSubstep` so a page opened mid-step sees it. Risk: many steps have no real fraction — send `pct: null` and show indeterminate, never a fake %.
3. **BE+FE: progress** (M): one `progress` object; before execute "stage k of n"; during execute "done of ~expected scenarios" (component 07). The bar and its label read the same numbers. Depends on 07.
4. **FE: stage verb pill** (S): map stage → verb ("Pulling", "Restoring cache", "Installing", "Preparing app", "Executing", "Collecting").
5. Tests: elapsed ticks with fake timers; bar `aria-valuenow` equals the label's fraction; a substep with null pct renders indeterminate; late joiner sees the stored substep.

## Acceptance checks
- Opening a run mid-preparation shows the current sub-step text within one second, without waiting for the next event.
- The progress bar's fill and its text label are computed from the same fraction (test asserts both).
- An estimated total is always shown with "~" and an accessible "about".
- The elapsed clock advances every second and is not announced by screen readers.
- Variant and platform are visible in the header on every tab.
