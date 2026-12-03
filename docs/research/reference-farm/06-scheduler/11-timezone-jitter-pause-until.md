# 11 — Time zone, jitter, pause until

Photo: 20261203_192245 (blurry). Related: the SCHEDULE card shows the zone after the cron (192233).

## Purpose

Three timing controls that make a schedule behave in the real world: run in the team's local time through DST changes, spread fires a little so many schedules do not start in the same second, and switch a schedule off until a known date (a release freeze, a lab move) without forgetting to switch it back on.

## Anatomy

1. **TIMEZONE** — uppercase label, no asterisk. Full-width text input showing "{Region/City} (your browser)". The suffix says the value was defaulted from the browser. Whether it is a free text field, a combobox or a select is not visible (no chevron seen; looks like a plain input).
2. **JITTER (MINUTES, 0–30)** — label carries the unit and the allowed range in brackets, uppercase. Number input, value "0". About 60% of the row width.
3. **PAUSE UNTIL** — label, no asterisk. A native date-time input showing the browser's placeholder "dd/mm/yyyy, --:-- --" (locale format; the 12-hour "-- --" AM/PM slot appears). Empty = not paused-until.

## States and variants

| Control | State | Seen? |
|---|---|---|
| Time zone | browser default with "(your browser)" | SEEN |
| Time zone | other zone chosen (suffix gone) | INFERRED |
| Time zone | invalid name | INFERRED; ours rejects unknown zones (`backend/src/modules/schedules/cadence.ts:15-22, 33`) |
| Jitter | 0 | SEEN |
| Jitter | out of range (31, −1) | INFERRED: field error |
| Jitter | > 0: next-fire card should say "around" | INFERRED |
| Pause until | empty | SEEN |
| Pause until | set in the future: list shows "Paused until {date}" | INFERRED |
| Pause until | in the past | INFERRED: refuse or ignore |
| Pause until vs the On switch | unclear how they combine | INFERRED — must be defined |

## Interactions

- Time zone: a searchable list of IANA zones (`Intl.supportedValuesOf('timeZone')`) with the browser zone first.
- Jitter: number stepper; out-of-range blocks Save.
- Pause until: date-time picker. When the date passes, the schedule resumes on its own, from the next grid fire (not catching up).

## Semantics to decide (not visible in the photo)

**Jitter.** Each fire starts at a random offset in [0, jitter] minutes after the grid time (or ± half). Rules that matter:
- Draw the offset once per fire and **store it**, so "Next fire" shows the real time and two hubs agree. Our claim is on `nextRunAt` (`backend/src/modules/schedules/schedules.service.ts:200-236`); store `nextRunAt` = grid + offset and keep the grid time separately for display.
- The 30-min conflict window (`schedules.service.ts:15`) must include jitter: two schedules 30 min apart with 30 min jitter can collide. Widen the comparison by both jitters.
- Prewarm lead (30 min, `:17`) measures from the jittered time.
- Alternative: deterministic jitter (Jenkins `H`): offset = hash(scheduleId) mod jitter — stable, predictable, still spreads load. Simpler to reason about and to test. Recommended.

**Pause until.** Store `pausedUntil: Date | null`. Simplest semantics: `enabled` stays true; the tick skips fires while `now < pausedUntil`, and the list shows "Paused until …". When the user turns the switch off, clear `pausedUntil`. Skipped fires during the pause are not replayed (same as our hub-down rule, `cadence.ts:85-95`). Conflict check should ignore fires inside the pause.

**Time zone and DST.** Ours already stores an IANA zone for weekly cadences and keeps local wall time across DST (`cadence.ts:2-10, 42-82`; tested "keeps local time across a daylight-saving change", `cadence.test.ts:33`). A time in the spring-forward gap resolves forward (`cadence.ts:63-69`). Not tested: the fall-back overlap (01:30 happens twice) — which instant do we pick, and do we fire once? Add a test. Interval cadences have no zone (they do not need one, but the UI should then not show a zone).

