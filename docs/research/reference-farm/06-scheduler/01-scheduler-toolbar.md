# 01 — Scheduler toolbar

Photos: 20261203_192221 (full width, sharpest), 192224, 192228, 192233, 192237, 192239 (all show the same toolbar, unchanged), 192245 (same toolbar behind the edit form).

## Purpose

Find a schedule among many, narrow the list by who and what it tests, and see at a glance how much of the lab is committed to schedules. It is also the entry point to creating a schedule and to the forecast.

## Anatomy

The toolbar sits inside a bordered card that also holds the list and the detail pane. It is one row at full width; at the photographed width it wraps, and the Forecast button drops to a second line on the left (192221, 192224).

1. **Section title** — small clock icon in the accent blue, then `SCHEDULED RUNS` in uppercase, bold, wide letter-spacing, white. Not a heading-sized title; it reads like a card label.
2. **Search field** — outlined input, magnifier icon at left, placeholder "Search name, suite, tag, devic…" — the placeholder is truncated by the field width ("devic"), which nobody fixed. Searches name, suite, tag and device.
3. **Platform filter** — outlined select, label "All platforms", chevron at right.
4. **Variant filter** — outlined select "All entities" (the reference calls app variants "entities"), chevron.
5. **Owner filter** — outlined select "All owners", chevron. Wider than the other two.
6. **State segmented control** — three joined segments: `All` | `Enabled` | `Paused`. The selected segment (`All`) has a solid light-blue fill; in the photos its label is almost invisible against that fill (low contrast, 192221 and 192228). Unselected segments are plain white text on the dark card.
7. **Sort select** — outlined, "Sort: next fire", chevron. Only this value is seen.
8. **Counts** — right aligned, small: "**10** of **10** · **8** enabled · **27** devices". Numbers bold, words regular, middle dots as separators. "10 of 10" is filtered of total; "8 enabled" counts enabled; "27 devices" is the number of distinct devices across all schedules (the rows add up to 72 target slots, so it must be a distinct count, not a sum).
9. **New schedule** — primary button, solid blue, "+ New schedule", top right.
10. **Forecast ↗** — outlined button with an arrow-out icon; it opens the forecast (the assistant's forecast mode or a separate page; the arrow suggests navigation).

## States and variants

| State | What it looks like | Seen? |
|---|---|---|
| Default, nothing filtered | All selected, counts "10 of 10" | SEEN 192221 |
| Filtered | Counts would read "N of 10"; no "clear filters" control is visible | INFERRED |
| No match | Not visible; needs an empty state in the list ("No schedules match. Clear filters") | INFERRED |
| Narrow width | Forecast wraps to a second line | SEEN 192221 |
| Edit open | Toolbar stays active above the list while the edit form replaces the detail pane | SEEN 192245 |
| Viewer without edit rights | New schedule hidden or disabled | INFERRED (not shown) |

## Interactions

- Typing in search filters the list (probably client-side; 10 schedules). Matches name, suite, tag, device.
- Each select filters the list; segmented control switches All / Enabled / Paused.
- Sort: "next fire" seen; plausible others are name, last pass rate, owner.
- Counts update with filters.
- New schedule opens the same form as Edit (component 09), empty.
- Forecast opens the forecast view (out of scope here; the assistant researcher covers it).

## Data it needs

- Per schedule: name, suite, tag, target devices (names), target platforms and variants, owner, enabled, next fire.
- Distinct device count across schedules: a set of `(machineId, deviceUdid)` over all targets.
- Ours: `Schedule.name`, `target.suite`, `target.variant`, `target.deviceUdid`, `target.machineId`, `enabled`, `nextRunAt` exist (`backend/src/modules/schedules/schedule.model.ts:11-41`). Missing: **tag**, **owner** (only `createdBy`, a user id), **platform** on the target (derivable from the device), and multiple targets per schedule.

## Copy

- Title as a label: "Scheduled runs".
- Placeholder: "Search name, suite, tag, device" — keep it short enough to fit, or widen the field.
- Counts: "{shown} of {total} · {enabled} enabled · {devices} devices".
- Empty filter result: "No schedules match these filters." + "Clear filters".

## Our status

**Missing** (no toolbar at all). The Schedules sub-tab renders an intro sentence and a plain table (`frontend/src/features/schedules/pages/SchedulesPage.tsx:40-42, 61-126`), mounted under Execution (`frontend/src/features/execution/pages/RunListPage.tsx:130`). No search, filters, segmented control, sort, counts, create button or forecast. Creation happens only from the Trigger form's "Schedule…" (`frontend/src/features/execution/components/TriggerRunForm.tsx:576`). Server sort is fixed: enabled first, then next fire (`backend/src/modules/schedules/schedules.service.ts:72-74`), which matches "Sort: next fire".

## Research

- Filter bars: GitHub Actions' workflow-runs list and Buildkite's pipeline list put search + a few dropdown filters + a count above the list; both keep filters in the URL so a filtered view can be shared. Do the same (`?q=&platform=&variant=&owner=&state=&sort=`).
- Segmented control accessibility: build it as a radio group (`role="radiogroup"` with `role="radio"` and `aria-checked`) or as a toggle-button group with `aria-pressed`; arrow keys move within it. See the ARIA APG radio group pattern: https://www.w3.org/WAI/ARIA/apg/patterns/radio/
- The selected segment in the reference fails contrast (light label on light-blue fill). WCAG 2.2 SC 1.4.3 requires 4.5:1 for text: https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html
- The counts line should be a polite live region (`aria-live="polite"`) so screen-reader users hear "3 of 10" after filtering.
- Placeholder is not a label; give the search input an `aria-label` ("Search schedules").

## Realistic build plan

| # | Ticket | Size | Depends on | Risk |
|---|---|---|---|---|
| T1 | FE: toolbar shell — search, state segmented (radio group), sort select, counts, New schedule button; filters in URL params | M | none | Low |
| T2 | FE: platform / variant / owner selects populated from the loaded schedules (distinct values) | S | 13-T1 (targets array), 12 (owner) for the owner filter | Owner filter is empty until owners exist |
| T3 | BE: add `tag` (nullable) to the target or schedule; add `owner` (component 12) | S | 13 | Migration of existing docs: default null |
| T4 | FE: distinct-device count helper + test | S | 13-T1 | none |
| T5 | FE: Forecast link — disabled with "Coming with the scheduling assistant" until that exists | S | assistant work | Do not ship a dead link |
| T6 | Tests: filter/sort/count unit tests; RTL test that the segmented control is keyboard operable and the counts announce | S | T1-T4 | none |

Client-side filtering is fine for tens of schedules; switch to server query params only if counts reach hundreds.

## Acceptance checks

- With 10 schedules, 2 paused, choosing Paused shows exactly the 2 and the counts read "2 of 10 · 8 enabled · N devices".
- Searching a device name lists only schedules that target that device.
- Reloading the page keeps the filters (URL params).
- The segmented control is reachable by Tab and switchable by arrow keys; the selected segment's text meets 4.5:1 contrast.
- A viewer (no operator role) does not see an enabled New schedule button.
- The device count counts a device used by two schedules once.
