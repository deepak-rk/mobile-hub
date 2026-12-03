# 08 — Expanded fire: per-run rows

Photos: 20261203_192233 (a finished 50% fire expanded, 4 rows visible), 20261203_192239 (the running fire expanded, 5 rows visible). Both cut off at the bottom of the screen.

## Purpose

From a fire, get to each of its runs: which device failed, how badly, and open the run, its log or its report in one click.

## Anatomy

Rows appear under the expanded fire, indented to align with the fire's content, no box of their own.

1. **Platform icon** — Android or Apple glyph.
2. **Variant** — app icon + bold uppercase variant label (same as the targets list).
3. **Device** — monospace device name.
4. **Run status pill** — uppercase, letter-spaced, small:
   - "FAILED": **solid orange fill**, light text (192233). Every visible run of the 50% fire is FAILED: the run status is "any scenario failed", so a fire can be 50% pass with all runs failed.
   - "EXECUTING": **outlined** pill, cream/white border and text, no fill (192239).
5. **Per-run bar** — same stacked-bar style as the fire row but shorter, mostly cream/light with an orange segment at the right in 192233. Colours are washed out by angle; segments likely match the fire bar.
6. **Count** — monospace "1/68", "52/65", "52/70", "46/65" (passed/total for that run). The first one (1 of 68) is a near-total failure that the fire-level 50% hides.
7. **Actions** (right aligned):
   - **Open** — outlined small button with an external-link icon (opens run detail).
   - **Log** — icon-only button (list/lines icon).
   - **Report** — icon-only button (document icon). **Shown only for finished runs**: executing runs (192239) have Open + log only.
8. While executing: no bar, no count (192239).

Small grains:
- **Run order is not target order.** Both expanded fires list runs in the same order, which is the reverse of the Targets list (last target first). Probably sorted by creation time descending. A user comparing a run with its target row has to search. Keep target order.
- The two icon-only buttons have no visible label; in the photo they are not distinguishable without hovering.

## States and variants

| Run state | Pill | Bar/count | Actions | Seen? |
|---|---|---|---|---|
| Executing | outlined "EXECUTING" | none | Open, Log | SEEN 192239 |
| Failed | orange "FAILED" | yes | Open, Log, Report | SEEN 192233 |
| Passed | green "PASSED" | yes | Open, Log, Report | INFERRED |
| Queued (device busy) | ? | none | Open | INFERRED |
| Preparing / installing | ? | none | Open, Log | INFERRED |
| Infra failure (never reached tests) | must differ from FAILED | none | Open, Log | INFERRED |
| Cancelled | ? | partial | Open, Log | INFERRED |
| Target not launched (skipped) | should appear as a row with the reason | none | none | INFERRED, not in reference |

## Interactions

- Open → run detail page (same tab probably; the icon suggests new tab — unclear).
- Log → run log viewer; Report → run's HTML report.
- Live: executing rows flip to their final state as runs end.

## Data it needs

| Field | Ours |
|---|---|
| runs of a fire | Runs with `scheduleId` (`backend/src/modules/execution/execution-run.model.ts:141-143`); grouping per fire missing (component 13) |
| status | `RunStatus` queued / preparing / running / passed / failed / cancelled (`execution-run.model.ts:14`) plus `failure.kind` (test vs infra, `:17-29, 97`) — richer than the reference |
| passed/total | `testSummary` at the end (`execution-run.model.ts:118`). Live counts during the run come from the scenario-status board (`docs/reconciliation-plan-2026-11.md:85`) |
| device, platform, variant | run record target fields |
| Open / Log / Report | run page `/execution/:id` (linked today at `frontend/src/features/schedules/pages/SchedulesPage.tsx:21`), `GET /:id/logs` and `GET /:id/report` (`backend/src/modules/execution/execution.routes.ts:501, 539`) |

## Copy

- Status words as we already use for runs; for infra failures "Did not reach tests" (matches our failure-kind split).
- Skipped target row: "Not started — device busy with {other run}".
- Accessible names: "Open run {short id}", "Log for run on {device}", "Report for run on {device}".

## Our status

**Missing** (no fires). The building blocks exist: run status, failure kind, testSummary, log/report endpoints, short run ids (plan item 17 done, `docs/reconciliation-plan-2026-11.md:234`).

## Research

- Buildkite and GitHub Actions matrix jobs show child jobs in definition order with status icon + duration — keep target order.
- Show the run's failure kind: Allure and our own analytics separate product failures from broken/infra; the reference's single "FAILED" loses that.
- Icon-only buttons need `aria-label` and a tooltip on hover/focus (WCAG 2.5.3 label in name, 1.1.1 text alternatives).
- Outlined vs filled pills (executing vs failed) is a good non-colour cue; keep it.

## Realistic build plan

| # | Ticket | Size | Depends on | Risk |
|---|---|---|---|---|
| T1 | BE: fire detail `GET /api/schedules/:id/fires/:fireId` — runs in target order + skipped targets with reason | S | 13 | none |
| T2 | FE: run rows — platform, variant, device, status pill (filled final / outlined in-progress), bar + count, Open / Log / Report (report only when finished) | M | T1, 07-T4 | none |
| T3 | FE: link to the combined report for the fire if runs share a groupId (`/:id/combined`, `execution.routes.ts:300`) | S | T1 | Combined report must accept a group id; check before promising |
| T4 | Tests: ordering by target, report action hidden while running, infra failure wording | S | T2 | none |

## Acceptance checks

- Expanded runs appear in the same order as the Targets list.
- A run still executing shows no Report button and no count.
- A run that failed before tests started reads differently from one whose tests failed.
- A target that was not launched in that fire appears with its reason.
- Each icon button has a tooltip and an accessible name naming the device.
