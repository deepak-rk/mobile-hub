# 13 — Fire record and multi-target schedule (backend foundation)

Not a visible widget, but every component in this area (dots, chips, last run, past fires, expanded runs, targets, Run now) depends on it. Photos that prove the model: 20261203_192233 ("each fire launches 6 runs in parallel"; a fire row with "6 runs" and "206/406"), 192228 (a fire with only "2 runs").

## Purpose

Remember each fire as a thing of its own: when it happened, why (timer or Run now), which targets it tried, which runs it started, which it skipped and why. Without it, the scheduler can only say "last launch: started".

## What the reference implies

1. A schedule has **N targets** (device × variant × platform, each with its host, suite and tag).
2. A **fire** launches one run per target at once ("in parallel").
3. A fire is listed with aggregate pass rate, scenarios passed/total and run count; it can have **fewer runs than targets** (2 of 6), so non-launched targets exist but are not explained.
4. Manual fires (Run now) are fires too, indistinguishable in the UI.
5. The schedule's health = last 5 fires, threshold 80%.

## Proposed model (ours)

```
Schedule
  targets: ScheduleTarget[]            // 1..20; was `target`
  cadence, enabled, pausedUntil, jitterMinutes, owner, ...

ScheduleFire  (new collection)
  _id, scheduleId, machineIds[]        // machineIds: hosts involved (multi-host rule)
  firedAt, gridAt                       // actual vs planned time (jitter)
  source: 'schedule' | 'manual', triggeredBy
  groupId                               // shared by its runs (reuses run.groupId)
  targets: [{ index, machineId, deviceUdid, variant, suite,
              result: 'started'|'queued'|'skipped'|'failed', runId|null, message|null }]
  // no stored aggregates: computed from runs at read time until it is slow
```

Index `{ scheduleId: 1, firedAt: -1 }`. TTL: none at first (runs are kept; fires are small).

Why a separate collection rather than an array on the schedule: unbounded growth (2 fires/day ≈ 730/year) and concurrent writes from the tick.

## Interactions with what we have

- Claim: the tick claims a fire by advancing `nextRunAt` (`backend/src/modules/schedules/schedules.service.ts:200-213`). Insert the `ScheduleFire` **after** the claim, before launching runs, so a crash leaves an honest record ("0 of 6 started") instead of nothing. Keep "missed fires are skipped, not replayed" (`cadence.ts:84-95`).
- Launch: loop targets calling `triggerExecutionRun` with `source:'schedule', scheduleId, groupId` (already supported, `backend/src/modules/execution/execution.service.ts:90-93, 229-231`). `DuplicateRunError` per target → `skipped` with message (today the whole schedule is skipped, `schedules.service.ts:164-165`).
- Conflict guard (`schedules.service.ts:56-70`): must loop all targets and compare against every other schedule's targets on the same `(machineId, deviceUdid)`; the index on `target.machineId, target.deviceUdid` (`schedule.model.ts:69`) becomes a multikey index on `targets.machineId, targets.deviceUdid`.
- Prewarm (`schedules.service.ts:172-190, 238-259`): per target; the `prewarm` field becomes per target (or moves into a per-fire prewarm record).
- `lastOutcome` / `lastRunId` (`schedule.model.ts:35-36`) become derivable from the latest fire; keep them during migration, then drop.
- Activity: one entry per failed fire (dedupe key already per fire, `schedules.service.ts:224`), listing failed targets.
- Runs list: a "Source" column already shows schedule (`docs/accountability-2026-11.html:366`); link it to the fire.

## Migration

`targets = [target]` for every existing schedule, in one idempotent startup migration or a script; the API accepts `targets` only after migration; the frontend type changes at the same time. Existing runs with `scheduleId` but no fire: show them under a synthetic "earlier runs" group, or backfill one fire per run (simple: each old run = one 1-target fire).

## Our status

**Missing.** One target (`schedule.model.ts:30`), one last outcome, no fire collection. Plan 11.5 item 17 and accountability page 8 row "several targets per schedule" (G) and "Past fires" (G) (`docs/accountability-2026-11.html:417-418`) track it.

## Research

- Kubernetes CronJob → Job → Pods is the same three-level model (schedule → fire → runs), with `successfulJobsHistoryLimit` bounding history and `concurrencyPolicy` (Allow / Forbid / Replace) defining what happens when the previous fire is still running. We implicitly use "Forbid per target" via DuplicateRunError; make the policy explicit. https://kubernetes.io/docs/concepts/workloads/controllers/cron-jobs/#concurrency-policy
- Buildkite: one build, many jobs, each with its own agent and state; the build's state is derived from jobs. https://buildkite.com/docs/pipelines/defining-steps
- GitHub Actions matrix: one workflow run, N jobs; a run lists jobs that were skipped with a reason — the reference lacks this.

## Realistic build plan

| # | Ticket | Size | Depends on | Risk |
|---|---|---|---|---|
| T1 | BE: `targets[]` on schedule + migration + validation of every target (`validateTarget` per item) + API/FE type change | L | none | Touches every service function and test; do it alone, in one PR |
| T2 | BE: `ScheduleFire` model + write on claim + per-target launch results | M | T1 | Crash between claim and insert loses the record — insert in the same step as claim or right after, test with a thrown launcher |
| T3 | BE: conflict guard over all targets; multikey index | M | T1 | Quadratic over targets × others; fine at lab scale (≤ 100 devices) |
| T4 | BE: per-target prewarm | M | T1 | none |
| T5 | BE: read APIs — list summary (last 5 fires per schedule), fires page, fire detail (07, 08) | M | T2 | Aggregation correctness with null testSummary |
| T6 | BE: concurrency policy per schedule (default Forbid per target) documented | S | T2 | none |
| T7 | Tests (MongoDB): two ticks racing still produce one fire record; partial launch recorded; migration idempotent; old runs grouped | M | T1-T5 | none |

Total realistic size: 2-3 weeks of focused work for one developer including tests, before the UI pieces (02-08) can show real data.

## Acceptance checks

- A schedule with 6 targets fires once and produces one fire record with 6 target entries and up to 6 runs sharing one `groupId`.
- If 4 targets are busy, the fire record says 2 started, 4 skipped, each with a reason.
- Two hubs ticking at the same time produce exactly one fire record (MongoDB test).
- Existing one-target schedules keep firing unchanged after migration.
- Run now creates a fire with `source:'manual'` and `triggeredBy` = the clicking user.
