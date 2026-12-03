# 01 — Execution header toolbar, KPI tiles and runs-today summary

Photos: 191929 (full), the main-nav count badge is also visible on 191939–192103.

## Purpose
Answer "what is the lab doing right now, and is today going well?" in one glance before the user reads any run: how many runs are live, how many wait for a device, how recent runs went, and today's volume/pass/average duration. The toolbar also holds the page-wide search, filters and the two ways to start work.

## Anatomy
Main navigation (shared header, only the Execution-specific part):
1. **Nav count badge** — the "Execution" nav item carries a small filled amber circle with a number (6 on 191929, 1 on 191939 onwards). It counts live runs. The active nav item has a blue underline. Badge is present on every page, so the count is visible from Devices/Builds too.

Page header row (left to right):
2. **Page title** "Execution" — large, bold, white, sentence case. No subtitle.
3. **Search box** — outlined, magnifier icon, placeholder "Search run ID, suite, branch, device…" (truncated with an ellipsis in the photo).
4. **Entity filter** — outlined select, "Entity: All" + chevron. ("Entity" is the reference's name for our `variant`.)
5. **Status filter** — outlined select, "Status: All" + chevron.
6. Thin vertical divider.
7. **"+ New run"** — outlined secondary button with a plus icon.
8. **"▶ Start"** — filled primary blue button with a play icon. Two ways to begin: one opens the form, one presumably starts with defaults/last preset (INFERRED; not exercised in the photos).

KPI tile row (four equal tiles + a summary box):
9. **Running** tile — dark card, amber outline, thick amber left bar; big white number "6", amber label word "Running", grey caption "Live executions".
10. **Queued** tile — blue outline and left bar; "0", blue "Queued", caption "Waiting for device".
11. **Passed** tile — green outline/tint and left bar; "0", green "Passed", caption "Last 50 runs".
12. **Failed** tile — red outline, reddish tint, left bar; "194", red "Failed", caption "Needs attention".
13. **Runs-today summary** (right, no tile chrome, own thin outline): bold "66 runs today · 0% pass", second line grey "Avg 46m 41s".

Typography: numbers ~2× label size, bold; label words coloured by state; captions small grey. All tiles keep their colour at zero ("0 Queued" stays blue, "0 Passed" stays green).

## States and variants
| State | Look | Evidence |
|---|---|---|
| Live runs present | Amber nav badge with count; Running tile amber | SEEN 191929 |
| Zero in a tile | Tile keeps full colour, number 0 | SEEN 191929 (Queued 0, Passed 0) |
| Bad day | "0% pass" in the summary, Failed 194 | SEEN 191929 |
| No live runs | Nav badge hidden | INFERRED (badge is a count; never seen at 0) |
| Loading | Not seen | INFERRED: skeleton numbers |
| Filters applied | Not seen | INFERRED: select label changes ("Status: Failed") |

Small grains worth noting:
- **Windows do not agree.** Passed says "Last 50 runs" but Failed shows 194, which cannot be inside a 50-run window. The Failed tile is probably all-time or today-plus-history. A reader comparing the two tiles is misled. We should not copy this: every tile states its window and uses the same one, or the caption says the difference.
- "0% pass" next to "66 runs today" while 6 are still running: the pass rate counts in-flight runs as not-passed (INFERRED) or only counts finished ones (unclear). Our `todayKpis` returns null ("no runs yet") rather than 0 % when nothing finished — keep that rule.
- The Running tile is the only one with an outline matching its bar on all sides; it reads as "selected/active".

## Interactions
- Search filters the visible runs as you type (INFERRED).
- Entity/Status selects filter the lists below (INFERRED).
- Tiles are probably clickable shortcuts to the matching filter (INFERRED; no hover seen).
- "+ New run" / "Start" go to the trigger flow (INFERRED).
- Counts update live (the nav badge changed from 6 to 1 between 191929 and 191939 as runs finished or the user's view changed).

## Data it needs
- Running / queued counts: `executionruns` with `status in (preparing, running)` / `queued` — we have these (`frontend/src/features/execution/pages/RunListPage.tsx:94-95`).
- Passed / failed: needs a stated window. We count over whatever the list query returned (`RunListPage.tsx:96-97`), which is the page's history array, not "last 50" nor "today".
- Runs today, pass %, average duration: `analytics` daily aggregates (`totalRuns`, `passedRuns`) exist (`frontend/src/features/execution/lib/kpis.ts:502-514`); average duration per day is not in the aggregate as far as the frontend type shows — needs `avgDurationMs` or computing from `startedAt/endedAt`.
- Nav badge: same in-flight count, needed app-wide (AppShell), so it needs a light endpoint or a shared query (`GET /execution?status=inflight&countOnly`), not the full run list on every page.

## Copy
- Captions are one short line under each label: "Live executions", "Waiting for device", "Last 50 runs", "Needs attention".
- Summary uses middle dots: "N runs today · X% pass", "Avg 46m 41s".
- Generic wording to adopt: name the window in the caption ("last 50 runs", "today"). When there is nothing to measure, say so ("no runs yet"), never "0%".

## Our status
**Partial.**
- Counts exist as a compact `Readout` in the page header, not as tiles: `RunListPage.tsx:92-99`. This was a deliberate design decision (`docs/reconciliation-plan-2026-11.md` §10.3 "item 9 is met by the readout row; direction-plan replaces hero tiles").
- Today's KPIs exist as meters, but only on the Trigger tab: `RunListPage.tsx:123`, `components/KpiMeters.tsx:370-398`. Average duration is missing.
- Search box: Missing (filters exist: project, device, suite, variant, group — `components/RunFilterBar.tsx`). Status filter: Missing on the list (tabs split by status instead).
- Nav count badge: Missing — `frontend/src/app/AppShell.tsx:26` is a plain link.
- "Start with defaults": Missing (presets exist: `hooks/useRunPresets.ts`).

## Research
- Status-at-a-glance tiles are the standard CI dashboard opener (GitHub Actions run summary, Buildkite pipeline header with running/scheduled counts: https://buildkite.com/docs/pipelines/dashboard-walkthrough). Jenkins' build queue / executor panel is the same idea (https://www.jenkins.io/doc/book/using/).
- Colour must not be the only signal (WCAG 2.2 SC 1.4.1, https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html): the reference does carry the state word ("Running") next to the number, which passes. Keep the word.
- A live count in the nav must not be announced on every change (noisy); if announced, use `aria-live="polite"` on a visually hidden summary and throttle. An accessible name like "Execution, 6 runs live" on the link is better than a bare number (https://www.w3.org/WAI/ARIA/apg/practices/names-and-descriptions/).
- Amber text on dark blue needs checking against 4.5:1 (SC 1.4.3) for the small caption; the large number is fine at 3:1.

## Realistic build plan
1. **FE: nav live-count badge** (S). Shared query of in-flight count, polled 10 s or invalidated by the run stream; badge hidden at 0; accessible name. Depends on 2.
2. **BE: `GET /execution/summary`** (S): `{ running, queued, passedWindow, failedWindow, window: 'last50'|'today', todayRuns, todayPassRate|null, todayAvgMs|null }`. One aggregate query; cheap enough for app-wide polling. Risk: today's boundary must use the org's timezone, not UTC (we already slice ISO dates in `kpis.ts:374`, which is UTC — a real bug for non-UTC labs).
3. **FE: decide tiles vs readout** (S). The readout decision stands; add the window to each label ("passed · last 50") and the today summary (runs, pass %, average) to the Current tab, not only Trigger.
4. **FE: search box** over run id / suite / branch / device (M): server-side `q` param with an index on those fields; client-only filtering breaks once history is paginated.
5. Tests: summary endpoint unit test with fixed clock and timezone; FE test that zero shows "0" and no-data shows "—".

## Acceptance checks
- With 3 runs preparing/running, the nav item reads "Execution" with a badge "3" on every page; at 0 the badge is absent.
- Every passed/failed count states its window, and both use the same window.
- A day with only in-flight runs shows "no runs finished yet", not "0% pass".
- "Today" is computed in the configured timezone (test with a run at 23:30 local).
- Search "a1b2" finds the run whose id ends in a1b2.
