# Area 04 — Execution while running

The current-runs list and a run's detail page during a live run, including live Cinema. Read from 16 photographs of the reference farm, checked against our code (`frontend/src/features/execution`, `backend/src/modules/execution`).

## Components
1. [Execution header toolbar, KPI tiles, runs-today summary](01-execution-header-and-kpi-tiles.md) — search, filters, New run / Start, four state tiles, today's volume; nav live-count badge.
2. [Execution tab bar](02-execution-tab-bar.md) — Current runs / Trigger new / History / Runner / Scheduler, count pills, NEW badges, "RUNNING · n" section label.
3. [Running run card](03-running-run-card.md) — identity, device chip, four stage boxes, overall bar, last 5 log lines, Follow run, stop.
4. [Run detail header](04-run-detail-header.md) — stage-verb status pill, variant and platform pills, ticking elapsed, install sub-step bar with %, overall progress.
5. [Run detail tabs](05-run-detail-tabs.md) — Overview · Scenarios · Log · Cinema (live dot), Copy link.
6. [Overview info card and stage table](06-overview-info-card-and-stage-table.md) — device/branch/started/duration/triggered by; stage | status | duration | logs | error.
7. [Scenarios live summary](07-scenarios-live-summary.md) — "1 / ~70", passed/failed/pending, now running, estimate provenance, filter chips.
8. [Scenario row and live steps](08-scenario-row-and-live-steps.md) — status pill, attempt marker, "so far" timer, steps streaming into an expanded running scenario.
9. [Log tab tailing](09-log-tab-tailing.md) — TAILING · N lines, line numbers, severity colouring, wrap, download.
10. [Cinema loading skeleton](10-cinema-loading-skeleton.md) — single shimmer block.
11. [Cinema live](11-cinema-live.md) — live frame + running scenario and steps, ← → scenarios, F fullscreen, R resume live.
12. [Live step-event pipeline](12-live-step-event-pipeline.md) — backend: how step events get from the runner to the page (reporter, NDJSON, store, WebSocket).

## Photos covered
20261203_191929 (current runs), 191939 (overview, preparing), 191942 (scenarios, waiting), 191945 (log), 191950 (cinema skeleton), 191953 (cinema live, before first scenario), 192026 (overview, executing), 192031 and 192032 (scenarios live), 192037 (finished scenario expanded), 192038 (motion blur, nothing usable), 192042 (running scenario expanded), 192054 and 192056 (cinema live, executing), 192101 and 192103 (cinema fullscreen).

## What matters most
1. **Live scenarios on the run page (07, 12).** We already parse finished results during the run but only feed the status board; the run's Scenarios panel reads a folder that is filled after the run (`execution.routes.ts:653-659` vs `execution.service.ts:918-930, 1519`). Cheap fix, large effect.
2. **Live steps of the running scenario (08, 12).** Needs runner events (a WebdriverIO reporter injected via a wrapper config); Allure cannot provide them.
3. **Honest progress (04, 07).** "N / ~M" with the estimate's source stated; one progress model for bar and label (the reference's own bar contradicts its label).
4. **Cinema synced to scenarios (11).** We have a live stream and recorded frames; the missing part is the timeline beside them and scenario stepping.
5. **Log late-joiner backfill and line numbers (09).** Opening a live run today shows only lines received since the page opened.
6. Run detail as tabs (05); stage table with live "so far" (06); run cards on Current (03); header pills and ticking elapsed (04).
7. Lower: nav count badge, tile windows, search (01, 02); skeleton shape (10).

## About the cited links
Only https://webdriver.io/docs/customreporter/ was opened and read in this session. The Cucumber messages / cucumber-js formatter and allurectl links came from search results (titles and snippets seen, pages not opened). All other links (W3C WCAG/ARIA, MDN, NN/g, GitHub/GitLab/Buildkite docs, Sauce/BrowserStack, Playwright, Cypress, web.dev) are cited from prior knowledge and were not re-checked; treat their exact paths as likely but unverified.
