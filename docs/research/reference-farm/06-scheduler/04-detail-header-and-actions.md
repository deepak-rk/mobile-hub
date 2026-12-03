# 04 — Detail header: identity chips and actions

Photos: 20261203_192233 (sharpest), 192228, 192237, 192239, 192221 (Run now in a pressed/glare state).

## Purpose

Tell the user exactly what this schedule runs (kind, suite, branch, tag), who owns it, and let them act on it now: run it, warm the devices, edit, copy, delete.

## Anatomy

Top of the right-hand detail pane.

**Line 1 (left)**
1. **Enable switch** — green pill switch, then the word "On" in small green text. (Paused would presumably read "Off"/"Paused"; not seen.)
2. **Schedule name** — large, bold, white (the largest text in the pane).

**Line 2 (chips, left, under the name)**
3. **Kind pill** — "RUNNER": solid bright-blue fill, white uppercase, small, letter-spaced. Says the schedule launches a Runner execution (a saved multi-target execution definition) rather than a single ad-hoc run.
4. **Execution name** — plain text, regular weight (the saved Runner execution's name). No pill.
5. **Link explanation pill** — "Feeds a Runner execution": grey-blue filled pill, small bold text. Explains the relationship in words, next to the name it refers to.
6. **Owner pill** — outlined, rounded; white circle avatar at left, then "{person} · {team}" in bold. The team is part of the owner label.
7. **Branch pill** — outlined; git-branch icon, branch name in a slightly condensed/mono-like face.

**Line 3 (chips)**
8. **Suite pill** — outlined; stacked-layers icon, suite name.
9. **Tag pill** — outlined; tag icon, "@Tag" (tags are shown with a leading "@").

**Actions (right, same line as the name)**, all the same height, rounded rectangles:
10. **Prewarm now** — outlined, flame icon. Installs/readies the app on all targets ahead of time.
11. **Run now** — the primary: solid light-blue fill, play icon, white text. In 192221 the label is washed out by glare or a pressed state.
12. **Edit** — outlined, pencil icon. Opens the edit form in place of the detail (component 09).
13. **Duplicate** — outlined, copy icon.
14. **Delete** — outlined, icon-only trash can. No label; it is visually the least prominent, which is right for a destructive action.

## States and variants

| State | Look | Seen? |
|---|---|---|
| Enabled | green switch, "On" | SEEN all detail photos |
| Paused | switch off, label "Off"/"Paused" | INFERRED |
| Run now in flight | pressed/disabled look | Possibly SEEN 192221 (washed-out label) |
| A fire already running | Run now should warn ("A fire is running; start another?") or be disabled | INFERRED. The pending fire at 07:17 PM is off the 13:40/22:40 grid, so it was itself a Run now (192228). Manual fires look identical to scheduled fires in past fires — no "manual" marker |
| Prewarm in progress / done | not seen; readiness column of targets (component 06) probably reflects it | INFERRED |
| Viewer (no rights) | actions hidden or disabled | INFERRED |
| Delete confirmation | not seen | INFERRED; must exist |
| Kind other than Runner | Only "RUNNER" seen; another kind (single run) is implied by having a kind pill at all | INFERRED |

## Interactions

- Switch: pause/resume (same as the row toggle; both must stay in sync).
- Run now: starts a fire immediately for all targets, recorded as a fire (it appears in Past fires).
- Prewarm now: install/check the app on every target device now, regardless of the 30-min timer.
- Edit: swaps the detail pane for the edit form (192245); × closes it.
- Duplicate: creates "{name} (copy)", probably paused, and opens it for edit (INFERRED).
- Delete: confirm, then remove; the list selection moves to the next row.
- Owner pill: could link to the owner's other schedules (filter by owner).
- Branch/suite/tag pills: could filter the list. Not seen.

## Data it needs

| Field | Ours |
|---|---|
| kind (runner vs single) | Missing; we only have single runs. Runner executions (saved definitions) are plan 11.6, not built (`docs/reconciliation-plan-2026-11.md:290-291`) |
| execution name | Missing (same reason) |
| owner (person + team) | Missing; `createdBy` is a user id (`backend/src/modules/schedules/schedule.model.ts:29`); users have `name, email, role`, no team (`backend/src/modules/auth/user.model.ts:6-9`) |
| branch, suite | `target.branch`, `target.suite` (`schedule.model.ts:15, 17`) |
| tag | Missing as its own field; our suite string can already be a tag selector (plan line 85) |
| Run now | Missing endpoint |
| Prewarm now | Missing endpoint; the prewarm function exists (`backend/src/modules/schedules/schedules.service.ts:172-190`) and runs only on the timer (`:238-259`) |
| Duplicate | Missing (can be done client-side by POSTing a copy) |
| Delete | `DELETE /api/schedules/:id` (`backend/src/modules/schedules/schedules.routes.ts:52-56`) |

## Copy

- "Feeds a Runner execution" → generic: "Runs the saved execution {name}".
- Run now confirm when a fire is in progress: "A fire started {time} is still running ({n} of {m} runs). Start another now?"
- Delete confirm: "Delete schedule {name}? Past fires and their runs are kept." (They should be: runs are history.)
- Prewarm now result: "Prewarm started on 4 devices · 2 skipped (busy) · 0 failed".

## Our status

**Partial.** Our list row has Pause/Resume and Delete (`frontend/src/features/schedules/pages/SchedulesPage.tsx:99-118`); **delete has no confirmation** (`:114`, mutates on click). No detail pane, no chips, no Run now / Prewarm now / Duplicate / Edit (there is no edit UI at all; `PATCH` exists at `schedules.routes.ts:44-50` but the frontend only uses it for enabled). Accountability rows 418-420 on page 8 already list these as gaps.

## Research

- GitHub Actions has "Run workflow" (`workflow_dispatch`) next to scheduled workflows, and manual runs are labelled with their event ("Manually run by …") in the run list — we should label fire source (scheduled vs manual) on fire records; the reference does not.
  https://docs.github.com/en/actions/using-workflows/manually-running-a-workflow
- Kubernetes CronJobs have no native "run now"; the idiom is `kubectl create job --from=cronjob/x`, which creates a Job marked as manually created — same idea: a manual fire is a normal fire with a source flag. https://kubernetes.io/docs/concepts/workloads/controllers/cron-jobs/
- Destructive actions: icon-only buttons need an accessible name ("Delete schedule {name}"); we already do this (`SchedulesPage.tsx:112`). Confirmation dialog per ARIA APG alertdialog: https://www.w3.org/WAI/ARIA/apg/patterns/alertdialog/
- Chips that are not interactive should not look like buttons; if they filter, make them real buttons/links with focus styles.

## Realistic build plan

| # | Ticket | Size | Depends on | Risk |
|---|---|---|---|---|
| T1 | FE: detail pane header — switch, name, chips (branch, suite, tag, owner when present), action bar | M | 02-T1 | Wrapping on narrow widths |
| T2 | BE: `POST /api/schedules/:id/run` — creates a fire with `source: 'manual'`, launches all targets via the same path as the tick; 409 if a fire is still running unless `force` | M | 13 | Must share code with the tick so manual and scheduled fires never diverge |
| T3 | BE: `POST /api/schedules/:id/prewarm` — runs `defaultPrewarm` per target now, returns per-target result | S | 13-T1 (targets array) | Busy/offline devices: report, do not fail |
| T4 | FE: Run now (primary) + Prewarm now with result toast; disable while pending | S | T2, T3 | none |
| T5 | FE: Duplicate — POST a copy named "{name} (copy)", **paused** (avoids an instant conflict 409 on the same devices), open it in edit | S | 09 | none |
| T6 | FE: Delete with confirmation dialog; fix the current unconfirmed delete in the table too | S | none | none — can ship today |
| T7 | BE+FE: kind/execution chips once saved Runner executions exist | M | plan 11.6 | Out of order risk: do not fake "RUNNER" before it exists |
| T8 | Tests: route tests for run/prewarm (role guard, 409 when running, fire record written); RTL for confirm-delete and disabled states | M | T2-T6 | none |

## Acceptance checks

- Run now creates exactly one fire record, marked manual, with one run per enabled target, and it appears at the top of Past fires within one refresh.
- Run now while a fire is running asks for confirmation; declining starts nothing.
- Prewarm now reports a per-device result and never blocks on a busy device.
- Duplicate creates a paused copy and does not return a 409.
- Delete asks first; after deleting, past runs of that schedule still open from Execution history.
- A viewer sees no enabled Run now / Edit / Delete; the API refuses them with 403.
