# 08 — "Devices for this schedule" panel (with reasons)

Photos: 192306, 192356, 192419, 192421 (close-up, full list).

## Purpose
Shows which device covers each variant × platform cell of the schedule, and why it was chosen. This builds trust in automatic picks and makes a swap's effect legible.

## Anatomy
1. **Card** in the right column under Suggestions. Header: sparkle icon + "**Devices for this schedule**", bold.
2. **Caption** (regular): "Picked for no clashes, recent runs of the entity, and load spread across agents. Hover a row for why."
3. A thin divider, then **one row per picked device** (6 rows in 192421):
   1. Platform glyph (green Android or white Apple).
   2. Variant code, bold upper case.
   3. A small **green dot** (device status) + device name, bold.
   4. Host name, right-aligned, muted, smaller.
   Rows are separated by thin rules. The order matches the variant × platform matrix (Android rows first for the first two, then mixed). There is no checkbox and no remove button.
4. The hover tooltip ("why") is not captured in any photo.

## States and variants
| State | Look | Seen? |
|---|---|---|
| All picked, online | green dots | SEEN |
| Device offline/busy | INFERRED: grey or amber dot + text "offline" |
| Device in a clash | INFERRED (owner red state): ⚠ before the name, red text "clashes Tue, Fri", row linked to the grid row |
| Missing cell (no device for a variant × platform) | INFERRED: row "<variant> · Android: **no device picked**", amber, with "Pick…" link |
| After swap preview | INFERRED: old device struck through → new device, marked "preview" |
| Hover/focus | INFERRED tooltip: "No clashes on 7 days · ran this variant 85 times here · host 21% booked (lowest of 3 candidates)" |

## Interactions
- Hover or focus a row to see the reason (must also work on keyboard focus, not hover only).
- Clicking a row scrolls the grid to that device (INFERRED; useful).

## Data it needs
- Picks: `(variant, platform) → (machineId, udid)`. Our schedule target holds exactly one `machineId`/`deviceUdid`/`variant` (`backend/src/modules/schedules/schedule.model.ts:11-20`).
- Reason inputs: clash result (13), affinity count (06-B2), host % booked (10).
- Host display names (hosts module).

## Copy
- Caption: "Picked for no clashes, recent runs of this variant, and load spread across hosts. Hover or focus a row for why."
- Our wording: say "host", not "agent", if that is the term the rest of our UI uses (check `frontend/src/features/hosts`).

## Our status
**Missing.** We have single-device schedules and no auto-pick.

## Research
- WCAG 2.2 SC 1.4.13 Content on Hover or Focus (the tooltip must be dismissable, hoverable, persistent): https://www.w3.org/WAI/WCAG22/Understanding/content-on-hover-or-focus.html
- Explaining automatic choices ("why this?") is a recurring recommendation in human-AI interaction guidelines (Microsoft HAX G11 "Make clear why the system did what it did"): https://www.microsoft.com/en-us/research/project/guidelines-for-human-ai-interaction/

## Realistic build plan
| # | Ticket | Size | Depends | Risk |
|---|---|---|---|---|
| B1 | Auto-pick: for each (variant, platform) choose the eligible device minimising (clash days, −affinity, host load); deterministic tie-break | M | 13, 06-B2, multi-target schedule (02-B5) | Must not silently change saved picks; auto-pick only proposes |
| F1 | `DevicesForSchedule` list with reason tooltip on hover **and** focus, status dot + text, missing-cell rows | S | B1 | — |

## Acceptance checks
- Every variant × platform cell has a row. A missing one shows "no device picked" and blocks Apply.
- Tabbing to a row shows the same reason text as hovering it.
- A clashing device's row shows "clashes" in text, not only a colour.
