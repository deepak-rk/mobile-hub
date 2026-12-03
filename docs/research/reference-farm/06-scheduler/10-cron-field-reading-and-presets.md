# 10 — Cron field, live reading, presets

Photo: 20261203_192245 (blurry; cron text, reading and preset labels legible with effort). The cadence words in the list and SCHEDULE card (192221, 192233) show the "finished" form of the reading.

## Purpose

Let power users type any schedule as cron, while everyone else gets a plain-English confirmation of what they typed and one-click presets for the common cases.

## Anatomy

1. **Label** "CRON EXPRESSION" + red asterisk.
2. **Input** — full width, **monospace**, value "40 13,22 * * *" (5-field cron: minute, hour, day-of-month, month, day-of-week).
3. **Reading** — below the input: small light-blue clock icon + light-blue text **"At 01:40 PM"**.
   - **This reading is wrong/incomplete**: "40 13,22 * * *" fires at 13:40 *and* 22:40, but the reading names only 1:40 PM. The list row and SCHEDULE card for the same schedule say "Daily 13:40, 22:40" (correct). So the form's live reading and the page's cadence words are produced by two different describers, and the form's one drops list values in the hour field. Classic bug to avoid: one describer, used everywhere, tested on lists and ranges.
   - The reading uses 12-hour time; the card uses 24-hour.
4. **Scheduling Assistant** button (other researcher).
5. **Preset chips**, small outlined buttons in one row: "Every 6 hours" · "Daily at 10 PM" · "Daily at 2 AM" · "Weekdays 9 AM" · "Every Monday". Likely crons: `0 */6 * * *`, `0 22 * * *`, `0 2 * * *`, `0 9 * * 1-5`, `0 ? * * 1` (time for "Every Monday" not shown — INFERRED 00:00 or 09:00).

## States and variants

| State | Look | Seen? |
|---|---|---|
| Valid cron | blue clock + reading | SEEN |
| Invalid cron | red text "Not a valid cron: hour 25 is out of range" | INFERRED |
| Too frequent (below a minimum) | warning | INFERRED; ours refuses intervals < 15 min (`backend/src/modules/schedules/cadence.ts:12, 27`) |
| Preset active | does the matching chip highlight? not visible | INFERRED |
| Next fires preview | not shown in the form (the assistant has a forecast) | — |

## Interactions

- Typing updates the reading on each keystroke (debounced).
- Clicking a preset replaces the cron value; the reading updates.
- Useful addition: show the next 3 fire times in the schedule's zone under the reading (catches mistakes the words hide, such as DST days).

## Data it needs / model decision

Our cadence is structured, not cron (`backend/src/modules/schedules/cadence.ts:24-35`): `interval` (every N minutes, 15 min-7 days) or `weekly` (set of weekdays + **one** "HH:MM" + IANA zone). Two gaps against the reference:

1. **Several times per day** ("Daily 13:40, 22:40") cannot be expressed. Every reference schedule except one fires twice a day. This is the most important functional gap in this file.
2. Arbitrary cron (day-of-month, months, step values) cannot be expressed.

Options:

| Option | What | Cost | Verdict |
|---|---|---|---|
| A | Extend `weekly` to `times: string[]` (1-6 entries); keep structured model; show a derived cron string read-only | S-M, no dependency; reuses tested DST code (`cadence.ts:42-82`) | **Recommended first.** Covers every schedule and preset seen in the photos |
| B | Add `kind: 'cron'` with a hand-written 5-field parser + next-fire search + describer | L; easy to get wrong (lists, ranges, steps, DOM/DOW OR rule, DST) | Not worth it by hand |
| C | Add `kind: 'cron'` using **croner** (backend: parse, next fire in zone, DST rules; MIT, zero deps) and **cronstrue** (frontend: words; MIT, zero deps, describes only, no next-fire) | M; two new dependencies — needs owner approval per repo rule | Only if users ask for cron beyond A |

With A, the "cron" field in our UI becomes a structured editor (days + times) that also displays the cron equivalent — closer to what most users need and impossible to mistype. If C is chosen later, keep A's structured kind and add cron as a third kind; never store both.

