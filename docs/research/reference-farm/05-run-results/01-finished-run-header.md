# 01 — Finished run header

Photos: 192120, 192123, 192126, 192133, 192210 (identical on every tab — the header does not change with the tab).

## Purpose

Answer, before anything else is read: *which run is this, did it pass, what exactly did it select, on what, and how long did it take.* It stays fixed above the tabs, so the context is never lost while digging into scenarios or the log.

## Anatomy

A single rounded card (thin light-blue hairline border, same dark-blue fill as the page, generous padding), full content width.

1. **Breadcrumb** (top-left, small, regular weight): a left arrow `←`, the word `Execution` (link back to the run list), a slash, then the run id in **monospace**, *middle-truncated*: `run-1796300194…e19bdd97` (prefix of the epoch-ms id, an ellipsis, the last 8 hex characters). The full id is in the URL.
2. **Pill row** directly under the breadcrumb, three small pills, uppercase, bold, ~11px, tight letter-spacing, rounded-rectangle (not fully round):
   - **Status** `FAILED` — filled red, white text. Always first.
   - **Variant** (two letters, e.g. "variant A") — filled mid-blue, white text.
   - **Platform** `ANDROID` — filled dark grey/slate, light text (lower emphasis than the other two).
3. **Title** — the suite / feature-group name ("Accounts"), large (~22px), bold, sans-serif, white.
4. **Selector line** — one line, **monospace**, light grey-white, slightly italic-looking in the photo (probably just the mono face):
   `(@TagA or @TagB or @TagC or @TagD) and not @smoke-test · <device model> · <agent host> · branch <branch>`
   The *full* boolean tag expression is shown verbatim, including parentheses and `and not`. Segments are separated by a mid-dot `·`. The branch segment is prefixed with the word `branch`. The device and host segments carry no prefix.
5. **Duration block** (top-right, right-aligned): `42m 14s` large (~22px), monospace, white; below it a small grey caption `duration`. During a live run the same slot reads "… elapsed" (prior notes, photo 191939), so the caption changes with state.

No action buttons in the header (Re-run, cancel, download are not visible here in a finished run; prior notes put Copy link on the tab bar, see 02).

## States and variants

| State | Pills / emphasis | Seen? |
|---|---|---|
| Failed (finished) | `FAILED` red filled; duration caption `duration` | SEEN 192120 |
| Running / installing | status pill reads the stage (`INSTALLING`, `RUNNING`), caption `elapsed` and the number ticks | SEEN in prior notes (191939), not in this set |
| Passed | green `PASSED` pill | INFERRED |
| Cancelled | grey pill | INFERRED |
| No variant | variant pill omitted | INFERRED |
| Very long tag expression | not visible; the seen expression fits on one line at this width. Wrapping vs truncation is unknown | UNKNOWN |

The eye goes to the red pill first (the only saturated red in the card), then the big duration. The selector line is low-contrast on purpose: it is reference, not news.

## Interactions

- `Execution` in the breadcrumb navigates back to the list (the arrow is part of the link).
- Run id: no copy affordance is visible on the id itself (the page's Copy link is on the tab bar).
- No hover states can be judged from photos.
- Live: the duration ticks while running; frozen when finished.

## Data it needs

| Field | Ours | Notes |
|---|---|---|
| status | `ExecutionRun.status` (`execution-run.model.ts:96`, enum queued/preparing/running/passed/failed/cancelled) | Reference shows the *stage* name in the pill while preparing; we have `stages[]` to derive it |
| variant | `variant` (`:93`) | |
| platform | `snapshot.platform` (`:179`) | |
| title (suite group) | `project`, `suite` (`:90, :94`) | Reference title is the suite / group display name, not the project |
| tag expression | `suite` holds the selector; `snapshot.suiteKind` says whether it is a tag / feature / name (`:183`) | Show verbatim when `suiteKind === 'tag'` |
| device model | `snapshot.deviceModel` / `deviceName` (`:180-181`) | Prefer model over UDID |
| host | `machineId` | |
| branch | `branch` | |
| duration | `startedAt`, `endedAt` | |

Nothing missing in the model; this is presentation.

## Copy

- Breadcrumb "Execution / <short id>".
- Caption under the time: "duration" when finished, "elapsed" while running.
- Selector line uses `·` separators and the word "branch" before the branch name, nothing else labelled.

## Our status — Partial

- `RunDetailPage.tsx:287-289`: `PageHeader title={run.project · run.suite} subtitle={runId}` — full id as subtitle, no breadcrumb, no pills.
- Status badge lives inside the Pipeline card (`RunDetailPage.tsx:389`), not the header.
- Variant, device, host, branch, duration are in the Details list (`:452-495`), not in a header line.
- No large duration in the header.
- Short run id helper exists for the list (plan §10.3 item 17, done) and can be reused.

## Research

- GitHub Actions puts status icon + workflow name + run number + trigger + branch + duration in one header band above the jobs; the same "status first, then what/where, then time" order ([docs: using workflow run logs](https://docs.github.com/en/enterprise-server@3.19/actions/how-tos/monitor-workflows/use-workflow-run-logs)).
- Allure's report header leads with the totals rather than the run identity; for a run page in a farm the identity matters more, because there are many runs of the same suite.
- Accessibility: the status pill must carry text (it does), not only colour. Put the status into the document title too (`Failed · Accounts · run …`) so tabs and screen readers announce it. The tag expression is code: mark it up as `<code>` so screen readers do not read `@` as "at" mid-word in an odd way, and keep `and not` readable.
- WCAG 2.2 SC 1.4.3: grey mono text on dark blue is the risk here; check ≥ 4.5:1.

## Realistic build plan

1. **FE — RunHeader component** (M): breadcrumb with short id (reuse the list's short-id helper), status / variant / platform pills via `StatusBadge`, title, selector line from `suite`+`snapshot`+`machineId`+`branch`, duration block with `duration`/`elapsed` caption and a 1 s ticker while in flight. Replace `PageHeader` title/subtitle. Depends on nothing.
2. **FE — actions placement** (S): Re-run / Re-run failed / Cancel / downloads move to a right-aligned action group in the header card or the tab bar (decide with 02). Risk: the header gets crowded on narrow screens; wrap actions below at < 900px.
3. **FE — document title** (S): set `document.title` from status + suite + short id.
4. **Tests** (S): render passed / failed / running / no-variant / tag vs feature suite; snapshot the selector line.

Risk: very long tag expressions. Decide: wrap (preferred, it is the thing people check) with `overflow-wrap:anywhere`, never truncate the tag part.

## Acceptance checks

- A finished failed run shows, in this order: breadcrumb with short id, a FAILED pill, variant pill (if any), platform pill, title, one selector line, and the final duration with caption "duration".
- A tag-selected run shows the full tag expression exactly as stored (parentheses and `and not` included).
- While the run is in flight, the duration ticks at least once per second and the caption reads "elapsed".
- The status pill reads correctly with colour removed (greyscale screenshot test).
- `document.title` begins with the status word.
