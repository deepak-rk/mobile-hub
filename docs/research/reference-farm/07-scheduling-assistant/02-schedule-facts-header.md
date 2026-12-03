# 02 — Schedule facts header

Photos: 192306, 192356, 192405, 192411 (close-up), 192417, 192424, 192427.

## Purpose
States the inputs of the planning problem in one line, so the verdict can be trusted: what runs (variant, branch), when (recurrence, zone), how long it really takes (measured p50/p90), and how many devices it needs per platform.

## Anatomy
1. **Eyebrow.** "SCHEDULE · SCHEDULING ASSISTANT", small, bold, upper case, wide letter-spacing, light grey.
2. **Title.** The schedule name, large bold white sentence case (about 28-32 px).
3. **Facts row.** Six label/value pairs left to right. Each label is tiny, bold, upper case and letter-spaced. Each value sits below its label.
   1. **ENTITY** (our "variant"). One solid mid-blue chip holding several variant codes joined by " · ", upper case monospace, white text. All variants share one chip; there is not one chip per variant.
   2. **BRANCH.** Grey filled chip, monospace, title case.
   3. **RECURRENCE.** Grey filled chip, monospace, showing the raw cron (5 fields: minute 40, hours 13 and 22, then three asterisks). The *saved* value is shown. It does **not** change while the proposal changes (SEEN 192356: the proposal is 09:45/22:45 and the chip still shows the 13:40/22:40 cron). No human reading ("Daily 13:40, 22:40") appears here, although the scheduler detail has one (area 06).
   4. **TIMEZONE.** Plain bold IANA zone name (no chip).
   5. **DURATION (MEASURED).** Plain bold text "p50 30 min · p90 89 min". The word "(MEASURED)" in the label tells the user these come from history, not from a guess. The sample size (how many runs) is **not** shown.
   6. **NEEDS.** A green Android glyph with "3/3", then a white Apple glyph with "3/3". Read as "devices picked / devices needed" per platform. In this schedule, 3 variants × 2 platforms = 6 devices, which matches "6 picked".
4. The header is a rounded card with a slightly lighter border. The verdict banner (03) sits in its right end.

## States and variants
| State | Look | Seen? |
|---|---|---|
| Fully met needs | "3/3" white or bold | SEEN |
| Under-picked (for example 2/3) | INFERRED: amber number plus an icon; Apply should be blocked or warned | INFERRED |
| No duration history | INFERRED: "not measured yet · using 30 min" in muted italic, **never** "p50 0 min" | INFERRED (lesson 53: no measurement is not zero) |
| Few samples (n<5) | INFERRED: "p50 30 min · p90 ~ (3 runs)" with a "low confidence" hint | INFERRED |
| Proposal differs from saved | Recurrence still shows the saved cron. Proposal: add a small "→ proposed …" caption | SEEN (no caption) / proposal |

## Interactions
- None are visible. Suggested: hovering DURATION shows "From the last N finished runs (start → end), excludes cancelled". Hovering NEEDS lists the missing variant × platform cells.

## Data it needs
- Variant, branch, project: `schedules.target.variant`, `.branch`, `.project` (`backend/src/modules/schedules/schedule.model.ts:11-20`). Today there is **one** variant and **one** device per schedule. The reference has several of each.
- Recurrence: we store `cadence` (`interval` | `weekly{days, at, timeZone}`, `cadence.ts:95-106`). There is no cron and only **one** time per day, so "13:40 and 22:40" cannot be expressed.
- Time zone: `cadence.timeZone` (weekly only; an interval cadence has no zone).
- p50/p90: derive from `executionruns` with `scheduleId = <id>` and both `startedAt` and `endedAt` set (`execution-run.model.ts:143, 166-167, 293`). There is **no index** on `scheduleId`. Analytics only has a mean (`analytics.service.ts:162`).
- Needs: needs a multi-target schedule (variant × platform matrix). Not modelled.

## Copy
- Say "(MEASURED)" whenever a number comes from history. Show the sample count on hover.
- Facts use nouns, not sentences.

## Our status
**Missing** (only partial data exists). Name, branch, variant and zone are stored. Recurrence with several times, measured p50/p90, and multi-device needs do not exist.

## Research
- Percentiles over small samples: use nearest-rank or linear interpolation and say which one. Below about 5 samples a p90 is almost the max and is noisy. https://en.wikipedia.org/wiki/Percentile
- Measure the run's working time (`startedAt → endedAt`), not `createdAt → endedAt`, or queue waits inflate p90. Keep queue wait as a separate fact if needed.
- Accessibility: render the platform glyphs with text alternatives ("Android 3 of 3, iOS 3 of 3"). Do not rely on the green Android colour.

## Realistic build plan
| # | Ticket | Size | Depends | Risk |
|---|---|---|---|---|
| B1 | Index `{ scheduleId: 1, endedAt: -1 }` on executionruns | S | — | Index build on a large collection; partial index on `scheduleId != null` |
| B2 | `durationStats(scheduleId)` → `{ p50Ms, p90Ms, n, method }` over the last 20 succeeded **or** failed runs that have `startedAt` (exclude cancelled and never-started) | S | B1 | Failed-early runs pull p50 down. Decide whether to exclude runs under 1 min |
| B3 | Fallback when n < 5: use the same suite+project on any schedule or manual runs, else a config default; return `source: 'schedule'|'suite'|'default'` | M | B2 | Choosing a fair fallback |
| B4 | Multi-time weekly cadence (`at: string[]`) or cron. See 05 | M-L | — | Migration of existing docs; prefer a backward-compatible `at` string or array |
| B5 | Multi-target schedules (variant × platform → device) | L | plan §11.5 item 17 | Touches fire, prewarm, conflict guard, UI |
| F1 | Facts header component with human-readable recurrence (reuse `frontend/src/features/schedules/lib/describeCadence.ts`) and "not measured yet" state | S | B2 | — |

## Acceptance checks
- A schedule with 0 finished runs shows "not measured yet" and never "0 min".
- A schedule with 12 finished runs (durations known) shows p50 and p90 equal to a hand-computed nearest-rank result, and the tooltip says "12 runs".
- Cancelled runs and runs without `startedAt` do not affect p50/p90 (unit test).
- NEEDS reads "2/3" in a warning style when one Android variant has no device picked.