## Data it needs

`cadence.timeZone` exists (weekly only). Missing: `jitterMinutes` (0-30), `pausedUntil`, stored per-fire offset or deterministic hash.

## Copy

- "Time zone — {zone} (your browser)" is good; keep it.
- "Jitter (minutes, 0-30)" + hint "Each fire starts up to this many minutes late, so schedules do not all start at once."
- "Pause until" + hint "The schedule resumes on its own after this time. Fires in between are skipped."
- List: "Paused until Mon, Dec 7, 09:00".

## Our status

- Time zone: **Partial** — stored and validated (weekly), but the dialog only shows the browser zone as a hint and cannot change it (`frontend/src/features/schedules/components/ScheduleDialog.tsx:10-16, 43, 108`).
- Jitter: **Missing**.
- Pause until: **Missing** (only the on/off `enabled` flag, `backend/src/modules/schedules/schedule.model.ts:28`).

## Research

- Kubernetes CronJob `.spec.timeZone` (stable since 1.27) makes the zone part of the schedule; its docs do not promise DST gap behaviour clearly — we should document ours. https://kubernetes.io/docs/concepts/workloads/controllers/cron-jobs/#time-zones , KEP-3140 https://www.kubernetes.dev/resources/keps/3140/
- croner documents: gap → skipped, overlap → first occurrence only. https://github.com/Hexagon/croner — if we ever switch, our "resolve forward" behaviour would change; note it in the release notes.
- Jenkins `H` (hash) spreading: https://www.jenkins.io/doc/book/pipeline/syntax/#cron-syntax
- AWS / cloud schedulers offer a "flexible time window" (EventBridge Scheduler) — jitter as a first-class field, with the window shown to the user. https://docs.aws.amazon.com/scheduler/latest/UserGuide/managing-schedule-flexible-time-windows.html
- Native `datetime-local` inputs are keyboard accessible but their format follows the browser locale; show the chosen value back in words ("Resumes Mon Dec 7 at 09:00, {zone}") so the zone is explicit — the native input has no zone.
- Zone picker: a combobox per ARIA APG https://www.w3.org/WAI/ARIA/apg/patterns/combobox/

## Realistic build plan

| # | Ticket | Size | Depends on | Risk |
|---|---|---|---|---|
| T1 | FE: zone combobox from `Intl.supportedValuesOf('timeZone')`, browser zone first with "(your browser)" | S | 09 | Old browsers lack `supportedValuesOf`: fall back to text input validated by the API |
| T2 | BE: test DST fall-back overlap for weekly fires; document gap/overlap behaviour in the module doc | S | none | May reveal a double fire or a missed fire; fix if so |
| T3 | BE: `jitterMinutes` (0-30), deterministic offset = hash(id) mod (jitter+1) applied in `nextFireAfter` callers; conflict check widened by both jitters | M | none | Changing jitter must restart the grid (like a cadence change, `schedules.service.ts:105`) |
| T4 | BE: `pausedUntil`; tick skips while paused; conflict check ignores paused span; activity entry when it auto-resumes | M | none | Interaction with `enabled` must be one clear rule |
| T5 | FE: jitter field + hint; pause-until field + resume sentence; list/card show "Paused until" and "around" | S | T3, T4 | none |
| T6 | Tests: jitter bounds; same offset across ticks/hubs; pause skip + auto-resume; conflict with jitter | M | T3, T4 | none |

## Acceptance checks

- A schedule with jitter 10 fires at the same offset every time (deterministic), within 0-10 minutes after the grid time, and "Next fire" shows that time.
- Two schedules on one device at 13:00 and 13:35 with jitter 10 each are refused as a clash.
- A schedule paused until tomorrow 09:00 does not fire before then, fires at its first grid time after, and the list shows "Paused until …" meanwhile.
- A weekly 01:30 fire in a zone with a fall-back change fires exactly once that night (test).
- Changing the zone shows the new zone on every schedule time on the page.