## Copy

- Reading: "Every day at 13:40 and 22:40 ({zone})". Same function for the list, the card and the form.
- Invalid: "Not a valid schedule: {reason}".
- Next fires: "Next: Thu 22:40 · Fri 13:40 · Fri 22:40".
- Presets: keep verbs short: "Every 6 hours", "Daily 22:00", "Daily 02:00", "Weekdays 09:00", "Mondays 09:00" (24-hour to match the rest of the page).

## Our status

**Partial.** We have a structured editor (radio "On days, at a time" / "Every N minutes", day checkboxes, one time input) in the create dialog (`frontend/src/features/schedules/components/ScheduleDialog.tsx:87-120`) and a describer (`frontend/src/features/schedules/lib/describeCadence.ts:12-24`, tested in `describeCadence.test.ts`). Missing: multiple times per day, presets, cron display, next-fires preview, live reading in the form (the dialog shows no reading). No cron library in either `package.json` (checked).

## Research

- cronstrue: describes 5/6/7-field and Quartz cron in plain English, i18n, zero dependencies, MIT; explicitly does **not** compute next occurrences. https://www.npmjs.com/package/cronstrue (README: https://unpkg.com/cronstrue@3.41.0/README.md)
- croner: parse + next runs with `timezone` (IANA), zero dependencies, MIT; documents DST behaviour (jobs in a spring-forward gap are skipped; in a fall-back overlap run once at the first occurrence); Vixie-style OR of day-of-month/day-of-week is an option (`domAndDow` / deprecated `legacyMode`). https://github.com/Hexagon/croner
- crontab.guru popularised "type cron, read English, see next times" — the reading + next-fires pattern. https://crontab.guru/
- Jenkins' `H` token hashes a job's minute to spread load ("H 2 * * *"), an alternative to jitter that is deterministic per schedule. https://www.jenkins.io/doc/book/pipeline/syntax/#cron-syntax
- GitHub Actions cron runs in UTC only and may be delayed under load — a reminder to show zone and to treat fire times as "around". https://docs.github.com/en/actions/writing-workflows/choosing-when-your-workflow-runs/events-that-trigger-workflows#schedule
- Accessibility: reading should be associated with the input via `aria-describedby`; announce changes politely (debounced), and errors via `aria-invalid` + described-by.

## Realistic build plan

| # | Ticket | Size | Depends on | Risk |
|---|---|---|---|---|
| T1 | BE: `weekly.times: string[]` (keep `at` readable as `times[0]` for old docs or migrate once); `nextWeekly` picks the earliest time > now across days × times | M | none | Conflict check and prewarm already work on fire lists (`upcomingFires`), so they follow for free; test DST for each time |
| T2 | BE: tests — two times a day, times across midnight in zone, DST gap and overlap for each time | S | T1 | Our gap behaviour (resolve forward, `cadence.ts:63-69`) differs from croner's (skip); document ours |
| T3 | FE: describer handles several times ("at 13:40 and 22:40"); one function used by list, card and form | S | T1 | none |
| T4 | FE: form field — days chips + time list (add/remove), presets, live reading, next 3 fires preview (computed by a backend `POST /api/schedules/preview` to avoid duplicating date maths in the browser) | M | T1 | Duplicated zone logic in FE would drift; use the preview endpoint |
| T5 | FE: read-only derived cron string (for people who think in cron) | S | T1 | none |
| T6 | (Later, if asked) `kind:'cron'` with croner + cronstrue | M | owner approval | Two deps; DOM/DOW semantics |

## Acceptance checks

- "13:40 and 22:40 daily in {zone}" can be created and the next fire is the nearer of the two.
- On the spring-forward day in a DST zone, a 02:30 time fires once (resolved forward to 03:00 — or skipped, whichever we document) and the preview shows it.
- The reading for a two-time schedule names both times, in the form, the card and the row.
- Clicking "Weekdays 09:00" sets Mon-Fri, 09:00, and the reading says so.
- Next 3 fires shown in the form match what the tick then fires (same code path).
