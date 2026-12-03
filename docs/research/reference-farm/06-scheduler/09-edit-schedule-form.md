# 09 — Edit schedule form (container)

Photo: 20261203_192245 (blurry; text partly read, layout clear). The form's lower half (targets section, Save/Cancel) is below the visible area.

The individual fields have their own files: cron + reading + presets (10), time zone, jitter, pause until (11), owner (12). The scheduling assistant button is covered by the other researcher.

## Purpose

Change a schedule's name, timing, owner and targets in one place, without leaving the scheduler.

## Anatomy

The form **replaces the detail pane** (inline, not a modal); the list and toolbar stay visible on the left and above.

1. **Title** — "Edit schedule", bold, top-left of the pane.
2. **Subtitle** — "Update timing and devices for this schedule.", regular, dimmer.
3. **Close ×** — top-right corner of the pane.
4. **SCHEDULE NAME** — uppercase letter-spaced label with a **red asterisk** (required); full-width text input with the current name.
5. **CRON EXPRESSION** * — label + full-width **monospace** input (component 10).
6. **Live reading** — light-blue clock icon + text in light blue under the cron input (component 10).
7. **Scheduling Assistant** button — solid blue, icon at left (out of scope here).
8. **Preset chips** — a row of small outlined buttons (component 10).
9. **TIMEZONE** — label (no asterisk) + full-width input (component 11).
10. **JITTER (MINUTES, 0–30)** and **PAUSE UNTIL** — two inputs side by side; jitter is the wider (~60%) (component 11).
11. **Owner** — label in **sentence case** ("Owner"), unlike every other label, which is uppercase: an inconsistency. Chip + search + hint (component 12).
12. **Targets section** — a bordered box beginning with a "RUNNER" pill and "6 targets" (cut off). Implies the targets are edited here too (add/remove devices), grouped under the Runner execution.
13. Save / Cancel — **not visible** in the photo; presumably at the bottom. A long form with the only Save below the fold is a usability risk.

## States and variants

| State | Seen? |
|---|---|
| Edit existing (prefilled) | SEEN 192245 |
| New schedule (empty, from toolbar) | INFERRED |
| Duplicate (prefilled, "copy" name) | INFERRED |
| Invalid cron | INFERRED: reading should turn into an error |
| Save in progress / saved / conflict (another schedule on the same device within the window) | INFERRED; ours returns 409 `SCHEDULE_CONFLICT` today (`backend/src/modules/schedules/schedules.service.ts:29-37`) |
| Unsaved changes on close | INFERRED; needs "Discard changes?" |
| Viewer | form not reachable | INFERRED |

## Interactions

- Fields validate as you type (cron reading updates live).
- × closes and returns to the detail; Esc should do the same (with a discard check).
- Presets fill the cron input.
- Scheduling Assistant opens the modal (other researcher).

## Data it needs

Fields: name, cron, timeZone, jitterMinutes, pausedUntil, owner, targets[]. Ours accepts name, enabled, target (one), cadence (`backend/src/modules/schedules/schedules.routes.ts:20-30`) with a `.strict()` allow-list for PATCH (`:30`) — new fields must be added to that allow-list deliberately (lesson: never `$set` a raw body, `schedules.service.ts:91`).

## Copy

- Title "New schedule" / "Edit schedule" / "Duplicate schedule".
- Subtitle as seen is fine: "Update timing and devices for this schedule."
- Required marker: asterisk plus a legend "* required" (asterisk alone is not explained).
- Conflict error inline at the top and next to the cron field: "Clashes with {other} on {device}: 13:40 vs 13:52 on Thu. Move one of them, or open the Scheduling Assistant."

## Our status

**Missing as an edit form.** We have a create-only dialog "Schedule this run" opened from the Trigger form (`frontend/src/features/schedules/components/ScheduleDialog.tsx:21-129`, title at `:70`): name, Repeat (weekly days + time, or every N minutes), the browser's zone shown as a hint (`:10-16, 108`), errors shown (`:121-125`). No way to edit timing, target or name after creation; `PATCH` is only used for enabled (`frontend/src/features/schedules/pages/SchedulesPage.tsx:104`).

## Research

- Inline edit in the detail pane (rather than a modal) keeps the list visible for comparison; good for a master-detail screen. Keep the form's actions sticky at the bottom of the pane so Save is always visible.
- Form accessibility: labels bound to inputs, `aria-required`, errors linked with `aria-describedby`, focus moved to the first error on submit (WCAG 3.3.1, 3.3.3). https://www.w3.org/WAI/tutorials/forms/
- Required indicator explanation: https://www.w3.org/WAI/tutorials/forms/labels/#indicating-required-fields

## Realistic build plan

| # | Ticket | Size | Depends on | Risk |
|---|---|---|---|---|
| T1 | FE: `ScheduleForm` (new/edit/duplicate modes) rendered in the detail pane; sticky Save/Cancel; dirty check on close | M | 02-T1 | Reuse, do not fork, the current dialog's logic |
| T2 | FE: name + cadence fields reusing what `ScheduleDialog` has; replace the dialog with the form (Trigger's "Schedule…" opens New prefilled with the trigger's target) | M | T1 | Keeps one path for creation |
| T3 | BE: extend `createBody`/`patchBody` allow-list with new fields as they land (cron, jitter, pausedUntil, owner, targets) | S each | 10-13 | Each field needs a migration default |
| T4 | FE: map 409 SCHEDULE_CONFLICT to an inline error near the cron field | S | T1 | none |
| T5 | Tests: RTL create/edit/duplicate; dirty-close prompt; conflict shown inline; route tests reject unknown fields | M | T1-T4 | none |

## Acceptance checks

- Edit opens prefilled; Save applies; the detail shows the new values without reload.
- Closing with unsaved changes asks first; Esc behaves like ×.
- Save is visible without scrolling at 768 px height.
- A PATCH with an unknown field is rejected (400), not stored.
- A conflicting edit keeps the form open with the conflict explained next to the cron field.
