# 05 — A finished (failed) run: overview, scenarios, log at the failure, cinema replay

Research on the reference farm's run-detail page for a run that has **finished and failed**: what the person who opens it the morning after sees, and how they get from "it failed" to "this line, this screen, this step". Built from six photographs of the screen, checked against our code (`backend/src/modules/execution`, `frontend/src/features/execution`) and against comparable tools.

No organisation, product, host or people names are carried in. "The app" is the app under test, "variant A" is the reference's entity/variant pill, "an agent host" is the machine the device sat on.

## Photos covered

| Photo | What it shows |
|---|---|
| 20261203_192120 | Overview tab: header, info card, TEST SUMMARY tiles, run-level error banner, stage table |
| 20261203_192123 | Scenarios tab: summary bar, filter chips, list with passed and failed rows (collapsed) |
| 20261203_192126 | Scenarios tab: one failed row expanded (timing line, error box with log-line link, failure screenshot) |
| 20261203_192129 | Close-up of 192126: chips, pills, error box, screenshot border, first step line |
| 20261203_192133 | Log tab opened from the error link: failure chip, line count, paging, highlighted line, page-source dumps |
| 20261203_192210 | Cinema tab after the run: "Replay (steps)", scenario 2 of 11, failure screenshot, steps with the failing one highlighted |

## Components

| # | Component | One line |
|---|---|---|
| 01 | [Finished run header](01-finished-run-header.md) | Status / variant / platform pills, suite title, full tag expression · device · host · branch, final duration |
| 02 | [Run tabs and copy link](02-run-tabs-and-copy-link.md) | Overview · Scenarios *passed/total* · Log · Cinema, plus Copy link — every view is addressable |
| 03 | [Run info card](03-run-info-card.md) | Device, branch, started (absolute), duration, triggered by (avatar) |
| 04 | [Test summary tiles](04-test-summary-tiles.md) | Five tiles: passed / failed / broken / skipped / total, coloured numbers, zero tiles kept |
| 05 | [Run-level error banner](05-run-error-banner.md) | One red box with the run's terminal error ("process exited with code 1") |
| 06 | [Stage table](06-stage-table.md) | Stage · status pill · duration · logs · error, error text on the failing stage |
| 07 | [Scenario summary bar and filter chips](07-scenario-summary-and-filters.md) | "Scenarios finished 11 / 11", passed / failed / broken, two-colour bar; chips where Failed includes broken |
| 08 | [Failed scenario row (collapsed)](08-failed-scenario-row.md) | Pill, name, failing step in red, one-line error, per-row evidence and step counts, duration, chevron |
| 09 | [Expanded failure](09-expanded-failure.md) | "Started · took", error box with "View in log (line N) →", failure screenshot, step list |
| 10 | [Log viewer at the failure](10-log-viewer-at-failure.md) | Failure chip, back to end, line count, load older, download, highlighted line, wrapped page-source dumps |
| 11 | [Failure → log line mapping (backend)](11-failure-to-log-line-mapping.md) | How a scenario failure gets a reliable line number in a 25k-line log; not visible, but everything in 09/10 depends on it |
| 12 | [Cinema replay](12-cinema-replay.md) | "Replay (steps)", scenario n of m, prev/next/fullscreen, outcome bar, failure screenshot frame, steps with the failing step highlighted |
| 13 | [Status vocabulary: broken vs failed](13-status-vocabulary-broken-failed.md) | Cross-cutting: the reference counts *broken* separately, then labels and colours it as *failed* in three places |

## What matters most (ranked)

1. **Error → exact log line, both ways** (09, 10, 11). The single biggest time-saver on this page: one click from the scenario error to the highlighted line in a 24,234-line log, with the stack trace living in the log rather than in a modal. We have none of it; our log viewer loads the whole file into one `<pre>` with no line numbers (`LogViewer.tsx:66-72`, `execution.api.ts:70-79`). The mapping is the hard part and needs a backend line index, not a regex in the browser.
2. **Log viewer that survives a real log** (10). 24k lines including single lines that are whole XML page-source dumps. Needs paging from the server and virtualised rendering, line numbers, and a target line highlighted with context above it.
3. **The collapsed failed row tells the story without expanding** (08). Failing step in red plus the one-line error plus "1 screenshot · 4 passed · 1 failed · 1 skipped". We open failed scenarios by default instead, which pushes a long list down the page.
4. **Tabs with addressable URLs and Copy link** (02). Our run detail is one long split page; the reference's link-to-the-failure workflow only works because the Log tab and the line are addressable.
5. **Cinema replay tied to scenarios** (12). Their replay is the failure screenshot and the step list per scenario, opened at a failed scenario. Ours is a frame player that, with the default cap (120 frames × 5 s = 10 min), cannot reach a failure that happens later in a 24-minute execute stage.
6. **One honest status vocabulary** (13). Keep broken apart from failed everywhere (count, pill, colour, filter), which we mostly already do — but our "broken" colour token is teal, not the amber our own comment claims.

Smaller but real: absolute start time and "triggered by" on the info card (03 — we show neither), and a run error banner that says *why* rather than the exit code (05).

## Cross-references

- Plan: `docs/reconciliation-plan-2026-11.md` §11.4 items 14 and 15 (error → log line; cinema synced to scenarios).
- Accountability: `docs/accountability-2026-11.html` page 8 rows "Error box links to the exact log line…" and "Cinema synced to scenarios…" (both marked gap), page 7 row "A cinema tab…" (marked done — but see 02: we have a panel, not a tab).
