# 02 — Schedule list row (master list)

Photos: 20261203_192221 (all 9 visible rows readable), 192224 (closest, best for dots and chips), 192228 (scrolled, shows a 10th row, second paused one), 192233-192239 (right edge of rows), 192245 (rows behind the edit form).

## Purpose

One line per schedule that answers four questions without opening it: is it on, how has it been doing lately, how big and how often is it, and when does it fire next.

## Anatomy

Left column of the scheduler card, roughly a third of its width. Rows are separated by thin dividers; each row is two text lines tall.

1. **Enable toggle** (far left, vertically centred) — pill switch. On: green track, white knob at right. Paused: **red** track, knob at left (192221 last row, 192224). It is the only control in the row.
2. **Name** (line 1) — bold, white, sentence/any case as typed. Long names are truncated with an ellipsis ("… and Cheque …" style, 192221 row 5).
3. **Last-five dots** (line 2, start) — five small circles, see component 03.
4. **Size and cadence** (line 2, after the dots) — "12 dev · Daily 05:13, 20:13": device count abbreviated "dev", middle dot, cadence in words with **24-hour** times, comma-separated when a schedule fires more than once a day. Regular weight, slightly dimmer white.
5. **Time to next fire** (line 1, right aligned) — "in 51m", "in 2h 54m", "in 9h 08m": bold, white, compact units, minutes zero-padded after hours.
6. **Pass-rate chip** (line 2, right aligned, under the time) — rounded rectangle, solid fill, uppercase "≈3% PASS", "16% PASS", "50% PASS". Red fill for low rates, yellow fill for 50%. Details in component 03.
7. **Paused variant of 5 and 6** — "Paused" (regular weight, grey-white) replaces the time; a grey chip "NO DATA" replaces the pass-rate chip.

Row order follows "Sort: next fire": soonest first, paused rows last (192221, 192228).

**Selected row** (192221, 192224): a lighter blue fill across the row and a solid blue bar on the left edge. On the selected row the pass-rate chip is **not shown**, only the time to next fire. That schedule's newest fire was still running (component 07), so the chip is either hidden while a fire is in progress or hidden on selection. INFERRED; the photos cannot tell which.

## States and variants

| State | Look | Seen? |
|---|---|---|
| Enabled, history mostly failing | green toggle, red chip "≈3% PASS" | SEEN 192224 |
| Enabled, middling | green toggle, yellow chip "50% PASS" | SEEN 192224 |
| Enabled, healthy (≥ 80%) | green chip | INFERRED from the "≥ 80 % pass" threshold in component 05; no green chip in any photo |
| Paused | red toggle, "Paused", grey "NO DATA" chip, dots greyed | SEEN 192221, 192228 |
| Paused but with history | Would it show the old pass rate or "NO DATA"? Both paused rows show NO DATA with grey dots, so unknown | INFERRED |
| Selected | blue fill + left bar, chip hidden | SEEN 192221 |
| Fire in progress | possibly chip hidden (see above) | INFERRED |
| Fire due now / overdue | not seen; "in 0m" or "due" or "firing…" needed | INFERRED |
| Pause-until set | not seen; should say "Paused until Dec 5" | INFERRED |
| Hover | not seen | INFERRED |

Small grains:
- The "≈" prefix is on most rates ("≈3%", "≈7%", "≈20%", "≈27%", "≈43%") but **not** on "16% PASS" or "50% PASS". The photos do not explain the difference. Best guess: "≈" marks a rate averaged over several fires (or one that includes a fire with partial results), the plain number a single exact fire. Ask before copying; an unexplained symbol is worse than none.
- Device count says "dev", not "devices", to save width.
- Cadence minutes are odd (":13", ":16", ":40", ":55"), consistent with fires spread apart by the assistant to avoid clashes.
- The red paused toggle is the loudest element on the row. Paused is a deliberate state, not an error; red overstates it.

## Interactions

- Click the row: selects it and shows its detail (components 04-08) in the right pane. Selection is likely kept in the URL.
- Click the toggle: pause/resume without selecting (must not also select the row, or must at least not be confusing).
- Time to next fire counts down live (the reference refreshes at least every minute; seconds are not shown).
- Hover on the chip: should explain the number ("Pass rate over the last 5 fires: 12 of 406 scenarios"). Not seen.
- Keyboard: list should be a listbox or a list of links; arrow keys to move selection.

## Data it needs

