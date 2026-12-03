# 07 — Devices toolbar (search, filters, sort, Grid/Table, Multi-view)

Photos: 191656 (Grid selected), 191702 (Table selected, pointer on it).

## Purpose

Narrow 34+ devices to the one you want: by text, platform, host; order them; switch density; open several at once.

## Anatomy (left to right, same row as the page title, right-aligned)

1. **Search field** — ~300px, rounded, 1px border, dark fill, magnifier icon, placeholder `Search UDID, name, agent…` (white, fairly bright — placeholder contrast is high).
2. **Platform select** — `All platforms ⌄`, bold, outlined.
3. **Host select** — `All hosts ⌄`, bold, outlined.
4. **Sort select** — `Sort · State ⌄` — the label "Sort" and the current key in one control.
5. **View segmented control** — two segments in one outlined group: `⊞ Grid` | `☰ Table`, icon + word. Selected segment: **solid blue fill**, white text; other: transparent, white text.
6. **Multi-view** — separate **solid blue** button with a grid icon, `Multi-view`. Same blue as the selected segment, so in Grid view two adjacent blue blocks look alike — Multi-view reads as a third mode, not an action.
7. All controls the same height (~40px).

## States and variants

| State | Look | Source |
|---|---|---|
| Grid selected | Grid segment blue | SEEN 191656 |
| Table selected | Table segment blue | SEEN 191702 |
| Filter active | INFERRED (no evidence: both selects show "All …") |
| Search with text / no match | INFERRED (no empty state seen) |
| Multi-view pick mode | INFERRED — not opened here |

## Interactions

- Search: inferred live filter as you type, matching UDID, name and agent name.
- Selects: dropdowns, not opened.
- Sort: options unknown beyond "State".
- Grid/Table: switches the list below; tiles stay (SEEN).
- The title's "34 of 34" is inferred to drop when filters are applied.

## Data it needs

- Search over `name`, `udid`, host display name.
- Host list (`hosts` collection) for the host select.
- Platform enum.

## Copy

- Placeholder lists the searchable fields — tells users UDIDs are searchable.
- `Sort · <key>` pattern.

## Our status — Partial

| Piece | Status | Evidence |
|---|---|---|
| Search | **Missing** | no text filter in `features/devices/hooks/useDeviceFilters.ts` / `DeviceFilterBar.tsx` |
| Platform filter | Present (URL-synced) | `features/devices/components/DeviceFilterBar.tsx:16-18` |
| Status filter | Present (select + count chips) — the reference has none | `DeviceFilterBar.tsx:7-13`, `FilterChips.tsx` |
| Host filter | **Missing in UI**; the API already supports it | backend `modules/devices/devices.routes.ts:45-47` reads `machineId` from the query |
| Sort | **Missing** (fixed order by state groups) | — |
| Cards / Table toggle | Present ("Cards"/"Table", pressed-state buttons, remembered) | `components/ui/ViewToggle.tsx:4-10`, `DevicesPage.tsx:369` |
| Multi-view | Present as pick mode → `/devices/multi-view` (2–N devices) | `DevicesPage.tsx:376-410` |

## Research

- Search + facet filters synced to the URL so a filtered view can be shared (ours does this for status/platform).
- Debounce typing (~200 ms), filter client-side when the list is small (tens to a few hundred devices).
- Accessibility:
  - Search: `<input type="search">` with a visible or `aria-label` label (placeholder is not a label — WCAG 3.3.2).
  - Announce the result count after filtering via a polite status ("12 devices match").
  - Segmented view switch: either `aria-pressed` buttons (ours) or a radio group (APG radio group: https://www.w3.org/WAI/ARIA/apg/patterns/radio/). Not tabs.
  - Don't style an action (Multi-view) identically to a selected toggle state.

## Realistic build plan

| # | Ticket | Size | Notes / risks |
|---|---|---|---|
| 1 | Frontend: search box (name, UDID, host display name), URL param `q`, debounced, client-side over the fetched list | S | Status/platform stay server-side; combine carefully so counts in FilterChips stay unfiltered |
| 2 | Frontend: host select from `useHosts`, URL param `host` → `machineId` query (API exists) | S | Hosts with zero devices: show with "(0)" or hide |
| 3 | Frontend: sort select (State, Name, Host, Last seen, Failure rate) for the card view; table uses header sort | M | Sorting inside state groups, not across them — decide and document |
| 4 | Frontend: result count status line + "Clear filters" when any filter/search is active | S | Empty state already has Clear filters (`DevicesPage.tsx` empty branch) |
| 5 | Tests: URL round-trip for q/host/sort; count chips unaffected by search | S | — |

## Acceptance checks

- Typing part of a UDID shows only matching devices within 300 ms, and the URL carries `?q=`; reloading keeps it.
- Choosing a host shows only that host's devices; the request includes `machineId`.
- With a search active, the status chips still show counts for the whole fleet.
- A screen reader hears "N devices match" after filtering.
- Multi-view is visually distinct from the selected Cards/Table segment.
