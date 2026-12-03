# 05 — Schedule facts cards (Schedule · Next fire · Last run · Last 5 fires)

Photos: 20261203_192233 (sharpest), 192228, 192237, 192239, 192221.

## Purpose

Four answers in one row: when does it run (in words and in cron), when exactly is the next one, what happened last time, and is it healthy over time.

## Anatomy

Four equal-width bordered cards in one row under the header chips. Each card has an uppercase, letter-spaced, bold, small label at top-left, then content. Card borders are thin, light blue-grey; fill slightly lighter than the pane.

1. **SCHEDULE**
   1. Line 1, bold, larger: "Daily 13:40, 22:40" — words + 24-hour times.
   2. Line 2, **monospace**, smaller: "40 13,22 * * *" then " · " then the IANA time zone name (e.g. "Region/City"). Cron and zone on one line.
2. **NEXT FIRE**
   1. Line 1, bold, larger: "in 3h 18m".
   2. Line 2, regular: "Thu, Dec 3, 10:40 PM" — absolute time in **12-hour** format (note: the SCHEDULE card uses 24-hour; the two cards disagree).
   3. A small dash "-" sits at the bottom centre of the card (192228, 192233, 192237). Not legible enough to read; possibly an empty value such as jitter or prewarm status. Uncertain.
3. **LAST RUN**
   1. Line 1, **monospace**: "results pending…" (ellipsis) while the last fire is running.
   2. Line 2, regular: "0/6 runs · Thu, Dec 3, 07:17 PM" — finished runs of total, then the fire's start time.
4. **LAST 5 FIRES**
   1. Five dots (component 03), larger than in the list.
   2. Caption: "0/4 at ≥ 80 % pass" — how many of the last fires met the 80% bar. Note the spacing "80 %". It counts 4, not 5, with one slot hollow; whether the running fire is counted is unclear (3 finished fires are visible in Past fires: 50, 63, 42; the fourth may be the running one or one below the fold).

## States and variants

| Card | State | Seen? |
|---|---|---|
| Last run | running: "results pending…", "0/6 runs" | SEEN |
| Last run | finished: probably "{rate}% pass · 6/6 runs · {time}" | INFERRED |
| Last run | never fired: "Not fired yet" | INFERRED |
| Last run | skipped / launch failed: needs its own wording and colour | INFERRED |
| Next fire | paused: "Paused" / "Paused until {date}" | INFERRED |
| Next fire | with jitter: "around 22:40 (± up to 10 min)" | INFERRED (jitter is 0 on this schedule) |
| Next fire | prewarm due (within 30 min) | INFERRED |
| Last 5 | fewer than 5 fires: hollow slots | SEEN |
| Last 5 | all healthy: "5/5 at ≥ 80 % pass" | INFERRED |

## Interactions

- None visible. Useful additions: hover on the time zone shows the time in the viewer's own zone; click Last run to open that fire (component 07); click a dot to jump to the fire.
- "in 3h 18m" counts down live.

## Data it needs

| Field | Ours |
|---|---|
| cadence words | `describeCadence` (`frontend/src/features/schedules/lib/describeCadence.ts:12-24`) — but we have no cron and no multiple times per day |
| cron string + zone | Missing (we store `{kind:'weekly', days, at, timeZone}` or `{kind:'interval'}`, `backend/src/modules/schedules/cadence.ts:24-35`); zone exists for weekly only |
| next fire | `nextRunAt` (`schedule.model.ts:33`) |
| last fire start, runs done/total, status | Missing; `lastFiredAt` and `lastOutcome` exist (`schedule.model.ts:34-36`) but cover one run's launch, not results |
| last 5 fires with pass rates | Missing — component 13 |
| health threshold (80%) | Missing; make it a constant first, org config later only if asked (simplicity rule) |

## Copy

- "Daily 13:40, 22:40" / "Weekdays at 09:00" / "Every 6 hours".
- Second line: "`40 13,22 * * *` · {zone}".
- "in 3h 18m" + "Thu, Dec 3, 22:40" — pick **one** time format for the whole page (24-hour, or the viewer's locale via `Intl.DateTimeFormat`), not both.
- "Results pending…" / "Not fired yet" / "Skipped: previous fire still running".
- "{k} of {n} at ≥ 80% pass".

## Our status

**Partial.** We show cadence words, relative next fire and the last launch outcome in table cells (`frontend/src/features/schedules/pages/SchedulesPage.tsx:86-90`) plus prewarm status (`:91-97`, something the reference does not surface here). Missing: cron line, zone for interval schedules, absolute next-fire time, runs done/total, last-5 health.

## Research

- Show both relative and absolute time; relative alone is ambiguous across zones. GitHub shows relative with an absolute tooltip (`<relative-time>`), Grafana shows absolute with zone. Here the reference shows both, which is better — add the zone to the absolute time when it differs from the viewer's.
- Time zone display: always show the schedule's IANA zone next to schedule times (Kubernetes CronJob `.spec.timeZone` makes the zone part of the schedule's identity: https://kubernetes.io/docs/concepts/workloads/controllers/cron-jobs/#time-zones).
- Use `<time datetime="…">` for the absolute times (machine-readable for assistive tech).
- Cards are not landmarks; use a `<dl>` with `<dt>` for the label and `<dd>` for values so screen readers pair them.

## Realistic build plan

| # | Ticket | Size | Depends on | Risk |
|---|---|---|---|---|
| T1 | FE: four-card `<dl>` row using existing fields (cadence words, next fire relative + absolute, last outcome) | S | 02-T1 | none |
| T2 | FE: one date/time formatter for the scheduler (24-hour or locale), with zone suffix when ≠ viewer zone | S | none | none |
| T3 | FE: cron line once cron exists | S | 10 | none |
| T4 | FE: Last run + Last 5 from fire records | S | 13, 03 | none |
| T5 | Tests: renders paused / never fired / running / finished; zone suffix logic unit-tested | S | T1-T4 | none |

## Acceptance checks

- A schedule in a zone different from the viewer's shows the zone name beside every schedule time.
- All times on the page use the same 12/24-hour format.
- While a fire runs, Last run says "Results pending…" and "{done}/{total} runs", and the numbers increase as runs finish without a page reload (≤ 30 s).
- A never-fired schedule shows "Not fired yet" and five hollow dots, not "0%".