| Field | Ours |
|---|---|
| name, enabled | `Schedule.name`, `enabled` (`backend/src/modules/schedules/schedule.model.ts:27-28`) |
| target count | Missing; one target per schedule (`schedule.model.ts:30`) |
| cadence in words | `describeCadence` (`frontend/src/features/schedules/lib/describeCadence.ts:12-24`), but our cadence cannot express two times a day (component 10) |
| next fire | `nextRunAt` (`schedule.model.ts:33`) |
| last five fire outcomes + pass rates | Missing; only `lastOutcome` (one, launch result only, not test result) (`schedule.model.ts:36`). Needs fire records (component 13) |
| pause until | Missing |
| fire in progress | Missing (derivable from the latest fire record's runs) |

Pass rate should come from `testSummary.passed / testSummary.total` of the fire's runs (`backend/src/modules/execution/execution-run.model.ts:118`, `allure-summary.ts:20-28`), aggregated per fire.

## Copy

- "{n} dev · {cadence}" — or spell "devices" if width allows.
- "in 51m", "in 2h 54m", "in 1d 3h"; "due now" when ≤ 0; "Paused"; "Paused until {date}".
- Chip: "{n}% pass"; "No data" when there is no finished fire; never show 0% for "nothing measured" (our lesson 53, `docs/reconciliation-plan-2026-11.md:114`).

## Our status

**Partial.** Our list is a table row with Name / What / When / Next / Last / App pre-warm / actions (`frontend/src/features/schedules/pages/SchedulesPage.tsx:65-121`). Present: name, cadence in words, "Paused" instead of the next fire (`:87`), relative next fire, pause/resume as a button (`:100-107`), paused rows dimmed (`:78`). Missing: toggle, dots, pass-rate chip, device count, selection + detail pane, live countdown (we refetch every 30 s, `frontend/src/features/schedules/api/schedules.api.ts:10`, and `formatRelative` re-renders only on refetch).

## Research

- Master-detail lists: Jenkins' Blue Ocean pipeline list and GitHub Actions' workflow sidebar both pair a name with a compact health signal; Jenkins uses "weather" icons for the last five builds' health, which is the closest analogue to dots + chip (https://www.jenkins.io/doc/book/blueocean/dashboard/).
- Toggle: use a real switch (`role="switch"`, `aria-checked`, labelled "Enabled: {name}") per the ARIA APG switch pattern: https://www.w3.org/WAI/ARIA/apg/patterns/switch/ . Use green/neutral grey for on/off, not green/red; add the word ("Paused") as we already do.
- WCAG 1.4.1 Use of Color: the chip and dots must carry text or shape, not colour only: https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html
- Countdown: update text once a minute; do not put it in a live region (it would chatter). Respect `prefers-reduced-motion` for any pulse on "due now".
- Selection: listbox pattern (https://www.w3.org/WAI/ARIA/apg/patterns/listbox/) or a list of links that update `?schedule=id`; links are simpler and keep back/forward working.

## Realistic build plan

| # | Ticket | Size | Depends on | Risk |
|---|---|---|---|---|
| T1 | FE: replace the table with a master list + detail layout; row = toggle, name, device count, cadence, next fire; selection in URL | M | none | Layout at phone width: list above detail |
| T2 | FE: `useNow(60_000)` tick so "in 51m" counts down between refetches | S | T1 | none |
| T3 | FE: toggle with `role="switch"`, optimistic update, rollback + error on 409 conflict (resume can conflict, `schedules.service.ts:107`) | S | T1 | Toggle inside a clickable row: stop propagation, keep focus order sane |
| T4 | BE: per schedule, summary of the last 5 fires (status, passed, total) in the list response | M | 13 | List query cost: one aggregate over fire records, indexed by scheduleId + firedAt |
| T5 | FE: dots + chip (component 03) in the row | S | T4, 03 | none |
| T6 | Tests: row renders paused / no-data / running variants; toggle keyboard + aria; countdown formatting unit tests | S | T1-T5 | none |

## Acceptance checks

- A paused schedule shows "Paused", a neutral (not red) switch in the off position, and "No data" or its last rate, never "0%".
- "in 2h 54m" becomes "in 2h 53m" a minute later without a network call.
- Toggling a row does not change the selected schedule.
- Resuming a schedule that would clash shows the conflict message and leaves the switch off.
- Screen reader reads the row as "{name}, enabled, 6 devices, daily 13:40 and 22:40, next in 3 hours 18 minutes, 50% pass".
