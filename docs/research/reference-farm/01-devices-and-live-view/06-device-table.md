# 06 — Device table

Photos: 191702 (Table selected; mouse pointer on the Table toggle).

## Purpose

Dense, scannable list of the same devices for people comparing many at once (more rows per screen than cards).

## Anatomy

1. **Container** — the table sits in a bordered, rounded panel under the tile row.
2. **Header row** — `STATE · DEVICE · KIND · HOST · APPS · ACTION`: uppercase, bold, wide letter-spacing, small, light grey. `ACTION` is **right-aligned**. Column header baseline sits a little higher towards the right (photo perspective, not design).
3. **Rows** (~62px tall), separated by 1px hairlines, no zebra striping:
   - **STATE** — small green dot + `AVAILABLE` uppercase, bold, letter-spaced, green.
   - **DEVICE** — platform glyph on a **grey** ~28px rounded tile (not state-tinted, unlike the card), then name bold white over OS line light grey (`Android 17`, `iOS 26.1`).
   - **KIND** — `EMULATOR · USB` / `SIMULATOR · LOCAL`, uppercase, bold, letter-spaced.
   - **HOST** — same chip as the card: blue server icon + `Hub`, or avatar initial + `Agent · <name>`.
   - **APPS** — app icons only (~24px), **no "N apps" count**.
   - **ACTION** — small filled blue `View live →`, right-aligned.
4. Rows ordered by state (all Available), then hub devices first, then by agent (inferred from Sort · State).
5. Last row cut off by the viewport — no pagination control visible; inferred single scrolling list.

## States and variants

| State | Look | Source |
|---|---|---|
| Available rows | green state word | SEEN |
| Other states | INFERRED amber/red words |
| Hover row | not seen | INFERRED |
| Columns dropped vs card | no run dots, no capabilities button | SEEN |
| Sorting by column header | no sort arrows visible | SEEN by absence — sorting only via the toolbar's Sort dropdown |

Grain: the table **drops the run-health dots** that the card shows. So the view built for comparing many devices hides the one signal that compares them.

## Interactions

- `View live →` per row. Row click: unknown.
- No selection checkboxes visible (multi-view selection is not in this table).

## Data it needs

Same as the card (05-device-card.md).

## Copy

Uppercase headers; state as an uppercase word.

## Our status — Present (richer)

`frontend/src/features/devices/components/DeviceTable.tsx` — columns Status, Device, OS, Host, Installed, Run health, Claim, Device health, Appium, Last seen, Actions (`:77-211`), plus a selection column in multi-view picking (`:57`). Our table keeps run health (`:149`), which the reference drops. View mode remembered per screen (`useViewPreference('devices')`, `DevicesPage.tsx:263`).

Gaps vs reference: no app icons (text instead), host shown as `machineId`, no "kind" split (see card).

## Research

- Data tables: keep the primary action at row end, right-aligned; avoid horizontal scroll by dropping low-value columns at narrow widths (GOV.UK table guidance: https://design-system.service.gov.uk/components/table/).
- Sortable columns: ARIA APG sortable table example — `aria-sort` on the header button: https://www.w3.org/WAI/ARIA/apg/patterns/table/examples/sortable-table/.
- Accessibility: state word in text (both do), real `<table>` semantics with `<th scope="col">`, visually hidden header text for icon-only columns (ours: `styles.sr`, `DeviceTable.tsx:57`, `:211`).

## Realistic build plan

| # | Ticket | Size | Notes |
|---|---|---|---|
| 1 | Host display name column (shared helper with the card) | S | Same as card ticket 1 |
| 2 | Column sorting via header buttons with `aria-sort` (TanStack table already used) | S | Replaces a separate sort dropdown on the table view |
| 3 | At < 900px hide Device health, Appium, Last seen columns | S | Check overflow at 360px |

## Acceptance checks

- Every column header is a `th` with `scope="col"`; the Actions column has visually hidden text.
- Clicking the "Device" header sorts by name and sets `aria-sort="ascending"`.
- At 360px wide, the page has no horizontal scroll outside the table's own scroll container.
