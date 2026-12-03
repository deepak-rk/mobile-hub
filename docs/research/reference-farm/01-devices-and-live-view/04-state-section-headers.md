# 04 — Section headers grouped by state

Photos: 191656 (grid). Not present in the table view (191702).

## Purpose

Split the grid into "what I can use", "what is busy", "what is broken", so the eye lands on usable devices first and counts are visible per group.

## Anatomy

1. **Dot** — small green filled circle, same green as the Available tile.
2. **Label** — `AVAILABLE`, uppercase, bold, **wide letter-spacing** (~0.15em), green.
3. **Separator + count** — ` · 34`, same style and colour.
4. **Rule** — a thin hairline extending from after the count to the right edge of the content area, vertically centred on the text.
5. Spacing: ~20px above the first card row; header aligned to the card grid's left edge.

## States and variants

| State | Look | Source |
|---|---|---|
| Available group | green dot + label | SEEN 191656 |
| In use / Offline groups | INFERRED amber / red with the same anatomy; none present (both counts 0) | INFERRED |
| Empty group | **hidden** (no "IN USE · 0" header appears) | SEEN by absence in 191656 |
| Table view | no section headers; state is a column instead | SEEN 191702 |

## Interactions

None visible (no collapse caret, no "show all").

## Data it needs

`status` per device; order of groups.

## Copy

`<STATE> · <count>`. No explanatory text — the reference relies on the tile captions above for meaning.

## Our status — Present (richer)

- Sections per state with count and **the action the state implies**: `frontend/src/features/devices/pages/DevicesPage.tsx:470-488`; guide text `features/devices/lib/stateGuide.ts` (Available → "Install a build, view it live, or run a suite on it.", etc.); empty groups dropped (`groupByState`, same file).
- Offline devices go into a collapsed `<details>` fold instead of a full section: `DevicesPage.tsx:497-501`.
- Missing compared with the reference: the coloured dot and the full-width rule (cosmetic). Check `DevicesPage.module.css` `.stateHead` before changing.

## Research

- Grouping by status is the dominant pattern in device-cloud consoles and CI agent lists (e.g. Jenkins "Nodes" separates offline nodes; Buildkite agents page filters by connection state).
- Accessibility: sections use `<section aria-label>` + `<h2>` (ours does — `DevicesPage.tsx:470-471`), so screen-reader users can jump by heading. The coloured dot must stay decorative (`aria-hidden`), the word carries the state.

## Realistic build plan

| # | Ticket | Size | Notes |
|---|---|---|---|
| 1 | CSS only: state-coloured dot before the label, hairline rule to the right | S | Use status tokens, same as `StatusBadge` |
| 2 | Test: no header renders for an empty state (exists? check `DevicesPage.test.tsx`) | S | — |

## Acceptance checks

- With 0 devices in use, no "In use" header renders.
- Each header is an `h2` whose text contains the state word and the count.
- The dot has `aria-hidden="true"`.
