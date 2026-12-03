# 06 · Executions table

Photos: 192437 (main), 192442 (same table under the edit form).

## Purpose

List every saved execution with what it runs, where its scenarios stand now, and who made it; the entry point to edit, open the summary, and act in bulk.

## Anatomy (192437)

**Header bar**
1. Left: "Executions (232)" — bold white title with the total count in parentheses.
2. Right: search input (outlined, magnifier icon, placeholder "Search name, branch, entity, tag, created by..." — the placeholder lists every searchable field).
3. Right of search: "Owner: All" select with chevron (filter by creator; "All" default).

**Table** (full width, dark fill, 1 px slate outline, rows ~90 px tall, hairline row dividers, no zebra striping)
1. Header row: uppercase, bold, letter-spaced, grey: [checkbox] NAME · BRANCH · ENTITY · TAG · PLATFORM · STATUS · CREATED BY · CREATED.
2. **Checkbox** column: white square checkboxes, header checkbox selects all (bulk).
3. **NAME**: bold white sans; followed by a **Run N** pill and a small **S** badge — see [07](07-run-and-schedule-badges.md).
4. **BRANCH**: **monospace**, white, wraps on a hyphen onto a second line when long (row 1).
5. **ENTITY** (variants):
   - several: overlapping round variant icons (3) + the word "entities";
   - one: one icon + the variant name in bold. (row 2)
6. **TAG**: a single **cyan filled pill**, dark text (unreadable in the photo), width follows text.
7. **PLATFORM**: two pills **stacked vertically**: "iOS" (Apple glyph, slate fill, white text) above "Android" (Android glyph, cyan fill). Order is iOS first.
8. **STATUS**: scenario counts as small filled pills — see [08](08-row-status-counts.md).
9. **CREATED BY**: round avatar + bold name; an em dash "—" when no creator (row 2).
10. **CREATED**: locale date-time, "M/D/YYYY, h:mm:ss AM/PM", small bold, right column.
11. No visible row actions (edit/delete/run) — they may be on hover or off-screen right (the photo is cut at the right edge). INFERRED.

## States and variants

| State | Look | Seen |
| --- | --- | --- |
| Populated, newest first | | SEEN 192437 (all rows created the same day, descending time) |
| Row being edited | the same table stays below the edit card; no row highlight visible | SEEN 192442 |
| Row with no creator | "—" | SEEN 192437 row 2 |
| Single vs many variants | name vs "entities" | SEEN |
| Rows selected / bulk bar | not visible | INFERRED |
| Empty / no matches | not visible | INFERRED |
| Loading | not visible | INFERRED |
| Hover row | not visible | INFERRED |

## Interactions

- Search across name, branch, variant, tag, creator (client or server; unknown).
- Owner filter.
- Click a row → summary ([10](10-summary-header-and-actions.md)) — inferred from navigation (192445 has Back).
- Edit opens the edit card in place of the create card ([09](09-edit-execution.md)).
- Bulk selection: likely run/delete several (inferred).
- 232 rows: pagination or virtualisation not visible.

## Data it needs

Per row: name, latest run number, has-schedule, branch, variants, tag expression, platforms, scenario counts by state (from the execution's own status tree), createdBy (+avatar), createdAt. Ours has none of this as one record; see [09](09-edit-execution.md) for the proposed `SavedExecution` model. Counts need the tree to be scoped per saved execution (see [12](12-summary-tiles.md)).

## Copy

- Title with count. Search placeholder enumerating fields. "Owner: All". Em dash for missing values (not "unknown", not blank).

## Our status: **Missing** (as saved executions); building blocks **Present**

- Run table with bulk checkbox column: `frontend/src/features/execution/components/RunTable.tsx:125-146` (rows are runs, not definitions).
- Group marker linking to `?group=` filter: `RunTable.tsx:59-61`.
- Bulk rerun/cancel API: `backend/src/modules/execution/execution.routes.ts:454-478`.
- Presets list exists but is a dropdown in the trigger form, not a table (`frontend/src/features/execution/hooks/useRunPresets.ts`).

## Research

- Definition tables in CI tools show "last run" status next to each definition (GitHub Actions workflow list, Jenkins job list with weather/status icons, Buildkite pipeline list with recent build bars). The reference shows **current scenario state** instead of last run status — more informative for a suite run in pieces.
- Tables: use real `<table>` semantics; the select-all checkbox needs an accessible name and a mixed state (`aria-checked="mixed"` or `indeterminate`) when some rows are selected (https://www.w3.org/WAI/ARIA/apg/patterns/checkbox/).
- Long monospace branch names: wrap at `/` and `-` with `overflow-wrap: anywhere` rather than truncating, as the reference does.
- Locale timestamps should have a full ISO `title`/`<time datetime>` for precision.

## Realistic build plan

| # | Ticket | Size | Depends | Risk |
| --- | --- | --- | --- | --- |
| 1 | Backend: `GET /api/executions/saved?q=&owner=&page=` returning rows with latest run number, schedule flag, counts | M | [09](09-edit-execution.md) model, [12](12-summary-tiles.md) scoped tree | counts per row = an aggregate per execution; cache on the record (`counts` updated by tree writers) rather than aggregating 232 trees per page load |
| 2 | Frontend: `SavedExecutionTable` (TanStack table like `RunTable`), search, owner filter (URL-synced like `useRunFilters`) | M | 1 | |
| 3 | Bulk actions: Run selected, Delete selected (confirm) | M | 1, run endpoint | bulk run can flood devices; cap and show count before confirm |
| 4 | Tests: search fields, owner filter, select-all mixed state | S | 2 | |

## Acceptance checks

- Search matches name, branch, variant, tag and creator; owner filter narrows to one user.
- Each row shows latest Run N (from 2 up), S when scheduled, both platform pills, and scenario counts equal to that execution's summary tiles.
- Select-all toggles visible rows; partial selection shows mixed.
- A row whose creator is unknown shows "—".
