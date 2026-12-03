# 06 — Scheduler (reference farm research)

Scope: the reference app's Scheduler tab under Execution — list, detail, past fires, edit form. The scheduling assistant modal is covered separately.

Photos covered (all `.webp`): 20261203_192221 (full screen, list + detail), 192224 (list close-up), 192228 (detail + past fires with bar colours), 192233 (a finished fire expanded), 192237 (past fires, four rows), 192239 (running fire expanded), 192245 (edit form, blurry).

Code checked: `backend/src/modules/schedules/*`, `frontend/src/features/schedules/*`, the run model and execution service for `source`/`scheduleId`/`groupId`, `docs/reconciliation-plan-2026-11.md` §11.5, `docs/accountability-2026-11.html` page 8 rows.

## Components

1. [Scheduler toolbar](01-scheduler-toolbar.md) — search, platform/variant/owner filters, All/Enabled/Paused, sort, counts, New schedule, Forecast.
2. [Schedule list row](02-schedule-list-row.md) — toggle, name, dots, device count + cadence, time to next fire, pass-rate chip, paused/no-data.
3. [Outcome dots and pass-rate chip](03-outcome-dots-and-pass-rate-chip.md) — shared indicators, colour bands, order, "≈".
4. [Detail header and actions](04-detail-header-and-actions.md) — kind/execution/owner/branch/suite/tag chips; Prewarm now, Run now, Edit, Duplicate, Delete.
5. [Schedule facts cards](05-schedule-facts-cards.md) — Schedule (words + cron + zone), Next fire, Last run, Last 5 fires.
6. [Targets list](06-targets-list.md) — platform, variant, device, host, suite/tag, readiness.
7. [Past fires list](07-past-fires-list.md) — status pill, time, stacked bar, passed/total, run count.
8. [Expanded fire runs](08-expanded-fire-runs.md) — per-run status, bar, count, Open / Log / Report.
9. [Edit schedule form](09-edit-schedule-form.md) — inline form container, validation, save/conflict.
10. [Cron field, reading, presets](10-cron-field-reading-and-presets.md) — model decision (structured times vs cron), describer, presets.
11. [Time zone, jitter, pause until](11-timezone-jitter-pause-until.md) — DST, deterministic jitter, auto-resume.
12. [Owner picker](12-owner-picker.md) — one owner, "Triggered by", directory search.
13. [Fire record and multi-target model](13-fire-record-and-multi-target-model.md) — backend foundation for everything above.

## What matters most (ranked)

1. **Multi-target schedules + fire records (13).** Without them there are no dots, chips, past fires or Run now. Largest and riskiest change; do it first, alone.
2. **Several times per day (10).** Almost every reference schedule fires twice a day; our weekly cadence allows one time. Small change, big gain, no new dependency.
3. **Past fires + expanded runs (07, 08).** The history users actually need; must explain partial launches and mark manual fires, which the reference does not.
4. **List row + shared indicators (02, 03).** Health at a glance; get the "no data is not 0%" rule right.
5. **Run now / Prewarm now / confirm-delete (04).** Confirm-delete is a fix we can ship today.
6. Edit form, owner, jitter, pause until, toolbar filters (09, 11, 12, 01) — useful, lower risk.

## Things the reference gets wrong (do not copy)

- The form's live cron reading drops the second hour ("At 01:40 PM" for `40 13,22 * * *`) while the card says "Daily 13:40, 22:40": two describers. Use one.
- 12-hour and 24-hour times mixed on one page.
- Fires with fewer runs than targets ("2 runs") are not explained; manual fires are not marked.
- Expanded runs appear in reverse target order.
- Paused uses a red toggle; the selected segment in the toolbar has unreadable contrast.
- "≈" appears on some pass rates and not others, unexplained.
